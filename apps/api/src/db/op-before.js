import { describeDeleted } from '@onward/domain';
import { BSON } from 'mongodb';
import { fromDb } from './mapping.js';

/**
 * TS13: před-obraz operace (`before`, pro „Zpět“ a koš) může být větší než limit dokumentu
 * MongoDB (16 MiB): smazaný projekt nese všechny oddíly a úkoly a poznámka má až ~60 kB.
 * Malý před-obraz zůstává v operaci, velký se rozdělí do kolekce `opChunks`:
 *
 *   ops      { _id, …, before: [], beforeChunks: 3 }
 *   opChunks { _id: `${opId}:0`, opId, ownerId, index: 0, before: […], expiresAt }
 *
 * Id části se dá spočítat, takže čtení i mazání jde přes `_id` bez dalšího indexu.
 */

/** Do této velikosti zůstává před-obraz v dokumentu operace. */
export const INLINE_BEFORE_BYTES = 8 * 1024 * 1024;
/** Největší část v `opChunks` (rezerva pod 16 MiB i pro jednu velkou položku). */
export const CHUNK_BYTES = 4 * 1024 * 1024;
/**
 * Části vyprší až po operaci. TTL monitor maže po dávkách; operace bez částí nesmí ani chvíli
 * existovat, jinak by „Zpět“ nebo obnovení z koše skončilo chybou.
 */
const CHUNK_GRACE_MS = 60 * 60 * 1000;

const chunkIds = (opId, count) => Array.from({ length: count }, (_, i) => `${opId}:${i}`);

/**
 * Uloží velký před-obraz do `opChunks` (ve stejné transakci jako operaci).
 * @returns {Promise<{ before: any[], beforeChunks?: number }>} pole pro dokument operace
 */
export async function storeBefore(db, session, { opId, ownerId, expiresAt, before }) {
  const sizes = before.map((entry) => BSON.calculateObjectSize(entry));
  if (sizes.reduce((sum, size) => sum + size, 0) <= INLINE_BEFORE_BYTES) return { before };

  const parts = [[]];
  let size = 0;
  before.forEach((entry, i) => {
    if (parts.at(-1).length > 0 && size + sizes[i] > CHUNK_BYTES) {
      parts.push([]);
      size = 0;
    }
    parts.at(-1).push(entry);
    size += sizes[i];
  });
  const ids = chunkIds(opId, parts.length);
  const chunkExpiresAt = new Date(expiresAt.getTime() + CHUNK_GRACE_MS);
  await db.collection('opChunks').insertMany(
    parts.map((part, index) => ({
      _id: ids[index],
      opId,
      ownerId,
      index,
      before: part,
      expiresAt: chunkExpiresAt,
    })),
    { session },
  );
  return { before: [], beforeChunks: parts.length };
}

/** Celý před-obraz operace (z dokumentu, nebo složený z `opChunks`). */
export async function loadBefore(db, op, session) {
  if (!op.beforeChunks) return op.before;
  const chunks = await db
    .collection('opChunks')
    .find({ _id: { $in: chunkIds(op._id, op.beforeChunks) }, ownerId: op.ownerId }, { session })
    .sort({ index: 1 })
    .toArray();
  if (chunks.length !== op.beforeChunks) throw new Error(`op ${op._id}: before chunks missing`);
  return chunks.flatMap((chunk) => chunk.before);
}

/** Smaže části před-obrazu operací (trvalé smazání z koše). */
export async function dropBeforeChunks(db, ops) {
  const ids = ops.flatMap((op) => chunkIds(op._id, op.beforeChunks ?? 0));
  if (ids.length === 0) return;
  await db.collection('opChunks').deleteMany({ _id: { $in: ids } });
  await db
    .collection('ops')
    .updateMany({ _id: { $in: ops.map((op) => op._id) } }, { $unset: { beforeChunks: '' } });
}

/** Před-obraz → smazané dokumenty v doménovém tvaru (koš). */
export function deletedDocs(before) {
  const deleted = { projects: [], sections: [], tasks: [] };
  for (const { c, doc } of before) if (doc) deleted[c].push(fromDb(doc));
  return deleted;
}

/**
 * TS13: popis položky koše, uložený při smazání do operace (`ops.trash`). Seznam koše pak
 * před-obraz vůbec nečte.
 */
export function trashSummary(before) {
  const { kind, title, counts, projectId, sectionId } = describeDeleted(deletedDocs(before));
  return { kind, title, counts, projectId, sectionId };
}
