import { DomainError } from '../errors.js';
import { rankAfter } from '../rank.js';
import { ChangeSet, applyChanges } from '../state.js';
import { sectionsOf, siblingsOf } from '../tree.js';
import { assertActive } from './guards.js';
import { reopenDoneAncestors } from './tasks.js';

/**
 * N6 Koš. Smazané položky žijí jako před-obraz operace `*.delete` (doc ≠ null).
 * Obnovit je jde i dlouho po smazání, kdy se mezitím data změnila, proto se
 * nevrací slepě (jako „Zpět“), ale přes tento příkaz, který znovu vynutí invarianty.
 */

/** Typy operací, jejichž před-obraz tvoří koš (F4: hromadné smazání úkolů je jedna položka). */
export const DELETE_OP_TYPES = /** @type {const} */ ([
  'task.delete',
  'task.deleteMany',
  'section.delete',
  'project.delete',
]);

/** Jak dlouho zůstávají smazané položky v koši (ostatní operace drží „Zpět“ 24 h). */
export const TRASH_RETENTION_DAYS = 30;

/**
 * @typedef {{ projects: any[], sections: any[], tasks: any[] }} DeletedDocs
 */

/**
 * Co je v koši za položku: kořen smazání, jeho název a počty pro seznam a toast.
 * @param {DeletedDocs} deleted
 */
export function describeDeleted({ projects, sections, tasks }) {
  const ids = new Set(tasks.map((t) => t._id));
  const roots = tasks.filter((t) => !ids.has(t.parentId));
  if (projects.length) {
    return {
      kind: 'project',
      title: projects[0].name,
      projectId: projects[0]._id,
      sectionId: null,
      counts: { sections: sections.length, tasks: tasks.length, subtasks: 0 },
    };
  }
  if (sections.length) {
    return {
      kind: 'section',
      title: sections[0].name,
      projectId: sections[0].projectId,
      sectionId: sections[0]._id,
      counts: { sections: 1, tasks: roots.length, subtasks: tasks.length - roots.length },
    };
  }
  const root = roots[0];
  // F4: hromadné smazání = víc kořenů v jednom projektu. Název je první kořen, oddíl jen společný.
  if (roots.length > 1) {
    return {
      kind: 'tasks',
      title: root.title,
      projectId: root.projectId,
      sectionId: roots.every((t) => t.sectionId === root.sectionId) ? root.sectionId : null,
      counts: { sections: 0, tasks: roots.length, subtasks: tasks.length - roots.length },
    };
  }
  return {
    kind: 'task',
    title: root?.title ?? '',
    projectId: root?.projectId ?? null,
    sectionId: root?.sectionId ?? null,
    counts: { sections: 0, tasks: 1, subtasks: tasks.length - 1 },
  };
}

/**
 * Obnoví smazaný projekt, oddíl nebo úkol (s podstromem), F4 i víc úkolů z hromadného smazání.
 *
 * Pravidla:
 * - nic z položky už nesmí existovat (jinak byla obnovena jinak, např. „Zpět“) → `TRASH_CONFLICT`,
 * - oddíl a úkol potřebují svůj projekt; ten musí existovat (`TRASH_TARGET_MISSING`) a být aktivní (I5),
 * - úkol, jehož oddíl mezitím zmizel (nebo je archivovaný), se vrátí do prvního aktivního oddílu; chybí-li rodič,
 *   stane se úkolem nejvyšší úrovně (I2, I3),
 * - otevřený úkol pod mezitím dokončeným rodičem znovu otevře předky (I4).
 *
 * @param {import('../state.js').ProjectState} state stav dotčeného projektu
 * @param {{ deleted: DeletedDocs }} input
 * @param {Date} now
 */
export function restoreDeleted(state, { deleted }, now) {
  const iso = now.toISOString();
  const { kind, projectId } = describeDeleted(deleted);
  const changes = new ChangeSet();
  const touched = (doc) => ({ ...doc, updatedAt: iso });

  const exists = [
    ...deleted.projects.map((d) => state.projects.has(d._id)),
    ...deleted.sections.map((d) => state.sections.has(d._id)),
    ...deleted.tasks.map((d) => state.tasks.has(d._id)),
  ];
  if (exists.some(Boolean)) throw new DomainError('TRASH_CONFLICT', 'already restored');

  if (kind === 'project') {
    for (const doc of deleted.projects) changes.upsert('projects', touched(doc));
    for (const doc of deleted.sections) changes.upsert('sections', touched(doc));
    for (const doc of deleted.tasks) changes.upsert('tasks', touched(doc));
    return changes.toJSON();
  }

  if (!state.projects.has(projectId)) throw new DomainError('TRASH_TARGET_MISSING', projectId);
  assertActive(state, projectId);

  if (kind === 'section') {
    for (const doc of deleted.sections) changes.upsert('sections', touched(doc));
    for (const doc of deleted.tasks) changes.upsert('tasks', touched(doc));
    return changes.toJSON();
  }

  // Úkoly s podstromy: najít místo, kam se vrátí každý kořen. Kořen vrácený jinam jde na konec
  // nového rodiče / oddílu; víc takových kořenů za sebou v původním pořadí (F4).
  const places = restorePlaces(state, deleted);
  const placeOf = new Map(places.map((place) => [place.root._id, place]));
  const ranks = new Map();
  let current = state;
  for (const { root, sectionId, parentId } of places) {
    if (sectionId === root.sectionId && parentId === root.parentId) continue;
    const rank = rankAfter(siblingsOf(current, sectionId, parentId), undefined);
    ranks.set(root._id, rank);
    const placed = { ...root, sectionId, parentId, rank };
    current = applyChanges(current, { tasks: { upsert: [placed], remove: [] } });
  }

  const byId = new Map(deleted.tasks.map((doc) => [doc._id, doc]));
  /** Kořen smazání, pod kterým úkol leží (celý podstrom jde do oddílu kořene, I2). */
  const rootOf = (doc) => {
    let node = doc;
    while (byId.has(node.parentId)) node = byId.get(node.parentId);
    return placeOf.get(node._id);
  };
  for (const doc of deleted.tasks) {
    const place = rootOf(doc);
    const restored = { ...touched(doc), sectionId: place.sectionId };
    if (doc._id === place.root._id) {
      restored.parentId = place.parentId;
      if (ranks.has(doc._id)) restored.rank = ranks.get(doc._id);
    }
    changes.upsert('tasks', restored);
  }
  for (const { root, parentId } of places) {
    if (!root.done) reopenDoneAncestors(state, parentId, changes, iso);
  }
  return changes.toJSON();
}

/**
 * Kam se vrátí smazané úkoly s podstromy (jeden kořen, F4 i víc kořenů hromadného smazání).
 * Oddíl, který zmizel nebo je archivovaný (N16, jen pro čtení), nahradí první aktivní oddíl
 * projektu; rodič zůstane, jen když ještě existuje v cílovém oddílu. TS14: stejnou funkci
 * používá `commandReads` (které sourozence načíst).
 * @param {import('../state.js').ProjectState} state
 * @param {DeletedDocs} deleted
 * @returns {{ root: any, sectionId: string | null, parentId: string | null }[]} v pořadí před-obrazu
 */
export function restorePlaces(state, deleted) {
  const ids = new Set(deleted.tasks.map((t) => t._id));
  return deleted.tasks
    .filter((t) => !ids.has(t.parentId))
    .map((root) => {
      let sectionId = root.sectionId;
      if (!state.sections.get(sectionId) || state.sections.get(sectionId).archivedAt) {
        sectionId = sectionsOf(state, root.projectId)[0]?._id ?? null;
      }
      const parent = root.parentId ? state.tasks.get(root.parentId) : null;
      const parentId = parent && parent.sectionId === sectionId ? parent._id : null;
      return { root, sectionId, parentId };
    });
}
