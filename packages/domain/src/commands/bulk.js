import { DomainError } from '../errors.js';
import { ChangeSet, applyChanges, COLLECTIONS } from '../state.js';
import { assertActive, assertSectionActive, doneSectionOf, getSection, getTask } from './guards.js';
import { completeTask, deleteTask, moveTask, updateTask } from './tasks.js';

/**
 * F4: hromadné akce nad vybranými úkoly. Každá je jeden příkaz = jedna operace, takže „Zpět“
 * vrátí celou skupinu a offline fronta ji odešle jedním požadavkem. Uvnitř se použijí stejné
 * funkce jako u jednoho úkolu, takže platí stejné invarianty (I2–I5, I11, N16, F2).
 *
 * Výběr:
 * - všechny úkoly musí existovat (`NOT_FOUND`) a ležet v jednom projektu (`VALIDATION`),
 * - dokončení, přesun a smazání jednají jen na kořenech výběru: úkol, jehož předek je také
 *   vybraný, jde se svým předkem (I2, I4) a samostatně se nezpracuje,
 * - počet úkolů omezuje schéma (`MAX_BULK_TASKS`).
 */

/** Vybrané úkoly; všechny v jednom projektu. */
function selected(state, ids) {
  const tasks = ids.map((id) => getTask(state, id));
  const { projectId } = tasks[0];
  if (tasks.some((task) => task.projectId !== projectId)) {
    throw new DomainError('VALIDATION', 'selected tasks belong to more projects');
  }
  return tasks;
}

/**
 * Kořeny výběru v pořadí výběru: vybrané úkoly bez vybraného předka.
 * @param {import('../state.js').ProjectState} state
 * @param {string[]} ids
 */
export function selectionRoots(state, ids) {
  const chosen = new Set(ids);
  return ids.filter((id) => {
    const seen = new Set([id]);
    for (let parentId = state.tasks.get(id)?.parentId; parentId;) {
      if (chosen.has(parentId)) return false;
      if (seen.has(parentId)) break;
      seen.add(parentId);
      parentId = state.tasks.get(parentId)?.parentId;
    }
    return true;
  });
}

/**
 * Spustí příkaz jednoho úkolu pro každé id a změny sloučí do jedné sady (poslední podoba
 * dokumentu vyhrává). `sequential`: každý krok vidí výsledek předchozích (pořadí v cílovém
 * oddílu). Bez něj běží všechny kroky nad původním stavem; smí jen tam, kde se kroky nedotýkají
 * stejných dokumentů ani pořadí (úprava polí, smazání oddělených podstromů). Přepočet stavu po
 * každém kroku stojí kopii mapy úkolů a nové seřazení sourozenců.
 * @param {import('../state.js').ProjectState} state
 * @param {string[]} ids
 * @param {(state: import('../state.js').ProjectState, id: string) => import('../state.js').Changes} run
 * @param {{ sequential: boolean }} options
 */
function runEach(state, ids, run, { sequential }) {
  const changes = new ChangeSet();
  let current = state;
  for (const id of ids) {
    const step = run(current, id);
    for (const name of COLLECTIONS) {
      for (const doc of step[name]?.upsert ?? []) changes.upsert(name, doc);
      for (const removed of step[name]?.remove ?? []) changes.remove(name, removed);
    }
    if (sequential) current = applyChanges(current, step);
  }
  return changes.toJSON();
}

/**
 * Hromadné dokončení. Hotové úkoly se přeskočí, opakované posunou termín (F2). Kořeny se
 * zpracují od posledního, takže v oddílu pro dokončené (N16, každý na začátek) zůstane
 * pořadí výběru.
 */
export function completeTasks(state, { ids, today }, now) {
  const [{ projectId }] = selected(state, ids);
  const roots = selectionRoots(state, ids).filter((id) => !state.tasks.get(id).done);
  // Bez oddílu pro dokončené se kroky dotýkají jen oddělených podstromů.
  const sequential = doneSectionOf(state, projectId) !== null;
  return runEach(
    state,
    roots.reverse(),
    (current, id) => completeTask(current, { id, today }, now),
    { sequential },
  );
}

/**
 * Hromadný přesun na konec oddílu jako úkoly nejvyšší úrovně (jako „Přesunout do…“), v pořadí
 * výběru. Úkol, který už v oddílu na nejvyšší úrovni je, zůstane na místě. Do oddílu pro
 * dokončené se úkoly dokončí (N16), opakované jen splní výskyt (F2).
 */
export function moveTasks(state, { ids, sectionId, today }, now) {
  selected(state, ids);
  const target = getSection(state, sectionId);
  assertActive(state, target.projectId);
  assertSectionActive(state, sectionId);
  const roots = selectionRoots(state, ids).filter((id) => {
    const task = state.tasks.get(id);
    return task.sectionId !== sectionId || task.parentId !== null;
  });
  return runEach(
    state,
    roots,
    (current, id) =>
      moveTask(current, { id, sectionId, parentId: null, afterId: undefined, today }, now),
    { sequential: true },
  );
}

/**
 * Hromadná změna priority a / nebo termínu každého vybraného úkolu (i pod-úkolů). Úkol, kterému
 * by se nic nezměnilo, se přeskočí. Termín a opakování jako u jednoho úkolu (I11).
 */
export function updateTasks(state, { ids, ...fields }, now) {
  const patch = Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined));
  const changing = selected(state, ids).filter((task) =>
    Object.entries(patch).some(([field, value]) => task[field] !== value),
  );
  return runEach(
    state,
    changing.map((task) => task._id),
    (current, id) => updateTask(current, { id, ...patch }, now),
    { sequential: false },
  );
}

/** Hromadné smazání úkolů s podstromy. V koši je to jedna položka (`describeDeleted`). */
export function deleteTasks(state, { ids }) {
  selected(state, ids);
  return runEach(state, selectionRoots(state, ids), (current, id) => deleteTask(current, { id }), {
    sequential: false,
  });
}
