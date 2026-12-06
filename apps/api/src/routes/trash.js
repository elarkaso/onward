import { DELETE_OP_TYPES, DomainError, describeDeleted, idSchema } from '@onward/domain';
import { z } from 'zod';
import { deletedDocs, dropBeforeChunks, loadBefore } from '../db/op-before.js';
import { runCommand } from '../db/run-command.js';
import { clientIdOf } from '../http/client-id.js';
import { parseInputWith } from '../http/parse.js';

const params = z.object({ opId: idSchema });

/** Položky koše: smazání, která nebyla vrácena, obnovena ani trvale smazána. */
const inTrash = (ownerId) => ({
  ownerId,
  type: { $in: DELETE_OP_TYPES },
  // `null` v dotazu odpovídá i chybějícímu poli.
  undoneAt: null,
  restoredAt: null,
  purgedAt: null,
});

/** N6: koš — seznam smazaných položek, obnovení a trvalé smazání. */
export default async function trashRoutes(app) {
  const { db } = app.mongo;
  const ops = db.collection('ops');
  const guarded = { preHandler: app.requireUser };

  app.get('/api/trash', guarded, async (request) => {
    const ownerId = request.userId;
    // TS13: seznam potřebuje jen popis položky (`trash`), před-obraz (až desítky MB) se nečte.
    const found = await ops
      .find(inTrash(ownerId), { projection: { before: 0 } })
      .sort({ at: -1 })
      .limit(500)
      .toArray();
    // Smazání z doby před TS13 popis doplnila migrace `ts13-trash-summary` (TS19).
    const items = found.map((op) => ({ op, ...op.trash }));

    // Kde položka ležela: názvy projektů a oddílů, které ještě existují.
    const projectIds = [...new Set(items.map((i) => i.projectId).filter(Boolean))];
    const sectionIds = [...new Set(items.map((i) => i.sectionId).filter(Boolean))];
    const projects = await db
      .collection('projects')
      .find({ ownerId, _id: { $in: projectIds } }, { projection: { name: 1 } })
      .toArray();
    const sections = await db
      .collection('sections')
      .find({ ownerId, _id: { $in: sectionIds } }, { projection: { name: 1 } })
      .toArray();
    const projectName = new Map(projects.map((p) => [p._id, p.name]));
    const sectionName = new Map(sections.map((s) => [s._id, s.name]));

    return {
      items: items.map(({ op, kind, title, counts, projectId, sectionId }) => ({
        opId: op._id,
        kind,
        title,
        counts,
        deletedAt: op.at.toISOString(),
        expiresAt: op.expiresAt.toISOString(),
        // `null` = projekt mezitím zmizel (obnovit jde až po obnovení projektu).
        projectName: kind === 'project' ? null : (projectName.get(projectId) ?? null),
        sectionName: kind === 'task' ? (sectionName.get(sectionId) ?? null) : null,
      })),
    };
  });

  app.post('/api/trash/:opId/restore', guarded, async (request) => {
    const ownerId = request.userId;
    const { opId } = parseInputWith(params, request.params);
    const op = await ops.findOne({ _id: opId, ...inTrash(ownerId) });
    if (!op) throw new DomainError('NOT_FOUND');
    const deleted = deletedDocs(await loadBefore(db, op));
    const { projectId } = describeDeleted(deleted);

    const result = await runCommand(app.mongo, {
      type: 'trash.restore',
      ownerId,
      quotas: app.quotas,
      events: app.events,
      clientId: clientIdOf(request),
      input: { deleted },
      resolveScope: async () => ({ projectIds: [projectId] }),
      // Obnovení je samo operace: jde vrátit („Zpět“) a pamatuje si, odkud přišlo.
      opFields: { sourceOpId: opId },
      afterWrite: async (session) => {
        const marked = await ops.updateOne(
          { _id: opId, ...inTrash(ownerId) },
          { $set: { restoredAt: new Date() } },
          { session },
        );
        // Souběh: položku mezitím obnovilo jiné zařízení → celá transakce se zruší.
        if (marked.modifiedCount !== 1) throw new DomainError('TRASH_CONFLICT');
      },
    });
    return { ...result, projectIds: [projectId] };
  });

  /**
   * Trvalé smazání: před-obraz se zahodí, záznam zůstane kvůli pořadí operací (I9) do vypršení.
   * TS13: smažou se i části v `opChunks`, ale jen u operací, které tenhle požadavek opravdu
   * označil (`purgedAt`); položku mezitím obnovenou jinde nechá být.
   */
  async function purge(filter, clientId) {
    const purgedAt = new Date();
    const result = await ops.updateMany(filter, { $set: { before: [], purgedAt } });
    const chunked = await ops
      .find(
        { ownerId: filter.ownerId, purgedAt, beforeChunks: { $gt: 0 } },
        { projection: { beforeChunks: 1 } },
      )
      .toArray();
    await dropBeforeChunks(db, chunked);
    // Koš se změnil i na ostatních zařízeních; žádný projekt se nezměnil (`projectIds: []`).
    if (result.modifiedCount > 0) {
      await app.events.emit({
        ownerId: filter.ownerId,
        projectIds: [],
        rev: {},
        opId: null,
        clientId,
      });
    }
    return result;
  }

  app.delete('/api/trash/:opId', guarded, async (request, reply) => {
    const { opId } = parseInputWith(params, request.params);
    const result = await purge({ _id: opId, ...inTrash(request.userId) }, clientIdOf(request));
    if (result.matchedCount === 0) throw new DomainError('NOT_FOUND');
    return reply.code(204).send();
  });

  app.delete('/api/trash', guarded, async (request) => {
    const result = await purge(inTrash(request.userId), clientIdOf(request));
    return { purged: result.modifiedCount };
  });
}
