import { DELETE_OP_TYPES } from '@onward/domain';
import {
  chunkIds,
  chunkRetainedBytes,
  deleteBeforeChunks,
  opRetainedBytes,
  opTotalBytes,
} from './op-before.js';
import { TX_OPTIONS } from './run-command.js';
import { applyRetention, measureRetention } from './usage.js';

/**
 * TS46: zadržená data účtu. Před-obraz operace (`ops.before`, `opChunks`) je potřeba jen dvakrát:
 * pro „Zpět“ poslední operace (I9) a pro položku koše (smazání na 30 dní). Všechno ostatní se
 * uvolní hned, jak přestane být potřeba, a zbytek hlídá strop `retainedBytes`:
 *
 * - nová operace smaže předchozí, pokud to není položka koše (a po obnovení z koše i položku,
 *   ze které obnova vzešla); „Zpět“ starší operace už nešlo, vrací UNDO_STALE jako dřív,
 * - trvalé smazání z koše uvolní před-obraz; dokument zůstane jen jako značka poslední operace,
 * - každá operace nese `retainedBytes` (skutečná velikost dokumentu a částí, viz `op-before.js`),
 *   počítadlo `users.usage.retainedBytes` je jejich součet; strop platí pro každý zápis operace.
 */

/** Položka koše: smazání, které nebylo vráceno, obnoveno ani trvale smazáno (bez `ownerId`). */
export const TRASH_ITEM = {
  type: { $in: DELETE_OP_TYPES },
  // `null` v dotazu odpovídá i chybějícímu poli.
  undoneAt: null,
  restoredAt: null,
  purgedAt: null,
};

/** Položky koše vlastníka. */
export const inTrash = (ownerId) => ({ ownerId, ...TRASH_ITEM });

/**
 * Smaže operace i s částmi před-obrazu.
 * @returns {Promise<number>} uvolněné bajty
 */
export async function removeOps(db, session, ownerId, ops) {
  if (ops.length === 0) return 0;
  await deleteBeforeChunks(db, ops, session);
  await db
    .collection('ops')
    .deleteMany({ _id: { $in: ops.map((op) => op._id) }, ownerId }, { session });
  return ops.reduce((sum, op) => sum + opTotalBytes(op), 0);
}

const ACCOUNTING = { retainedBytes: 1, chunkBytes: 1, beforeChunks: 1, sourceOpId: 1, seq: 1 };

/**
 * Při zápisu operace `seq` smaže tu předchozí, pokud nepatří do koše, a po obnově z koše
 * i položku, kterou obnova vrátila (po další operaci už obnovu nelze vrátit „Zpět“).
 * @returns {Promise<number>} uvolněné bajty
 */
export async function pruneSuperseded(db, session, ownerId, seq) {
  const ops = db.collection('ops');
  const notTrash = { $nor: [TRASH_ITEM] };
  const previous = await ops.findOne(
    { ownerId, seq: seq - 1, ...notTrash },
    { session, projection: ACCOUNTING },
  );
  if (!previous) return 0;
  const victims = [previous];
  if (previous.sourceOpId) {
    const source = await ops.findOne(
      { _id: previous.sourceOpId, ownerId, ...notTrash },
      { session, projection: ACCOUNTING },
    );
    if (source) victims.push(source);
  }
  return removeOps(db, session, ownerId, victims);
}

/**
 * Trvalé smazání položek koše (`filter` = `inTrash` a případně `_id`). Před-obraz i části se
 * zahodí a uvolněné bajty se odečtou ve stejné transakci. Poslední operace vlastníka zůstane
 * jako značka (I9: starší smazání po ní nesmí jít vrátit); ostatní se smažou celé.
 * @param {{ client: import('mongodb').MongoClient, db: import('mongodb').Db }} mongo
 * @param {import('mongodb').Filter<any> & { ownerId: string }} filter
 * @returns {Promise<{ matchedCount: number, modifiedCount: number }>}
 */
export async function purgeTrash({ client, db }, filter) {
  const { ownerId } = filter;
  return client.withSession((session) =>
    session.withTransaction(async () => {
      const ops = db.collection('ops');
      // Bez před-obrazu (může mít desítky MB); zbytek dokumentu stačí k přepočtu velikosti značky.
      const found = /** @type {any[]} */ (
        await ops.find(filter, { session, projection: { before: 0 } }).toArray()
      );
      if (found.length === 0) return { matchedCount: 0, modifiedCount: 0 };
      const user = await db
        .collection('users')
        .findOne({ _id: ownerId }, { session, projection: { opSeq: 1 } });
      const marker = found.filter((op) => op.seq === user?.opSeq);
      let freed = await removeOps(
        db,
        session,
        ownerId,
        found.filter((op) => op.seq !== user?.opSeq),
      );
      if (marker.length > 0) {
        await deleteBeforeChunks(db, marker, session);
        const purgedAt = new Date();
        for (const op of marker) {
          // Značka zůstane bez před-obrazu, částí i souhrnu položky (název, počty, ID): trvale
          // smazaná položka po sobě nesmí nechat nic čitelného. Účtuje se její skutečná velikost.
          const { beforeChunks: _chunks, chunkBytes: _bytes, trash: _trash, ...rest } = op;
          const retainedBytes = opRetainedBytes({ ...rest, before: [], purgedAt });
          await ops.updateOne(
            { _id: op._id, ownerId },
            {
              $set: { before: [], purgedAt, retainedBytes },
              $unset: { beforeChunks: '', chunkBytes: '', trash: '' },
            },
            { session },
          );
          freed += opTotalBytes(op) - retainedBytes;
        }
      }
      await applyRetention(db, ownerId, { retainedBytes: -freed }, session);
      return { matchedCount: found.length, modifiedCount: found.length };
    }, TX_OPTIONS),
  );
}

/**
 * Migrace TS50 (`migrations.js`): trvale smazané položky z doby před TS50 si v poslední operaci
 * ponechaly souhrn (`ops.trash`: název, počty, ID). Odstraní ho, přepočte `retainedBytes` značek
 * a počítadla dotčených účtů, které je mají. Idempotentní.
 * @param {import('mongodb').Db} db
 */
export async function stripPurgedSummaries(db) {
  const ops = db.collection('ops');
  const owners = new Set();
  for await (const op of ops.find({ purgedAt: { $ne: null }, trash: { $exists: true } })) {
    const { trash: _trash, ...rest } = op;
    await ops.updateOne(
      { _id: op._id },
      { $set: { retainedBytes: opRetainedBytes(rest) }, $unset: { trash: '' } },
    );
    owners.add(op.ownerId);
  }
  const users = db.collection('users');
  for (const ownerId of owners) {
    if (!(await users.countDocuments({ _id: ownerId, usage: { $exists: true } }))) continue;
    const { retainedBytes } = await measureRetention(db, ownerId);
    await users.updateOne({ _id: ownerId }, { $set: { 'usage.retainedBytes': retainedBytes } });
  }
}

/**
 * Migrace TS46 (`migrations.js`): zpětně doplní `ops.retainedBytes`, odstraní operace, které už
 * nejsou potřeba (starší než poslední a mimo koš), a přepočte počítadla účtů, které je mají.
 * Účty bez `usage` se změří při první změně (TS6). Idempotentní.
 * @param {import('mongodb').Db} db
 */
export async function backfillRetention(db) {
  const ops = db.collection('ops');
  const users = db.collection('users');

  for await (const user of users.find({}, { projection: { _id: 1 } })) {
    const [latest] = /** @type {any[]} */ (
      await ops
        .find({ ownerId: user._id }, { projection: { seq: 1, sourceOpId: 1 } })
        .sort({ seq: -1 })
        .limit(1)
        .toArray()
    );
    if (!latest) continue;
    const stale = await ops
      .find(
        {
          ownerId: user._id,
          seq: { $lt: latest.seq },
          // Poslední operace může být obnova z koše; „Zpět“ potřebuje před-obraz zdroje.
          _id: { $ne: latest.sourceOpId ?? null },
          $nor: [TRASH_ITEM],
        },
        { projection: { retainedBytes: 1, chunkBytes: 1, beforeChunks: 1 } },
      )
      .toArray();
    await removeOps(db, undefined, user._id, stale);
  }

  // Části se účtují samostatně (i bez operace, kterou už smazal TTL), a to před operacemi.
  const chunks = db.collection('opChunks');
  for await (const chunk of chunks.find({ retainedBytes: { $exists: false } })) {
    await chunks.updateOne(
      { _id: chunk._id },
      { $set: { retainedBytes: chunkRetainedBytes(chunk) } },
    );
  }
  for await (const op of ops.find({ retainedBytes: { $exists: false } })) {
    const set = { retainedBytes: opRetainedBytes(op) };
    if (op.beforeChunks) {
      const [sum] = await chunks
        .aggregate([
          { $match: { _id: { $in: chunkIds(op._id, op.beforeChunks) } } },
          { $group: { _id: null, bytes: { $sum: '$retainedBytes' } } },
        ])
        .toArray();
      set.chunkBytes = sum?.bytes ?? 0;
    }
    await ops.updateOne({ _id: op._id }, { $set: set });
  }

  for await (const user of users.find({ usage: { $exists: true } }, { projection: { _id: 1 } })) {
    const { retainedBytes, receipts } = await measureRetention(db, user._id);
    await users.updateOne(
      { _id: user._id },
      { $set: { 'usage.retainedBytes': retainedBytes, 'usage.receipts': receipts } },
    );
  }
}
