import { DomainError } from '@onward/domain';

/**
 * Počítadlo pokusů v pevném okně, v paměti procesu (API běží v jedné instanci).
 *
 * `@fastify/rate-limit` pustí na jeden požadavek jen jeden limit. Přihlášení ale potřebuje
 * dva: na dvojici IP + e-mail (hádání hesla jednoho účtu) a na samotnou IP (zkoušení
 * jednoho hesla na mnoho e-mailů). Tenhle druhý je tady.
 *
 * @param {{ max: number, windowMs: number, maxKeys?: number }} options
 */
export function attemptLimiter({ max, windowMs, maxKeys = 10_000 }) {
  /** @type {Map<string, { count: number, resetAt: number }>} */
  const windows = new Map();

  return {
    /** Započítá pokus; nad limitem vyhodí 429 RATE_LIMITED. */
    hit(key, now = Date.now()) {
      let entry = windows.get(key);
      if (!entry || entry.resetAt <= now) {
        // Paměť je omezená: nejstarší klíč (první v Map) ustoupí novému.
        if (!entry && windows.size >= maxKeys) windows.delete(windows.keys().next().value);
        entry = { count: 0, resetAt: now + windowMs };
        windows.set(key, entry);
      }
      entry.count += 1;
      if (entry.count > max) throw new DomainError('RATE_LIMITED', `too many attempts from ${key}`);
    },
  };
}
