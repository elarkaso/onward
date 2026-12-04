import { DomainError } from '@onward/domain';
import { fromDb } from './mapping.js';
import { TX_OPTIONS, bumpRevisions } from './run-command.js';

/**
 * UC-14 „Zpět“: obnoví před-obraz poslední operace vlastníka (I9).
 *
 * Vrátit jde jen operaci, která je poslední (nejvyšší `seq`) a ještě nebyla
 * vrácena. Jakákoli další datová změna vytvoří novější operaci, takže starší
 * už vrátit nejde (409 UNDO_STALE). Opakování (redo) MVP nemá.
 *
 * @param {{ client: import('mongodb').MongoClient, db: import('mongodb').Db }} mongo
 * @param {{ ownerId: string, opId: string }} params
 */
export async function undoOperation({ client, db }, { ownerId, opId }) {
  return client.withSession((session) =>
    session.withTransaction(async () => {
      const ops = db.collection('ops');
      const [latest] = await ops
        .find({ ownerId }, { session })
        .sort({ seq: -1 })
        .limit(1)
        .toArray();
      // Neexistující (nebo už po 24 h smazaná) operace se chová stejně jako zastaralá.
      // Trvale smazaná položka koše (`purgedAt`) už nemá před-obraz.
      if (!latest || latest._id !== opId || latest.undoneAt || latest.purgedAt) {
        throw new DomainError('UNDO_STALE', `op ${opId}`);
      }

      /** @type {Record<string, { upsert: any[], remove: string[] }>} */
      const changes = {};
      const track = (c) => (changes[c] ??= { upsert: [], remove: [] });

      for (const { c, _id, doc } of latest.before) {
        const collection = db.collection(c);
        if (doc === null) {
          await collection.deleteOne({ _id, ownerId }, { session });
          track(c).remove.push(_id);
          continue;
        }
        let restored = doc;
        if (c === 'projects') {
          // Revize jen roste: obnovený projekt převezme aktuální `rev`.
          const current = await collection.findOne(
            { _id, ownerId },
            { session, projection: { rev: 1 } },
          );
          restored = { ...doc, rev: current?.rev ?? doc.rev };
        }
        await collection.replaceOne({ _id, ownerId }, restored, { session, upsert: true });
        if (c !== 'projects') track(c).upsert.push(fromDb(restored));
      }

      const projects = await bumpRevisions(db, ownerId, latest.projectIds, session);
      const removedProjects = changes.projects?.remove ?? [];
      if (projects.length || removedProjects.length) {
        changes.projects = { upsert: projects, remove: removedProjects };
      }
      await ops.updateOne({ _id: opId, ownerId }, { $set: { undoneAt: new Date() } }, { session });
      // „Zpět“ po obnovení z koše: položka je znovu smazaná, vrátí se tedy i do koše.
      if (latest.sourceOpId) {
        await ops.updateOne(
          { _id: latest.sourceOpId, ownerId },
          { $set: { restoredAt: null } },
          { session },
        );
      }
      return { changes, projectIds: latest.projectIds };
    }, TX_OPTIONS),
  );
}
