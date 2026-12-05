import { compareRank } from './rank.js';

/** @typedef {import('./state.js').ProjectState} ProjectState */
/** @typedef {import('./state.js').Task} Task */

/** Klíč skupiny sourozenců: děti úkolu, nebo úkoly nejvyšší úrovně oddílu. */
export const parentKey = (sectionId, parentId) => parentId ?? `section:${sectionId}`;

/** @type {WeakMap<Map<string, Task>, Map<string, Task[]>>} */
const childIndexCache = new WeakMap();

/**
 * Index „rodič → seřazené děti“. Počítá se jednou pro každou verzi mapy úkolů
 * (mapy jsou neměnné, takže WeakMap funguje jako memoizace).
 * @param {ProjectState} state
 * @returns {Map<string, Task[]>}
 */
function childIndex(state) {
  let index = childIndexCache.get(state.tasks);
  if (!index) {
    index = new Map();
    for (const task of state.tasks.values()) {
      const key = parentKey(task.sectionId, task.parentId);
      const list = index.get(key);
      if (list) list.push(task);
      else index.set(key, [task]);
    }
    for (const list of index.values()) list.sort(compareRank);
    childIndexCache.set(state.tasks, index);
  }
  return index;
}

/**
 * Seřazení sourozenci (děti úkolu `parentId`, nebo úkoly nejvyšší úrovně oddílu).
 * @param {ProjectState} state
 * @param {string} sectionId
 * @param {string | null} parentId
 * @returns {Task[]}
 */
export function siblingsOf(state, sectionId, parentId) {
  return childIndex(state).get(parentKey(sectionId, parentId)) ?? [];
}

/** Přímé děti úkolu, seřazené. */
export function childrenOf(state, taskId) {
  return childIndex(state).get(taskId) ?? [];
}

/** Úkoly nejvyšší úrovně oddílu, seřazené. */
export function topLevelOf(state, sectionId) {
  return childIndex(state).get(parentKey(sectionId, null)) ?? [];
}

/** Id všech potomků (do hloubky, bez úkolu samotného). */
export function descendantIds(state, taskId) {
  const out = [];
  const stack = [...childrenOf(state, taskId)];
  while (stack.length) {
    const task = stack.pop();
    out.push(task._id);
    stack.push(...childrenOf(state, task._id));
  }
  return out;
}

/** Id předků od rodiče ke kořeni. */
export function ancestorIds(state, taskId) {
  const out = [];
  let parentId = state.tasks.get(taskId)?.parentId ?? null;
  while (parentId) {
    out.push(parentId);
    parentId = state.tasks.get(parentId)?.parentId ?? null;
  }
  return out;
}

/** Hloubka úkolu: 0 = nejvyšší úroveň. */
export function depthOf(state, taskId) {
  return ancestorIds(state, taskId).length;
}

/** Oddíly projektu seřazené podle pořadí. N16: jen aktivní, archivované jsou skryté všude. */
export function sectionsOf(state, projectId) {
  return allSectionsOf(state, projectId).filter((s) => !s.archivedAt);
}

/** N16: archivované oddíly projektu (podle pořadí, obnovují se na své místo). */
export function archivedSectionsOf(state, projectId) {
  return allSectionsOf(state, projectId).filter((s) => s.archivedAt);
}

function allSectionsOf(state, projectId) {
  return [...state.sections.values()].filter((s) => s.projectId === projectId).sort(compareRank);
}

/** Projekty se zvoleným stavem seřazené podle pořadí. */
export function projectsByStatus(projects, status) {
  return [...projects].filter((p) => p.status === status).sort(compareRank);
}

/**
 * Ukazatel `n/m` u rodiče: počítá jen PŘÍMÉ potomky (vize 3.2).
 * @returns {{ done: number, total: number }}
 */
export function childProgress(state, taskId) {
  const children = childrenOf(state, taskId);
  return { done: children.filter((t) => t.done).length, total: children.length };
}

/**
 * Úkoly nejvyšší úrovně oddílu rozdělené na otevřené (podle pořadí)
 * a dokončené (od nejnověji dokončeného).
 */
export function splitTopLevel(state, sectionId) {
  const all = topLevelOf(state, sectionId);
  const open = all.filter((t) => !t.done);
  const done = all
    .filter((t) => t.done)
    .sort((a, b) => (b.doneAt ?? '').localeCompare(a.doneAt ?? '') || compareRank(a, b));
  return { open, done };
}

/** Počet u hlavičky oddílu = otevřené úkoly nejvyšší úrovně. */
export function sectionOpenCount(state, sectionId) {
  return topLevelOf(state, sectionId).filter((t) => !t.done).length;
}

/** Průběh projektu nad úkoly nejvyšší úrovně („7 z 16 hotovo“). */
export function projectProgress(state, projectId) {
  let open = 0;
  let done = 0;
  for (const section of sectionsOf(state, projectId)) {
    for (const task of topLevelOf(state, section._id)) {
      if (task.done) done += 1;
      else open += 1;
    }
  }
  return { open, done, total: open + done };
}

/**
 * Počty pro potvrzovací dialog D2 („2 úkoly a 4 pod-úkoly“).
 * @param {ProjectState} state
 * @param {{ sectionId?: string, projectId?: string, taskId?: string }} scope
 */
export function deleteCounts(state, { sectionId, projectId, taskId }) {
  let tasks = 0;
  let subtasks = 0;
  let sections = 0;
  for (const task of state.tasks.values()) {
    const inScope = taskId
      ? task._id === taskId || ancestorIds(state, task._id).includes(taskId)
      : sectionId
        ? task.sectionId === sectionId
        : task.projectId === projectId;
    if (!inScope) continue;
    if (task.parentId === null || task._id === taskId) tasks += 1;
    else subtasks += 1;
  }
  // Smazání projektu smaže i archivované oddíly.
  if (projectId) sections = allSectionsOf(state, projectId).length;
  return { sections, tasks, subtasks };
}

/**
 * Viditelné řádky oddílu v pořadí vykreslení (pro klávesnici a tažení).
 * Otevřené úkoly nejvyšší úrovně s rozbalenými potomky, potom (je-li skupina
 * rozbalená) dokončené úkoly nejvyšší úrovně.
 * @param {ProjectState} state
 * @param {string} sectionId
 * @param {{ expanded: Set<string>, showDone: boolean }} view
 * @returns {Array<{ task: Task, depth: number, hasChildren: boolean }>}
 */
export function visibleRows(state, sectionId, { expanded, showDone }) {
  const rows = [];
  const walk = (task, depth) => {
    const children = childrenOf(state, task._id);
    rows.push({ task, depth, hasChildren: children.length > 0 });
    if (children.length && expanded.has(task._id)) {
      for (const child of children) walk(child, depth + 1);
    }
  };
  const { open, done } = splitTopLevel(state, sectionId);
  for (const task of open) walk(task, 0);
  if (showDone) for (const task of done) walk(task, 0);
  return rows;
}

// ---------- N9: řazení podle termínu / priority ----------

/** Způsoby řazení úkolů v projektu. `manual` = ruční pořadí (`rank`), výchozí. */
export const SORT_MODES = /** @type {const} */ (['manual', 'due', 'priority']);

const PRIORITY_ORDER = { high: 0, medium: 1, low: 2, none: 3 };

/** Termín vzestupně, úkoly bez termínu na konec. */
const compareDue = (a, b) => {
  if (a.due === b.due) return 0;
  if (a.due === null) return 1;
  if (b.due === null) return -1;
  return a.due < b.due ? -1 : 1;
};
const comparePriority = (a, b) => PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority];

/**
 * Porovnávací funkce pro řazení sourozenců. Při shodě vždy rozhodne ruční pořadí,
 * takže výsledek je stabilní a předvídatelný.
 * @param {'manual' | 'due' | 'priority'} sort
 */
export function compareTasksBy(sort) {
  if (sort === 'due')
    return (a, b) => compareDue(a, b) || comparePriority(a, b) || compareRank(a, b);
  if (sort === 'priority') {
    return (a, b) => comparePriority(a, b) || compareDue(a, b) || compareRank(a, b);
  }
  return compareRank;
}

/**
 * Seřadí sourozence podle zvoleného způsobu. Ruční pořadí vrátí seznam beze změny
 * (index stromu je už seřazený podle `rank`), jinak kopii.
 * @template {import('./state.js').Task} T
 * @param {T[]} list
 * @param {'manual' | 'due' | 'priority'} [sort]
 * @returns {T[]}
 */
export function sortTasks(list, sort = 'manual') {
  return sort === 'manual' ? list : [...list].sort(compareTasksBy(sort));
}
