import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { attemptLimiter, clientKey } from '../src/http/attempts.js';
import { Client, useApp, uuid } from './helpers.js';

const ctx = useApp();

/** Druhá instance API nad stejnou databází s vlastními limity; `inject` jde z 127.0.0.1 = proxy. */
const appWith = (config) =>
  buildApp({
    mongo: ctx.mongo,
    config: { sessionKey: randomBytes(32), cookieSecure: false, trustProxy: 'loopback', ...config },
  });

const from = (ip) => ({ 'x-forwarded-for': ip });

describe('klíč klienta (TS6)', () => {
  it.each([
    ['203.0.113.7', '203.0.113.7'],
    ['::ffff:203.0.113.7', '203.0.113.7'],
    ['::FFFF:cb00:7107', '203.0.113.7'],
    ['2001:db8:1:2:aaaa:bbbb:cccc:dddd', '2001:db8:1:2::/64'],
    ['2001:db8:1:2::1', '2001:db8:1:2::/64'],
    ['2001:0db8:0001:0002:0:0:0:ffff', '2001:db8:1:2::/64'],
    ['2001:db8::1', '2001:db8:0:0::/64'],
    ['fe80::1%eth0', 'fe80:0:0:0::/64'],
    ['::1', '0:0:0:0::/64'],
    ['64:ff9b::192.0.2.33', '64:ff9b:0:0::/64'],
  ])('%s → %s', (ip, key) => {
    expect(clientKey(ip)).toBe(key);
  });
});

describe('počítadlo pokusů (TS6)', () => {
  it('plná paměť vytlačí nejdřív prošlá okna, potom klíč s nejméně pokusy', () => {
    const limiter = attemptLimiter({ name: 'test', max: 3, windowMs: 1000, maxKeys: 3 });
    limiter.hit('target', 0);
    limiter.hit('target', 0);
    limiter.hit('target', 0);
    let error;
    try {
      limiter.hit('target', 400);
    } catch (e) {
      error = e;
    }
    expect(error).toMatchObject({ code: 'RATE_LIMITED', retryAfter: 1 });
    // útočník zaplaví paměť novými klíči: ustupují jeho vlastní klíče, ne `target`
    for (let i = 0; i < 100; i += 1) limiter.hit(`flood-${i}`, 10);
    expect(limiter.size).toBe(3);
    expect(() => limiter.hit('target', 20)).toThrow(/too many attempts/);

    // po konci okna se klíč počítá znovu; prošlá okna (záplava z času 10) uvolní místo
    expect(() => limiter.hit('target', 1000)).not.toThrow();
    limiter.hit('fresh', 1500);
    expect(limiter.size).toBe(2);
  });
});

describe('limity podle klienta (TS6)', () => {
  it('IPv6 klienti z jedné sítě /64 sdílí limit registrací, jiná síť ne', async () => {
    const app = await appWith({ registration: 'closed', registerRateLimit: 2 });
    try {
      const register = (ip) =>
        app.inject({ method: 'POST', url: '/api/auth/register', payload: {}, headers: from(ip) });
      expect((await register('2001:db8:1:2::1')).statusCode).toBe(403);
      expect((await register('2001:db8:1:2::2')).statusCode).toBe(403);
      const blocked = await register('2001:db8:1:2:ffff::3');
      expect(blocked.statusCode).toBe(429);
      expect(blocked.json()).toMatchObject({ code: 'RATE_LIMITED' });
      expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
      expect((await register('2001:db8:1:3::1')).statusCode).toBe(403);
      // IPv4 zapsaná jako IPv6 je tatáž adresa; ostatní IPv4 klienti nesdílí síť ::ffff:0:0/64
      expect((await register('::ffff:198.51.100.1')).statusCode).toBe(403);
      expect((await register('198.51.100.1')).statusCode).toBe(403);
      expect((await register('198.51.100.1')).statusCode).toBe(429);
      expect((await register('198.51.100.2')).statusCode).toBe(403);
    } finally {
      await app.close();
    }
  });

  it('přihlášení: limit na síť /64 i na dvojici síť + e-mail', async () => {
    const app = await appWith({ loginRateLimit: 1 });
    try {
      const login = (email, ip) =>
        app.inject({
          method: 'POST',
          url: '/api/auth/login',
          payload: { email, password: 'spatne-heslo' },
          headers: from(ip),
        });
      expect((await login('a@test.cz', '2001:db8:5:5::1')).statusCode).toBe(401);
      expect((await login('a@test.cz', '2001:db8:5:5::2')).statusCode).toBe(429);
      // na síť celkem 5 × limit; počítají se i odmítnuté pokusy: 2 výše + 3 další e-maily
      for (const email of ['b', 'c', 'd']) {
        expect((await login(`${email}@test.cz`, '2001:db8:5:5::9')).statusCode).toBe(401);
      }
      expect((await login('e@test.cz', '2001:db8:5:5::9')).statusCode).toBe(429);
      expect((await login('a@test.cz', '2001:db8:5:6::1')).statusCode).toBe(401);
    } finally {
      await app.close();
    }
  });
});

describe('limit přihlášeného uživatele (TS6)', () => {
  it('všechny trasy s přihlášením sdílí limit na uživatele, jiný uživatel ho nemá', async () => {
    const app = await appWith({ userRateLimit: 3, registration: 'open' });
    try {
      const signUp = async () => {
        const client = new Client(app);
        const email = `${uuid()}@test.cz`;
        const res = await client.post('/api/auth/register', { email, password: 'limit-na-ucet' });
        expect(res.statusCode).toBe(200);
        return client;
      };
      const alice = await signUp();
      const bob = await signUp();
      expect((await alice.get('/api/projects')).statusCode).toBe(200);
      expect((await alice.get('/api/auth/me')).statusCode).toBe(200);
      expect((await alice.createProject()).res.statusCode).toBe(200);
      const limited = await alice.get('/api/views/today');
      expect(limited.statusCode).toBe(429);
      expect(limited.data.code).toBe('RATE_LIMITED');
      expect(Number(limited.headers['retry-after'])).toBeLessThanOrEqual(60);
      expect((await bob.get('/api/projects')).statusCode).toBe(200);
    } finally {
      await app.close();
    }
  });
});
