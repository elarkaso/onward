import { randomUUID } from 'node:crypto';
import { buildExport, createState, materializePlan } from '@onward/domain';
import { fromDb } from './mapping.js';
import {
  TX_OPTIONS,
  beforeImage,
  bumpRevisions,
  recordOperation,
  writeChanges,
} from './run-command.js';

/**
 * Záloha všech dat vlastníka (aktivní i archivované projekty).
 * @param {import('mongodb').Db} db
 * @param {string} ownerId
 */
export async function exportAll(db, ownerId) {
  const find = (name) => db.collection(name).find({ ownerId }).toArray();
  const projects = await find('projects');
  const sections = await find('sections');
  const tasks = await find('tasks');
  return buildExport(
    { projects: projects.map(fromDb), sections: sections.map(fromDb), tasks: tasks.map(fromDb) },
    new Date(),
  );
}

/**
 * Import plánu jako NOVÝCH projektů v jedné transakci. Zaznamená se jako operace,
 * takže ho „Zpět“ celý odstraní (před-obraz = samé `doc: null`).
 *
 * @param {{ client: import('mongodb').MongoClient, db: import('mongodb').Db }} mongo
 * @param {{ ownerId: string, plan: import('@onward/domain').ImportPlan, names?: any,
 *   quotas: typeof import('./usage.js').DEFAULT_QUOTAS }} params
 */
export async function importPlan({ client, db }, { ownerId, plan, names, quotas }) {
  return client.withSession((session) =>
    session.withTransaction(async () => {
      const now = new Date();
      const existingProjects = (
        await db
          .collection('projects')
          .find({ ownerId }, { session, projection: { rank: 1 } })
          .toArray()
      ).map((project) => ({ _id: project._id, rank: String(project.rank) }));
      const { changes, projectIds, warnings } = materializePlan(plan, {
        existingProjects,
        newId: randomUUID,
        now,
        names,
      });

      // Prázdný výchozí stav: všechny dokumenty jsou nové (insertOne, před-obraz null).
      const empty = createState();
      const before = beforeImage(empty, changes, ownerId);
      await writeChanges(db, ownerId, changes, session, empty, quotas);
      await bumpRevisions(db, ownerId, projectIds, session);
      const opId = await recordOperation(db, session, {
        ownerId,
        type: 'data.import',
        at: now,
        projectIds,
        before,
      });
      return { opId, projectIds, warnings };
    }, TX_OPTIONS),
  );
}
