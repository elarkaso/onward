import { childrenOf, childProgress, sortTasks, topLevelOf } from '@onward/domain';
import { compareRank } from '@onward/domain';

/**
 * @typedef {{ task: import('@onward/domain').Task, depth: number, hasChildren: boolean,
 *   progress: { done: number, total: number } | null }} Row
 */

/**
 * Řádky oddílu v pořadí vykreslení. Otevřené úkoly nejvyšší úrovně (a právě dokončené, které
 * ještě 600 ms „dohasínají“) tvoří strom, ostatní dokončené jsou ve skupině „Dokončené“.
 *
 * N9: `sort` řadí sourozence na každé úrovni (termín / priorita, při shodě ruční pořadí).
 * `hideDone` skryje dokončené úkoly i pod-úkoly; „dohasínající“ zůstanou, aby bylo vidět,
 * co se právě stalo. Počty a průběh (`progress`) dál počítají se všemi.
 * @param {import('@onward/domain').ProjectState} state
 * @param {string} sectionId
 * @param {{ expanded: Set<string>, lingering: Set<string>, topLevelOnly?: boolean,
 *   sort?: 'manual' | 'due' | 'priority', hideDone?: boolean }} view
 * @returns {{ open: Row[], done: Row[], doneCount: number, hiddenDoneCount: number }}
 */
export function sectionRows(
  state,
  sectionId,
  { expanded, lingering, topLevelOnly = false, sort = 'manual', hideDone = false },
) {
  const shown = (task) => !hideDone || !task.done || lingering.has(task._id);
  const walk = (task, depth, out) => {
    const children = childrenOf(state, task._id);
    const visible = hideDone ? children.filter(shown) : children;
    out.push({
      task,
      depth,
      // Se skrytými dokončenými nejde rozbalit úkol, pod kterým nic vidět není.
      hasChildren: visible.length > 0,
      progress: children.length > 0 ? childProgress(state, task._id) : null,
    });
    if (!topLevelOnly && visible.length && expanded.has(task._id)) {
      for (const child of sortTasks(visible, sort)) walk(child, depth + 1, out);
    }
  };

  const top = sortTasks(topLevelOf(state, sectionId), sort);
  const open = [];
  const done = [];
  const doneTasks = [];
  for (const task of top) {
    if (!task.done || lingering.has(task._id)) walk(task, 0, open);
    else doneTasks.push(task);
  }
  doneTasks.sort((a, b) => (b.doneAt ?? '').localeCompare(a.doneAt ?? '') || compareRank(a, b));
  if (!hideDone) for (const task of doneTasks) walk(task, 0, done);
  let hiddenDoneCount = 0;
  if (hideDone) {
    for (const task of state.tasks.values()) {
      if (task.sectionId === sectionId && task.done && !lingering.has(task._id)) hiddenDoneCount++;
    }
  }
  return { open, done, doneCount: top.filter((t) => t.done).length, hiddenDoneCount };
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
