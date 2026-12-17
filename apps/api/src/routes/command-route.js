import { LABEL_LIMITS } from '@onward/domain';
import { runCommand } from '../db/run-command.js';
import { quotaError } from '../db/usage.js';
import { clientIdOf } from '../http/client-id.js';
import { projectIdOf, projectIdsOf } from '../db/project-state.js';

/**
 * Vytvoří handler, který z HTTP požadavku složí vstup příkazu a spustí ho.
 * Trasy tak obsahují jen „lepidlo“, žádná doménová pravidla.
 *
 * @param {import('fastify').FastifyInstance} app
 * @param {keyof typeof import('@onward/domain').COMMANDS} type typ příkazu z `COMMANDS`
 * @param {(input: any, ctx: { ownerId: string, session: any }) => Promise<import('../db/project-state.js').Scope>} resolveScope
 */
export function commandHandler(app, type, resolveScope) {
  return async (request) => {
    // Tělo + id z cesty (id z cesty má přednost).
    const input = { ...(request.body ?? {}), ...request.params };
    return runCommand(app.mongo, {
      type,
      ownerId: request.userId,
      input,
      requestId: request.headers['idempotency-key'],
      quotas: request.quotas,
      events: app.events,
      clientId: clientIdOf(request),
      resolveScope: (parsed, session) => resolveScope(parsed, { ownerId: request.userId, session }),
    });
  };
}

/** F4: dotaz na vybrané úkoly vlastníka pro `projectIdsOf`. */
const ownerTasks = (input, { ownerId, session }) => ({ ownerId, ids: input.ids, session });

/**
 * Pomocníci pro `resolveScope`: ke kterému projektu dokument patří. Co se z projektu načte,
 * určuje příkaz sám (`commandReads`, TS14).
 */
export function scopes(db) {
  const lookup = async (collection, id, { ownerId, session }) =>
    projectIdOf(db, collection, ownerId, id, session);
  const only = (...ids) => ({ projectIds: ids.filter(Boolean) });

  return {
    /** všechny projekty vlastníka (pořadí v navigaci) */
    allProjects: async () => ({ allProjects: true }),
    /** projekt z pole vstupu */
    project: (field) => async (input) => only(input[field]),
    section: (field) => async (input, ctx) => only(await lookup('sections', input[field], ctx)),
    task: async (input, ctx) => only(await lookup('tasks', input.id, ctx)),
    /** přesun úkolu: zdrojový i cílový projekt */
    taskMove: async (input, ctx) =>
      only(await lookup('tasks', input.id, ctx), await lookup('sections', input.sectionId, ctx)),
    /** F4: projekty všech vybraných úkolů (doména ověří, že je jeden) */
    tasks: async (input, ctx) => only(...(await projectIdsOf(db, ownerTasks(input, ctx)))),
    /** F4: hromadný přesun: projekty vybraných úkolů a cílový projekt */
    tasksMove: async (input, ctx) =>
      only(
        ...(await projectIdsOf(db, ownerTasks(input, ctx))),
        await lookup('sections', input.sectionId, ctx),
      ),
    /**
     * F3: projekty s úkoly se štítkem `input.name`. Přejmenování a smazání štítku mění všechny
     * jeho úkoly v jedné transakci; nad `LABEL_LIMITS.renameTasks` úkolů je odmítne dřív, než je
     * načte (`QUOTA_EXCEEDED` s `labelTasks`).
     */
    label: async (input, { ownerId, session }) => {
      const tasks = db.collection('tasks');
      const filter = { ownerId, labels: input.name };
      const limit = LABEL_LIMITS.renameTasks;
      if ((await tasks.countDocuments(filter, { session, limit: limit + 1 })) > limit) {
        throw quotaError('labelTasks', limit);
      }
      return { projectIds: await tasks.distinct('projectId', filter, { session }) };
    },
  };
}
