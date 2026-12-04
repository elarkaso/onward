import { childrenOf, childProgress, topLevelOf } from '@onward/domain';
import { compareRank } from '@onward/domain';

/**
 * @typedef {{ task: import('@onward/domain').Task, depth: number, hasChildren: boolean,
 *   progress: { done: number, total: number } | null }} Row
 */

/**
 * Řádky oddílu v pořadí vykreslení. Otevřené úkoly nejvyšší úrovně (a právě dokončené, které
 * ještě 600 ms „dohasínají“) tvoří strom, ostatní dokončené jsou ve skupině „Dokončené“.
 * @param {import('@onward/domain').ProjectState} state
 * @param {string} sectionId
 * @param {{ expanded: Set<string>, lingering: Set<string>, topLevelOnly?: boolean }} view
 * @returns {{ open: Row[], done: Row[], doneCount: number }}
 */
export function sectionRows(state, sectionId, { expanded, lingering, topLevelOnly = false }) {
  const walk = (task, depth, out) => {
    const children = childrenOf(state, task._id);
    out.push({
      task,
      depth,
      hasChildren: children.length > 0,
      progress: children.length > 0 ? childProgress(state, task._id) : null,
    });
    if (!topLevelOnly && children.length && expanded.has(task._id)) {
      for (const child of children) walk(child, depth + 1, out);
    }
  };

  const top = topLevelOf(state, sectionId);
  const open = [];
  const done = [];
  const doneTasks = [];
  for (const task of top) {
    if (!task.done || lingering.has(task._id)) walk(task, 0, open);
    else doneTasks.push(task);
  }
  doneTasks.sort((a, b) => (b.doneAt ?? '').localeCompare(a.doneAt ?? '') || compareRank(a, b));
  for (const task of doneTasks) walk(task, 0, done);
  return { open, done, doneCount: top.filter((t) => t.done).length };
}

/** Řetěz předků od kořene k rodiči (pro drobečky detailu). */
export function ancestorChain(state, taskId) {
  const chain = [];
  let parentId = state.tasks.get(taskId)?.parentId ?? null;
  while (parentId) {
    const parent = state.tasks.get(parentId);
    if (!parent) break;
    chain.unshift(parent);
    parentId = parent.parentId;
  }
  return chain;
}
