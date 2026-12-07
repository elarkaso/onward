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

/**
 * TS46: zadržená data se účtují podle skutečné velikosti dokumentů: BSON celého dokumentu
 * operace (před-obraz, `projectIds`, popis koše i pole příkazu) a každé části v `opChunks`, plus
 * `DOC_OVERHEAD_BYTES` za dokument (záznamy v indexech a režie úložiště).
 *
 * Operace i každá část nesou vlastní `retainedBytes` a operace s částmi i jejich součet
 * (`chunkBytes`). Části se měří samostatně podle `ownerId`: když operaci smaže TTL dřív než její
 * části (části vyprší o hodinu později), zůstávají účtované, dokud je nesmaže i TTL.
 */
export const DOC_OVERHEAD_BYTES = 256;
/** Dokument nese vlastní `retainedBytes`; počítá se s 8bajtovým číslem (horní mez). */
const SIZE_PLACEHOLDER = 2 ** 40;
/**
 * Pole, která operace dostane až později (vrácení, obnova z koše, trvalé smazání): jejich
 * nejvyšší velikost se rezervuje už při zápisu, takže pozdější drobné změny dokumentu
 * zadržená data nezvětší.
 */
const LATER_FIELDS = { undoneAt: new Date(0), restoredAt: new Date(0), purgedAt: new Date(0) };

/** Velikost dokumentu v bajtech pro účtování (TS46). */
export const docBytes = (doc) => DOC_OVERHEAD_BYTES + BSON.calculateObjectSize(doc);

/**
 * `ops.retainedBytes`: dokument operace bez částí (ty se účtují zvlášť, `chunkBytes`).
 * @param {Record<string, any>} op dokument operace (bez nebo s `retainedBytes`)
 */
export const opRetainedBytes = (op) =>
  docBytes({ ...op, ...LATER_FIELDS, retainedBytes: SIZE_PLACEHOLDER });

/** `opChunks.retainedBytes` jedné části. */
export const chunkRetainedBytes = (chunk) =>
  docBytes({ ...chunk, retainedBytes: SIZE_PLACEHOLDER });

/** Co po smazání operace uvolní: její dokument i části. */
export const opTotalBytes = (op) => (op.retainedBytes ?? 0) + (op.chunkBytes ?? 0);

export const chunkIds = (opId, count) => Array.from({ length: count }, (_, i) => `${opId}:${i}`);

/**
 * Uloží velký před-obraz do `opChunks` (ve stejné transakci jako operaci).
 * @returns {Promise<{ stored: { before: any[], beforeChunks?: number }, chunkBytes: number }>}
 *   `stored` = pole pro dokument operace; `chunkBytes` = účtovaná velikost částí (TS46)
 */
export async function storeBefore(db, session, { opId, ownerId, expiresAt, before }) {
  const sizes = before.map((entry) => BSON.calculateObjectSize(entry));
  if (sizes.reduce((sum, size) => sum + size, 0) <= INLINE_BEFORE_BYTES) {
    return { stored: { before }, chunkBytes: 0 };
  }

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
  const docs = parts.map((part, index) => {
    const chunk = {
      _id: ids[index],
      opId,
      ownerId,
      index,
      before: part,
      expiresAt: chunkExpiresAt,
    };
    return { ...chunk, retainedBytes: chunkRetainedBytes(chunk) };
  });
  await db.collection('opChunks').insertMany(docs, { session });
  return {
    stored: { before: [], beforeChunks: parts.length },
    chunkBytes: docs.reduce((sum, doc) => sum + doc.retainedBytes, 0),
  };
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

/** Smaže části před-obrazu operací (`session` = ve stejné transakci jako změna operací). */
export async function deleteBeforeChunks(db, ops, session) {
  const ids = ops.flatMap((op) => chunkIds(op._id, op.beforeChunks ?? 0));
  if (ids.length === 0) return;
  await db.collection('opChunks').deleteMany({ _id: { $in: ids } }, { session });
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
