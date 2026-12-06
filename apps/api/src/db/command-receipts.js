import { createHash } from 'node:crypto';
import { DomainError, idSchema } from '@onward/domain';

const WINDOW_MS = 14 * 86_400_000;
const MAX_CLOCK_SKEW_MS = 5 * 60_000;

/**
 * Jednou vydaný klíč po vypršení nelze znovu provést, ani když TTL už smazal potvrzení.
 * @param {string} ownerId
 * @param {unknown} key
 * @param {string} type
 * @param {unknown} input
 */
export function commandReceipt(ownerId, key, type, input) {
  if (key === undefined) return null;
  if (
    typeof key !== 'string' ||
    !/^\d{13}:/.test(key) ||
    !idSchema.safeParse(key.slice(14)).success
  ) {
    throw new DomainError('VALIDATION', 'invalid command key');
  }
  const issued = Number(key.slice(0, 13));
  const now = Date.now();
  if (issued > now + MAX_CLOCK_SKEW_MS) throw new DomainError('VALIDATION', 'future command key');
  const expiresAt = new Date(issued + WINDOW_MS);
  if (expiresAt.getTime() <= now) throw new DomainError('COMMAND_EXPIRED');
  return {
    _id: `${ownerId}:${key}`,
    ownerId,
    expiresAt,
    fingerprint: createHash('sha256')
      .update(JSON.stringify([type, input]))
      .digest('hex'),
  };
}

/** Obsah dokumentů mezitím mohl změnit jiný klient. Vrátit jen potvrzení a rozsah obnovy. */
export function replayReceipt(receipt, stored) {
  if (stored.fingerprint !== receipt.fingerprint) throw new DomainError('COMMAND_KEY_CONFLICT');
  return { opId: stored.opId, changes: {}, rev: {}, replayed: true, projectIds: stored.projectIds };
}
