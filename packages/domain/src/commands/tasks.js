import { DomainError } from '../errors.js';
import { rankAfter } from '../rank.js';
import { ChangeSet } from '../state.js';
import { ancestorIds, childrenOf, descendantIds, sectionsOf, siblingsOf } from '../tree.js';
import {
  assertActive,
  assertSectionActive,
  doneSectionOf,
  getSection,
  getTask,
  stamps,
} from './guards.js';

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

/** Úkol se smí měnit jen v aktivním projektu (I5) a aktivním oddílu (N16). */
function assertEditable(state, task) {
  assertActive(state, task.projectId);
  assertSectionActive(state, task.sectionId);
}

/** Podoba dokumentu v rozpracované sadě změn (příkaz ho mohl už upravit). */
const pending = (changes, state, id) => changes.upserts.tasks.get(id) ?? state.tasks.get(id);

/** I4 dolů: úkol a všechny jeho otevřené potomky jsou hotové. */
function completeSubtree(state, changes, id, iso) {
  for (const taskId of [id, ...descendantIds(state, id)]) {
    const current = pending(changes, state, taskId);
    if (!current.done) {
      changes.upsert('tasks', { ...current, done: true, doneAt: iso, updatedAt: iso });
    }
  }
}

/**
 * Přesune úkol nejvyšší úrovně s podstromem na začátek oddílu ve stejném projektu (I2)
 * a doplní pole `fields` (N16: `doneFromSectionId`).
 */
function relocateToTop(state, changes, id, sectionId, fields, iso) {
  const task = pending(changes, state, id);
  changes.upsert('tasks', {
    ...task,
    ...fields,
    sectionId,
    parentId: null,
    rank: rankAfter(siblingsOf(state, sectionId, null), null),
    updatedAt: iso,
  });
  for (const childId of descendantIds(state, id)) {
    changes.upsert('tasks', { ...pending(changes, state, childId), sectionId, updatedAt: iso });
  }
}

/** UC-03, UC-04: nový úkol nebo pod-úkol. */
export function createTask(state, input, now) {
  const { id, sectionId, parentId, afterId, title, priority, due, note } = input;
  const section = getSection(state, sectionId);
  assertActive(state, section.projectId);
  assertSectionActive(state, sectionId);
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
  assertEditable(state, task);
  const patch = Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined));
  return new ChangeSet()
    .upsert('tasks', { ...task, ...patch, updatedAt: now.toISOString() })
    .toJSON();
}

/**
 * UC-05: dokončí úkol a všechny jeho otevřené potomky (I4 dolů). Rank zůstává (I7).
 * N16: úkol nejvyšší úrovně v projektu s oddílem pro dokončené se tam přesune (na začátek)
 * a pamatuje si, odkud přišel. Jeden příkaz = jedna operace = jedno „Zpět“.
 */
export function completeTask(state, { id }, now) {
  const task = getTask(state, id);
  assertEditable(state, task);
  const iso = now.toISOString();
  const changes = new ChangeSet();
  completeSubtree(state, changes, id, iso);
  const doneSectionId = doneSectionOf(state, task.projectId);
  if (task.parentId === null && doneSectionId && task.sectionId !== doneSectionId) {
    relocateToTop(state, changes, id, doneSectionId, { doneFromSectionId: task.sectionId }, iso);
  }
  return changes.toJSON();
}

/**
 * N16: kam se vrátí znovu otevřený úkol z oddílu pro dokončené: do oddílu, odkud přišel,
 * když ještě existuje a je aktivní, jinak do prvního jiného aktivního oddílu projektu.
 */
export function reopenTargetSection(state, task, doneSectionId) {
  const from = task.doneFromSectionId ? state.sections.get(task.doneFromSectionId) : null;
  if (from && !from.archivedAt && from.projectId === task.projectId && from._id !== doneSectionId) {
    return from._id;
  }
  return sectionsOf(state, task.projectId).find((s) => s._id !== doneSectionId)?._id ?? null;
}

/**
 * UC-06: znovu otevře úkol a jeho hotové předky (I4 nahoru). Potomci zůstanou.
 * N16: úkol nejvyšší úrovně z oddílu pro dokončené se vrátí na začátek oddílu, odkud přišel.
 */
export function reopenTask(state, { id }, now) {
  const task = getTask(state, id);
  assertEditable(state, task);
  const iso = now.toISOString();
  const changes = new ChangeSet();
  if (task.done) {
    changes.upsert('tasks', {
      ...task,
      done: false,
      doneAt: null,
      doneFromSectionId: null,
      updatedAt: iso,
    });
  }
  reopenDoneAncestors(state, task.parentId, changes, iso);
  const doneSectionId = doneSectionOf(state, task.projectId);
  if (task.done && task.parentId === null && task.sectionId === doneSectionId) {
    const target = reopenTargetSection(state, task, doneSectionId);
    if (target) relocateToTop(state, changes, id, target, {}, iso);
  }
  return changes.toJSON();
}

/**
 * UC-07: jeden příkaz pro všechny formy přesunu (přeřazení, jiný oddíl,
 * jiný projekt, zanoření, vynoření). Přesouvá se vždy celý podstrom (I2).
 * Stav musí obsahovat zdrojový i cílový projekt.
 *
 * N16: přetažení otevřeného úkolu nejvyšší úrovně do oddílu pro dokončené ho dokončí
 * (i s potomky, I4); vytažení hotového úkolu odtamtud ho znovu otevře.
 */
export function moveTask(state, { id, sectionId, parentId, afterId }, now) {
  const task = getTask(state, id);
  const target = getSection(state, sectionId);
  assertEditable(state, task);
  assertActive(state, target.projectId);
  assertSectionActive(state, sectionId);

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

  // N16: oddíl pro dokončené.
  const intoDone = sectionId === doneSectionOf(state, target.projectId);
  const outOfDone = task.sectionId === doneSectionOf(state, task.projectId);
  if (parentId === null && task.sectionId !== sectionId) {
    if (intoDone && !task.done) {
      completeSubtree(state, changes, id, iso);
      changes.upsert('tasks', {
        ...pending(changes, state, id),
        doneFromSectionId: task.sectionId,
      });
    } else if (outOfDone && !intoDone && task.done) {
      changes.upsert('tasks', {
        ...pending(changes, state, id),
        done: false,
        doneAt: null,
        doneFromSectionId: null,
      });
    }
  }
  return changes.toJSON();
}

/** UC-09: smaže úkol včetně podstromu. */
export function deleteTask(state, { id }) {
  const task = getTask(state, id);
  assertEditable(state, task);
  const changes = new ChangeSet();
  for (const taskId of [id, ...descendantIds(state, id)]) changes.remove('tasks', taskId);
  return changes.toJSON();
}

/**
 * N29: vstup příkazu `task.duplicate`: nové id pro úkol a každého jeho potomka v `state`.
 * @param {import('../state.js').ProjectState} state
 * @param {string} id
 * @param {() => string} newId
 */
export function duplicateInput(state, id, newId) {
  return {
    id,
    ids: Object.fromEntries([id, ...descendantIds(state, id)].map((t) => [t, newId()])),
  };
}

/**
 * N29: kopie úkolu s celým podstromem hned za originálem. Kopie má nová id (`ids`), stejné
 * atributy (název, priorita, termín, poznámka, pořadí potomků) a je nehotová, i když originál
 * nebo jeho potomci hotoví jsou. Pod hotovým rodičem ho znovu otevře (I4 nahoru, jako nový úkol).
 * Potomek, který v `ids` chybí (přibyl na jiném zařízení po sestavení vstupu), se nekopíruje
 * ani s podstromem: kopíruje se to, co uživatel viděl. Jeden příkaz = jedno „Zpět“.
 */
export function duplicateTask(state, { id, ids }, now) {
  const task = getTask(state, id);
  assertEditable(state, task);
  const iso = now.toISOString();
  const changes = new ChangeSet();
  const copy = (source, parentId, rank) => {
    const copyId = ids[source._id];
    if (!copyId) return;
    if (state.tasks.has(copyId)) throw new DomainError('VALIDATION', `task ${copyId} exists`);
    changes.upsert('tasks', {
      _id: copyId,
      projectId: task.projectId,
      sectionId: task.sectionId,
      parentId,
      rank,
      title: source.title,
      done: false,
      doneAt: null,
      priority: source.priority,
      due: source.due,
      note: source.note,
      ...stamps(iso),
    });
    for (const child of childrenOf(state, source._id)) copy(child, copyId, child.rank);
  };
  copy(task, task.parentId, rankAfter(siblingsOf(state, task.sectionId, task.parentId), id));
  reopenDoneAncestors(state, task.parentId, changes, iso);
  return changes.toJSON();
}
