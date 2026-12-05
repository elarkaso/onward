import { compareRank } from './rank.js';
import { doneSectionOf } from './commands/guards.js';
import { childrenOf, sectionsOf, siblingsOf } from './tree.js';

/**
 * Pomocné funkce, které z „uživatelské“ akce (Alt+↑, Ctrl+], „Přesunout do…“)
 * spočítají vstup příkazu `task.move` `{id, sectionId, parentId, afterId}`.
 * Vrací `null`, když akce nemá kam vést (např. první úkol nejde zanořit).
 */

/**
 * Sourozenci, mezi kterými se úkol viditelně pohybuje. U úkolů nejvyšší úrovně
 * jsou otevřené a hotové ve dvou skupinách, proto se berou jen úkoly se stejným stavem.
 */
function visibleSiblings(state, task) {
  const siblings = siblingsOf(state, task.sectionId, task.parentId);
  return task.parentId === null ? siblings.filter((t) => t.done === task.done) : siblings;
}

/** Id posledního prvku seznamu, nebo `undefined` (= konec) pro prázdný seznam. */
const lastId = (list) => list.at(-1)?._id;

/** Ctrl+] — zanořit jako poslední dítě předchozího sourozence. */
export function indentTarget(state, taskId) {
  const task = state.tasks.get(taskId);
  if (!task) return null;
  const siblings = visibleSiblings(state, task);
  const index = siblings.findIndex((t) => t._id === taskId);
  if (index <= 0) return null;
  const newParent = siblings[index - 1];
  return { id: taskId, sectionId: task.sectionId, parentId: newParent._id, afterId: undefined };
}

/** Ctrl+[ — vynořit jako sourozenec hned za bývalým rodičem. */
export function outdentTarget(state, taskId) {
  const task = state.tasks.get(taskId);
  if (!task?.parentId) return null;
  const parent = state.tasks.get(task.parentId);
  return { id: taskId, sectionId: task.sectionId, parentId: parent.parentId, afterId: parent._id };
}

/**
 * Alt+↑ / Alt+↓ — posun o jedno místo mezi sourozenci. Úkol nejvyšší úrovně
 * na hranici oddílu přeskočí do sousedního oddílu (na konec / začátek).
 * @param {'up' | 'down'} direction
 */
export function stepTarget(state, taskId, direction) {
  const task = state.tasks.get(taskId);
  if (!task) return null;
  const siblings = visibleSiblings(state, task);
  const index = siblings.findIndex((t) => t._id === taskId);
  const base = { id: taskId, sectionId: task.sectionId, parentId: task.parentId };

  if (direction === 'up' && index > 0) {
    return { ...base, afterId: index >= 2 ? siblings[index - 2]._id : null };
  }
  if (direction === 'down' && index < siblings.length - 1) {
    return { ...base, afterId: siblings[index + 1]._id };
  }
  if (task.parentId !== null) return null;

  const sections = sectionsOf(state, task.projectId);
  const sectionIndex = sections.findIndex((s) => s._id === task.sectionId);
  const neighbour = sections[sectionIndex + (direction === 'up' ? -1 : 1)];
  if (!neighbour) return null;
  if (direction === 'up') {
    const open = siblingsOf(state, neighbour._id, null).filter((t) => !t.done);
    return { id: taskId, sectionId: neighbour._id, parentId: null, afterId: lastId(open) };
  }
  return { id: taskId, sectionId: neighbour._id, parentId: null, afterId: null };
}

/**
 * N14, N16: karty sloupce nástěnky = otevřené úkoly nejvyšší úrovně oddílu; v oddílu
 * pro dokončené všechny (jsou tam právě hotové úkoly). Pořadí podle `rank`.
 */
export function boardCards(state, sectionId) {
  const top = siblingsOf(state, sectionId, null);
  const section = state.sections.get(sectionId);
  return section && sectionId === doneSectionOf(state, section.projectId)
    ? top
    : top.filter((t) => !t.done);
}

/**
 * N14: Alt+← / Alt+→ na nástěnce — karta do sousedního sloupce (aktivního oddílu) na stejnou
 * výšku, nebo na konec kratšího sloupce. Pod-úkol nebo krajní sloupec = `null`.
 * @param {'left' | 'right'} direction
 */
export function columnStepTarget(state, taskId, direction) {
  const task = state.tasks.get(taskId);
  if (!task || task.parentId !== null) return null;
  const sections = sectionsOf(state, task.projectId);
  const index = sections.findIndex((s) => s._id === task.sectionId);
  const neighbour = index === -1 ? null : sections[index + (direction === 'left' ? -1 : 1)];
  if (!neighbour) return null;
  const position = Math.max(
    boardCards(state, task.sectionId).findIndex((t) => t._id === taskId),
    0,
  );
  const cards = boardCards(state, neighbour._id);
  const at = Math.min(position, cards.length);
  return {
    id: taskId,
    sectionId: neighbour._id,
    parentId: null,
    afterId: at === 0 ? null : cards[at - 1]._id,
  };
}

/** „Přesunout do…“ (D3): konec cílového oddílu, úkol nejvyšší úrovně. */
export function moveToSectionTarget(taskId, sectionId) {
  return { id: taskId, sectionId, parentId: null, afterId: undefined };
}

/**
 * N13: tažení s vodorovným posunem („projekce hloubky“ jako u stromů v dnd-kit).
 *
 * Seznam řádků je plochý (`rows` v pořadí vykreslení, bez taženého úkolu a jeho podstromu),
 * úkol se vkládá do mezery `index` (mezi `rows[index - 1]` a `rows[index]`). Vodorovný posun
 * určuje požadovanou hloubku; platná je jen taková, která dá strom:
 * - nejvýš o 1 hlouběji než řádek nad mezerou (stane se jeho prvním dítětem),
 * - nejméně tak hluboko jako řádek pod mezerou (jinak by ho „odtrhl“ od rodiče).
 *
 * @param {import('./state.js').ProjectState} state
 * @param {{ taskId: string, sectionId: string, rows: { id: string, depth: number }[],
 *   index: number, depth: number }} drop
 * @returns {{ depth: number, target: { id: string, sectionId: string,
 *   parentId: string | null, afterId: string | null } | null }}
 *   `depth` = skutečná hloubka po omezení (pro indikátor), `target` = vstup `task.move`,
 *   `null`, když se nic nezmění
 */
export function projectDrop(state, { taskId, sectionId, rows, index, depth }) {
  const prev = rows[index - 1] ?? null;
  const next = rows[index] ?? null;
  const max = prev ? prev.depth + 1 : 0;
  const min = next ? Math.min(next.depth, max) : 0;
  const projected = Math.max(min, Math.min(Math.round(depth), max));

  let parentId = null;
  let afterId = null;
  if (prev && projected === prev.depth + 1) {
    parentId = prev.id;
  } else if (prev) {
    // Předek řádku nad mezerou v cílové hloubce: úkol půjde hned za něj (za celý jeho podstrom).
    let anchor = state.tasks.get(prev.id);
    for (let level = prev.depth; level > projected && anchor; level -= 1) {
      anchor = state.tasks.get(anchor.parentId);
    }
    if (!anchor) return { depth: projected, target: null };
    parentId = anchor.parentId;
    afterId = anchor._id;
  }

  const task = state.tasks.get(taskId);
  if (!task) return { depth: projected, target: null };
  const siblings = siblingsOf(state, task.sectionId, task.parentId);
  const before = siblings[siblings.findIndex((t) => t._id === taskId) - 1]?._id ?? null;
  const unchanged =
    task.sectionId === sectionId && task.parentId === parentId && before === afterId;
  return {
    depth: projected,
    target: unchanged ? null : { id: taskId, sectionId, parentId, afterId },
  };
}

/** Pozice pro nový řádek: konec dětí rodiče (nebo oddílu). */
export function appendPosition(state, sectionId, parentId) {
  const siblings = parentId ? childrenOf(state, parentId) : siblingsOf(state, sectionId, null);
  return lastId(siblings);
}

/**
 * Posun oddílu nebo projektu o jedno místo (Alt+↑/↓ na hlavičce, „Posunout nahoru / dolů“).
 * @param {Array<{_id: string, rank: string}>} items všechny položky úrovně
 * @param {'up' | 'down'} direction
 * @returns {{ id: string, afterId: string | null } | null}
 */
export function stepListTarget(items, id, direction) {
  const sorted = [...items].sort(compareRank);
  const index = sorted.findIndex((item) => item._id === id);
  if (index === -1) return null;
  if (direction === 'up') {
    if (index === 0) return null;
    return { id, afterId: index >= 2 ? sorted[index - 2]._id : null };
  }
  if (index === sorted.length - 1) return null;
  return { id, afterId: sorted[index + 1]._id };
}
