import { DomainError } from '../errors.js';
import { rankAfter } from '../rank.js';
import { ChangeSet } from '../state.js';
import { ancestorIds, descendantIds, siblingsOf } from '../tree.js';
import { assertActive, getSection, getTask, stamps } from './guards.js';

/**
 * I4 nahoru: znovu otevře hotové předky (nový nebo otevřený úkol pod hotovým rodičem).
 * @param {import('../state.js').ProjectState} state
 * @param {string | null} parentId první předek (rodič)
 * @param {ChangeSet} changes
 * @param {string} iso
 */
export function reopenDoneAncestors(state, parentId, changes, iso) {
  if (!parentId) return;
  for (const id of [parentId, ...ancestorIds(state, parentId)]) {
    const task = state.tasks.get(id);
    if (task?.done) {
      changes.upsert('tasks', { ...task, done: false, doneAt: null, updatedAt: iso });
    }
  }
}

/** Rodič musí existovat a ležet ve stejném oddílu (I3). */
function assertParentInSection(state, parentId, sectionId) {
  if (parentId === null) return;
  const parent = getTask(state, parentId);
  if (parent.sectionId !== sectionId) {
    throw new DomainError('VALIDATION', `parent ${parentId} is not in section ${sectionId}`);
  }
}

/** UC-03, UC-04: nový úkol nebo pod-úkol. */
export function createTask(state, input, now) {
  const { id, sectionId, parentId, afterId, title, priority, due, note } = input;
  const section = getSection(state, sectionId);
  assertActive(state, section.projectId);
  assertParentInSection(state, parentId, sectionId);

  const iso = now.toISOString();
  const changes = new ChangeSet().upsert('tasks', {
    _id: id,
    projectId: section.projectId,
    sectionId,
    parentId,
    rank: rankAfter(siblingsOf(state, sectionId, parentId), afterId),
    title,
    done: false,
    doneAt: null,
    priority: priority ?? 'none',
    due: due ?? null,
    note: note ?? '',
    ...stamps(iso),
  });
  reopenDoneAncestors(state, parentId, changes, iso);
  return changes.toJSON();
}

/** UC-08: změní jen poslaná pole. */
export function updateTask(state, { id, ...fields }, now) {
  const task = getTask(state, id);
  assertActive(state, task.projectId);
  const patch = Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined));
  return new ChangeSet()
    .upsert('tasks', { ...task, ...patch, updatedAt: now.toISOString() })
    .toJSON();
}

/** UC-05: dokončí úkol a všechny jeho otevřené potomky (I4 dolů). Rank zůstává (I7). */
export function completeTask(state, { id }, now) {
  const task = getTask(state, id);
  assertActive(state, task.projectId);
  const iso = now.toISOString();
  const changes = new ChangeSet();
  for (const taskId of [id, ...descendantIds(state, id)]) {
    const current = state.tasks.get(taskId);
    if (!current.done) {
      changes.upsert('tasks', { ...current, done: true, doneAt: iso, updatedAt: iso });
    }
  }
  return changes.toJSON();
}

/** UC-06: znovu otevře úkol a jeho hotové předky (I4 nahoru). Potomci zůstanou. */
export function reopenTask(state, { id }, now) {
  const task = getTask(state, id);
  assertActive(state, task.projectId);
  const iso = now.toISOString();
  const changes = new ChangeSet();
  if (task.done) changes.upsert('tasks', { ...task, done: false, doneAt: null, updatedAt: iso });
  reopenDoneAncestors(state, task.parentId, changes, iso);
  return changes.toJSON();
}

/**
 * UC-07: jeden příkaz pro všechny formy přesunu (přeřazení, jiný oddíl,
 * jiný projekt, zanoření, vynoření). Přesouvá se vždy celý podstrom (I2).
 * Stav musí obsahovat zdrojový i cílový projekt.
 */
export function moveTask(state, { id, sectionId, parentId, afterId }, now) {
  const task = getTask(state, id);
  const target = getSection(state, sectionId);
  assertActive(state, task.projectId);
  assertActive(state, target.projectId);

  const subtree = descendantIds(state, id);
  if (parentId !== null && (parentId === id || subtree.includes(parentId))) {
    throw new DomainError('MOVE_INTO_SELF', `task ${id} into ${parentId}`);
  }
  assertParentInSection(state, parentId, sectionId);

  const iso = now.toISOString();
  const siblings = siblingsOf(state, sectionId, parentId).filter((t) => t._id !== id);
  const placeChanged = task.sectionId !== sectionId || task.parentId !== parentId;
  const changes = new ChangeSet().upsert('tasks', {
    ...task,
    rank: rankAfter(siblings, afterId),
    parentId,
    sectionId,
    projectId: target.projectId,
    updatedAt: iso,
  });

  // I2: celý podstrom patří do oddílu a projektu svého kořene.
  if (task.sectionId !== sectionId) {
    for (const childId of subtree) {
      const child = state.tasks.get(childId);
      changes.upsert('tasks', {
        ...child,
        sectionId,
        projectId: target.projectId,
        updatedAt: iso,
      });
    }
  }
  // I4: otevřený úkol pod hotovým rodičem otevře předky.
  if (placeChanged && !task.done) reopenDoneAncestors(state, parentId, changes, iso);
  return changes.toJSON();
}

/** UC-09: smaže úkol včetně podstromu. */
export function deleteTask(state, { id }) {
  const task = getTask(state, id);
  assertActive(state, task.projectId);
  const changes = new ChangeSet();
  for (const taskId of [id, ...descendantIds(state, id)]) changes.remove('tasks', taskId);
  return changes.toJSON();
}
