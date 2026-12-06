import { randomUUID } from 'node:crypto';
import { EXPORT_FORMAT, EXPORT_VERSION, createState, materializePlan } from '@onward/domain';
import { fromDb } from './mapping.js';
import {
  TX_OPTIONS,
  beforeImage,
  bumpRevisions,
  recordOperation,
  writeChanges,
} from './run-command.js';

/**
 * Jeden snapshot všech dat účtu. Čte po dávkách a řadí podle indexu; do proudu
 * serializuje vždy jediný dokument ve v1 formátu.
 * @param {{ client: import('mongodb').MongoClient, db: import('mongodb').Db }} mongo
 * @param {string} ownerId
 * @param {string} exportedAt
 * @param {AbortSignal} signal
 */
export async function* streamExport({ client, db }, ownerId, exportedAt, signal) {
  const session = client.startSession({ snapshot: true });
  try {
    const header = JSON.stringify({ format: EXPORT_FORMAT, version: EXPORT_VERSION, exportedAt });
    yield header.slice(0, -1);
    for (const name of ['projects', 'sections', 'tasks']) {
      yield `,\n"${name}":[`;
      const sort = /** @type {const} */ ({ rank: 1, _id: 1 });
      const cursor = db
        .collection(name)
        .find({ ownerId }, { hint: { ownerId: 1, ...sort }, sort, batchSize: 32, session, signal });
      let separator = '\n';
      for await (const doc of cursor) {
        yield separator + JSON.stringify(fromDb(doc));
        separator = ',\n';
      }
      yield ']';
    }
    yield '\n}\n';
  } finally {
    await session.endSession();
  }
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
