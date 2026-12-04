/**
 * Převod mezi doménovými dokumenty a dokumenty v MongoDB.
 *
 * Doména pracuje s čistým JSON (časy jako ISO řetězce, bez `ownerId`), aby
 * stejný kód běžel v prohlížeči. V databázi jsou časy typu Date (kvůli TTL
 * indexu a dotazům) a každý dokument nese `ownerId` (invariant I8).
 */

const DATE_FIELDS = ['createdAt', 'updatedAt', 'doneAt', 'archivedAt'];

/** Doménový dokument → dokument pro MongoDB. */
export function toDb(doc, ownerId) {
  const out = { ...doc, ownerId };
  for (const field of DATE_FIELDS) {
    if (typeof out[field] === 'string') out[field] = new Date(out[field]);
  }
  return out;
}

/** Dokument z MongoDB → doménový dokument. */
export function fromDb(doc) {
  if (!doc) return doc;
  const { ownerId: _ownerId, ...out } = doc;
  for (const field of DATE_FIELDS) {
    if (out[field] instanceof Date) out[field] = out[field].toISOString();
  }
  return out;
}
