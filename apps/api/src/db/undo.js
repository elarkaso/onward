import { DomainError } from '@onward/domain';
import { fromDb } from './mapping.js';
import { loadBefore } from './op-before.js';
import { TX_OPTIONS, bumpRevisions } from './run-command.js';
import { applyUsage, usageDelta } from './usage.js';

/**
 * UC-14 „Zpět“: obnoví před-obraz poslední operace vlastníka (I9).
 *
 * Vrátit jde jen operaci, která je poslední (nejvyšší `seq`) a ještě nebyla
 * vrácena. Jakákoli další datová změna vytvoří novější operaci, takže starší
 * už vrátit nejde (409 UNDO_STALE). Opakování (redo) MVP nemá.
 *
 * @param {{ client: import('mongodb').MongoClient, db: import('mongodb').Db }} mongo
 * @param {{ ownerId: string, opId: string, quotas: typeof import('./usage.js').DEFAULT_QUOTAS,
 *   events?: import('../events/hub.js').EventHub, clientId?: string | null }} params
 *   N18: událost „Zpět“ má `opId: null`. Původní `opId` zná zařízení, které operaci provedlo,
 *   a jeho vlastní dedup by změnu z jiného zařízení ignoroval.
 */
export async function undoOperation(
  { client, db },
  { ownerId, opId, quotas, events, clientId = null },
) {
  /** @type {import('../events/hub.js').ChangeEvent | null} */
  let event = null;
  const result = await client.withSession((session) =>
    session.withTransaction(async () => {
      event = null;
      const announce = (projectIds, projects) => ({
        ownerId,
        projectIds,
        rev: Object.fromEntries(projects.map((p) => [p._id, p.rev])),
        opId: null,
        clientId,
      });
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

      if (latest.backupImport === true && latest.type === 'data.import') {
        const projectIds = /** @type {string[]} */ (latest.projectIds);
        const filter = { ownerId, projectId: { $in: projectIds } };
        const tasks = db.collection('tasks');
        const [notes] = await tasks
          .aggregate(
            [
              { $match: filter },
              {
                $group: {
                  _id: null,
                  bytes: { $sum: { $strLenBytes: { $ifNull: ['$note', ''] } } },
                },
              },
            ],
            { session },
          )
          .toArray();
        const removedTasks = await tasks.deleteMany(filter, { session });
        const removedSections = await db.collection('sections').deleteMany(filter, { session });
        const removedProjects = await db
          .collection('projects')
          .deleteMany({ ownerId, _id: { $in: projectIds } }, { session });
        await applyUsage(
          db,
          ownerId,
          {
            tasks: -removedTasks.deletedCount,
            sections: -removedSections.deletedCount,
            projects: -removedProjects.deletedCount,
            noteBytes: -(notes?.bytes ?? 0),
          },
          session,
          quotas,
        );
        await ops.updateOne(
          { _id: opId, ownerId },
          { $set: { undoneAt: new Date() } },
          { session },
        );
        event = announce(projectIds, []);
        await events?.record(event, session);
        return { projectIds, changes: { projects: { upsert: [], remove: projectIds } } };
      }

      /** @type {Record<string, { upsert: any[], remove: string[] }>} */
      const changes = {};
      const track = (c) => (changes[c] ??= { upsert: [], remove: [] });
      // TS6: dokumenty před a po vrácení (počty a velikost poznámek v `users.usage`).
      const usage = [];
      const projection = { note: 1 };

      // TS13: velký před-obraz je rozdělený v `opChunks`.
      for (const { c, _id, doc } of await loadBefore(db, latest, session)) {
        const collection = db.collection(/** @type {string} */ (c));
        if (doc === null) {
          const removed = await collection.findOneAndDelete(
            { _id, ownerId },
            { session, projection },
          );
          usage.push({ c, before: removed, after: null });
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
        const replaced = await collection.findOneAndReplace({ _id, ownerId }, restored, {
          session,
          upsert: true,
          projection,
        });
        usage.push({ c, before: replaced, after: restored });
        if (c !== 'projects') track(c).upsert.push(fromDb(restored));
      }
      await applyUsage(db, ownerId, usageDelta(usage), session, quotas);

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
      event = announce(latest.projectIds, projects);
      await events?.record(event, session);
      return { changes, projectIds: latest.projectIds };
    }, TX_OPTIONS),
  );
  if (event) events?.publish(event);
  return result;
}
