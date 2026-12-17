import { SIBLING_FIELDS, createState } from '@onward/domain';
import { fromDb } from './mapping.js';

/**
 * Které projekty příkaz potřebuje (`resolveScope` v routes/command-route.js).
 * @typedef {{ projectIds?: string[], allProjects?: boolean }} Scope
 * - `projectIds`: dotčené projekty; jejich oddíly a úkoly se načtou podle `Reads`
 * - `allProjects`: všechny projekty vlastníka bez obsahu (pořadí v navigaci)
 */

/** Celý obsah projektů (export CSV; `project.delete` má stejný popis v `commandReads`). */
/** @type {import('@onward/domain').Reads} */
const EVERYTHING = { sections: true, tasks: 'all' };

const SIBLING_PROJECTION = Object.fromEntries(SIBLING_FIELDS.map((field) => [field, 1]));

/**
 * Načte projekty vlastníka celé, se všemi oddíly a úkoly.
 * @param {import('mongodb').Db} db
 * @param {string} ownerId
 * @param {Scope} scope
 * @param {import('mongodb').ClientSession} [session]
 * @param {import('mongodb').FindOptions} [options] TS47: `maxTimeMS` pro čtení mimo transakci
 */
export async function loadProjectState(db, ownerId, scope, session, options) {
  return (await loadCommandState(db, ownerId, scope, EVERYTHING, session, options)).state;
}

/**
 * TS14: stav pro příkaz, jen v rozsahu, který příkaz čte (`commandReads` v doméně). Úprava
 * úkolu tak nenačítá tisíce úkolů projektu, jen ten úkol, jeho podstrom, předky a sourozence.
 *
 * Každý dotaz filtruje `ownerId` (I8) a dotčené projekty, takže stav je vždy podmnožinou
 * stavu celých projektů a cizí data se do něj nedostanou (příkaz skončí NOT_FOUND).
 *
 * Podstrom a předci leží v oddílu svého úkolu (I2, I3). Jejich id se spočítají z kostry
 * oddílu (`_id` a `parentId` všech úkolů oddílu, jeden indexovaný dotaz) a potom se načtou
 * celé dokumenty. Sourozenci (`groups`) se načtou jen s poli pro pořadí; jejich id jsou
 * v `partial` a příkaz je nesmí změnit (`assertLoadedFully` v run-command.js).
 *
 * @param {import('mongodb').Db} db
 * @param {string} ownerId
 * @param {Scope} scope
 * @param {import('@onward/domain').Reads} reads
 * @param {import('mongodb').ClientSession} [session]
 * @param {import('mongodb').FindOptions} [options] TS47: `maxTimeMS` pro čtení mimo transakci
 * @returns {Promise<{ state: import('@onward/domain').ProjectState, partial: Set<string> }>}
 */
export async function loadCommandState(db, ownerId, scope, reads, session, options) {
  const ids = scope.projectIds ?? [];
  // Dotazy jdou po sobě: v jedné transakci (session) MongoDB nepovoluje souběžné operace.
  const find = (name, filter, projection) =>
    db
      .collection(name)
      .find(filter, { session, projection, ...options })
      .toArray();

  const projectFilter = scope.allProjects ? { ownerId } : { ownerId, _id: { $in: ids } };
  const projects = (await find('projects', projectFilter)).map(fromDb);
  const inProjects = { ownerId, projectId: { $in: ids } };
  const hasContent = ids.length > 0;
  const sections =
    hasContent && reads.sections ? (await find('sections', inProjects)).map(fromDb) : [];

  /** @type {Map<string, any>} */
  const tasks = new Map();
  const partial = new Set();
  const spec = hasContent ? reads.tasks : undefined;
  const state = () => createState({ projects, sections, tasks: [...tasks.values()] });
  const add = (docs) => {
    for (const doc of docs) {
      tasks.set(doc._id, fromDb(doc));
      partial.delete(doc._id);
    }
  };
  const loadFull = async (taskIds) => {
    const missing = taskIds.filter((taskId) => !tasks.has(taskId) || partial.has(taskId));
    if (missing.length) add(await find('tasks', { ...inProjects, _id: { $in: missing } }));
  };

  if (spec === 'all') {
    add(await find('tasks', inProjects));
  } else if (spec) {
    const known = (list = []) => list.filter(Boolean);
    const subtrees = known(spec.subtrees);
    const paths = known(spec.paths);
    await loadFull([...new Set([...known(spec.ids), ...subtrees, ...paths])]);
    const named = state();
    // F3: úkoly se štítkem (index `{ownerId, labels, done}`).
    if (spec.labels?.length) {
      add(await find('tasks', { ...inProjects, labels: { $in: spec.labels } }));
    }
    if (spec.sections?.length) {
      add(await find('tasks', { ...inProjects, sectionId: { $in: spec.sections } }));
    }

    const roots = (list) => list.filter((taskId) => tasks.has(taskId));
    const treeRoots = [...roots(subtrees), ...roots(paths)];
    if (treeRoots.length) {
      const sectionIds = [...new Set(treeRoots.map((taskId) => tasks.get(taskId).sectionId))];
      const skeleton = await find(
        'tasks',
        { ...inProjects, sectionId: { $in: sectionIds } },
        { parentId: 1 },
      );
      await loadFull(treeIds(skeleton, roots(subtrees), roots(paths)));
    }

    const groups = spec.groups?.(named) ?? [];
    if (groups.length) {
      const siblings = await find(
        'tasks',
        { ...inProjects, $or: groups.map(({ sectionId, parentId }) => ({ sectionId, parentId })) },
        SIBLING_PROJECTION,
      );
      for (const doc of siblings) {
        if (tasks.has(doc._id)) continue;
        tasks.set(doc._id, doc);
        partial.add(doc._id);
      }
    }
  }
  return { state: state(), partial };
}

/**
 * Id potomků (`down`) a předků (`up`) z kostry oddílu `{ _id, parentId }`.
 * Cyklus v datech (porušení I3) nezacyklí výpočet.
 */
function treeIds(skeleton, down, up) {
  const children = new Map();
  const parentOf = new Map();
  for (const { _id, parentId } of skeleton) {
    parentOf.set(_id, parentId);
    if (parentId === null) continue;
    const list = children.get(parentId);
    if (list) list.push(_id);
    else children.set(parentId, [_id]);
  }
  const out = new Set();
  const seenBelow = new Set(down);
  const stack = [...down];
  while (stack.length) {
    for (const child of children.get(stack.pop()) ?? []) {
      if (seenBelow.has(child)) continue;
      seenBelow.add(child);
      out.add(child);
      stack.push(child);
    }
  }
  for (const root of up) {
    const seen = new Set([root]);
    for (let id = parentOf.get(root); id && !seen.has(id); id = parentOf.get(id)) {
      seen.add(id);
      out.add(id);
    }
  }
  return [...out];
}

/**
 * Najde projekt, do kterého patří dokument (oddíl nebo úkol) vlastníka.
 * @returns {Promise<string | null>}
 */
export async function projectIdOf(db, collection, ownerId, id, session) {
  const doc = await db
    .collection(collection)
    .findOne({ _id: id, ownerId }, { session, projection: { projectId: 1 } });
  return doc?.projectId ?? null;
}

/**
 * F4: projekty, do kterých patří úkoly vlastníka (hromadné akce), bez opakování.
 * @param {import('mongodb').Db} db
 * @param {{ ownerId: string, ids: string[], session?: import('mongodb').ClientSession }} query
 * @returns {Promise<string[]>}
 */
export async function projectIdsOf(db, { ownerId, ids, session }) {
  const projectIds = await db
    .collection('tasks')
    .distinct('projectId', { ownerId, _id: { $in: ids } }, { session });
  return projectIds.map(String);
}
