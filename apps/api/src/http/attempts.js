import { isIPv6 } from 'node:net';
import { DomainError } from '@onward/domain';

export const LOGIN_CLIENT_MULTIPLIER = 5;

/**
 * Počítadlo pokusů v pevném okně, v paměti procesu (API běží v jedné instanci).
 * Všechny limity API (přihlášení, registrace, požadavky přihlášeného uživatele) jdou tudy.
 *
 * TS6: paměť je omezená (`maxKeys`). Když je plná, ustoupí nejdřív prošlá okna a potom
 * klíč s nejméně pokusy, ne nejstarší klíč. Útočník, který zaplaví limit novými klíči
 * (každý má jeden pokus), tak vytlačuje hlavně vlastní klíče a počítadlo blízko limitu
 * nesmaže; na to by potřeboval víc pokusů, než kolik by smazáním získal.
 *
 * TS12: chyba nese název limitu (`limit`) a příznak `firstOverLimit` u prvního odmítnutí v okně.
 * Do logu tak jde jedna událost na klíč a okno, ne každý odmítnutý požadavek záplavy.
 *
 * @param {{ name: string, max: number, windowMs: number, maxKeys?: number }} options
 */
export function attemptLimiter({ name, max, windowMs, maxKeys = 10_000 }) {
  /**
   * Pořadí v Map = pořadí začátku okna (obnovené okno se vkládá znovu na konec).
   * @type {Map<string, { count: number, resetAt: number }>}
   */
  const windows = new Map();

  function makeRoom(now) {
    for (const [key, entry] of windows) {
      if (entry.resetAt > now) break;
      windows.delete(key);
    }
    if (windows.size < maxKeys) return;
    let victim;
    let fewest = Infinity;
    for (const [key, entry] of windows) {
      if (entry.count < fewest) {
        fewest = entry.count;
        victim = key;
        if (fewest === 1) break;
      }
    }
    windows.delete(victim);
  }

  return {
    /** Započítá pokus; nad limitem vyhodí 429 RATE_LIMITED (s `retryAfter` v sekundách). */
    hit(key, now = Date.now()) {
      let entry = windows.get(key);
      if (entry && entry.resetAt <= now) {
        windows.delete(key);
        entry = undefined;
      }
      if (!entry) {
        if (windows.size >= maxKeys) makeRoom(now);
        entry = { count: 0, resetAt: now + windowMs };
        windows.set(key, entry);
      }
      entry.count += 1;
      if (entry.count > max) {
        const error = new DomainError('RATE_LIMITED', `too many attempts from ${key}`);
        throw Object.assign(error, {
          retryAfter: Math.ceil((entry.resetAt - now) / 1000),
          limit: name,
          firstOverLimit: entry.count === max + 1,
        });
      }
    },
    /** Počet sledovaných klíčů (testy). */
    get size() {
      return windows.size;
    },
  };
}

/**
 * Chyba 429 z `hit` (TS6, TS12). U ostatních doménových chyb pole chybí.
 * @typedef {DomainError & { retryAfter?: number, limit?: string, firstOverLimit?: boolean }} LimitError
 */

/**
 * TS6: klíč klienta pro limity podle adresy. IPv6 se seskupí podle sítě /64: tu má
 * typicky celou jeden klient (2^64 adres), jednotlivá adresa by limit neomezila.
 * IPv4 zapsaná jako IPv6 (`::ffff:203.0.113.1`, dual-stack socket) zůstane IPv4 adresou,
 * jinak by všechny IPv4 klienty spadly do jedné /64.
 * @param {string} ip `request.ip` (za proxy z `X-Forwarded-For`, viz TRUST_PROXY)
 */
export function clientKey(ip) {
  if (!isIPv6(ip)) return ip;
  const groups = ipv6Groups(ip);
  if (groups.slice(0, 5).every((g) => g === 0) && groups[5] === 0xffff) {
    return [groups[6] >> 8, groups[6] & 0xff, groups[7] >> 8, groups[7] & 0xff].join('.');
  }
  return `${groups
    .slice(0, 4)
    .map((g) => g.toString(16))
    .join(':')}::/64`;
}

/** Osm 16bitových skupin IPv6 adresy (rozvine `::`, IPv4 na konci a zónu `%eth0` zahodí). */
function ipv6Groups(ip) {
  let address = ip.split('%')[0];
  const ipv4 = /(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(address);
  if (ipv4) {
    const [a, b, c, d] = ipv4.slice(1).map(Number);
    address = `${address.slice(0, ipv4.index)}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const [head, tail] = address.split('::');
  const parse = (part) => (part ? part.split(':').map((g) => parseInt(g, 16)) : []);
  const start = parse(head);
  const end = parse(tail);
  const gap = tail === undefined ? [] : Array(8 - start.length - end.length).fill(0);
  return [...start, ...gap, ...end];
}
