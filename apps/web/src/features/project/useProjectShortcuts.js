import { childrenOf, stepListTarget, sectionsOf } from '@onward/domain';
import { useShortcuts } from '../shortcuts/useShortcuts.js';
import { useSelectionStore } from './selection.js';
import {
  ROW,
  adjacentRow,
  focusRowById,
  focusedRow,
  neighbourColumnRow,
  rowTaskId,
} from './rowDom.js';

/** Po změně pořadí se DOM přeuspořádá a fokus se může ztratit: vrátí se na prvek se stejným id. */
export function refocusLater(find) {
  requestAnimationFrame(() => requestAnimationFrame(() => find()?.focus()));
}

/**
 * Karta přesunutá do jiného sloupce je nový prvek DOM: fokus až ve chvíli, kdy se v cílovém
 * oddílu vykreslí (nejvýš ~0,5 s, jinak se fokus nechá být).
 */
function focusWhenRendered(taskId, sectionId, frames = 30) {
  /** @type {HTMLElement | null} */
  const row = document.querySelector(
    `[data-section-id="${sectionId}"] ${ROW}[data-row-id="${taskId}"]`,
  );
  if (row) row.focus();
  else if (frames > 0)
    requestAnimationFrame(() => focusWhenRendered(taskId, sectionId, frames - 1));
}

/**
 * Klávesové zkratky seznamu (vize 4.3). Všechny jednají na ŘÁDKU S FOKUSEM, ne na řádku otevřeném
 * v detailu. Handler vrací `false`, když se nic neprovedlo, aby prohlížeč zachoval výchozí chování.
 *
 * N14: na nástěnce (`board`) ←/→ přechází mezi sloupci, Alt+←/→ přesune kartu do sousedního
 * sloupce a Alt+↑/↓ posouvá jen uvnitř sloupce.
 * N25: F2 upraví název v řádku. N26: 1 / 2 / 3 = priorita vysoká / střední / nízká, 0 = žádná,
 * D = nabídka rychlého termínu. Jednoklávesové zkratky vypíná přepínač (WCAG 2.1.4, `useShortcuts`);
 * v archivu nic nedělají.
 *
 * F4: výběr více úkolů. Shift+↑/↓ rozšíří výběr o sousední řádek, Shift+mezerník přidá nebo
 * odebere řádek s fokusem, Ctrl+A vybere všechny viditelné řádky, Esc výběr zruší. Je-li
 * vybraných víc úkolů a řádek s fokusem je mezi nimi, X / mezerník, Delete, 0–3, D a M jednají
 * na celém výběru (jeden hromadný příkaz).
 *
 * @param {{ projectId: string, readOnly: boolean, board: boolean, detailOpen: boolean, actions: any,
 *   getState: () => any, run: (type: string, input: any, options?: any) => any,
 *   closeDetail: () => void, openTask: (task: any) => void, openMove: (task: any) => void,
 *   newTask: (sectionId: string | null) => void, setExpanded: (id: string, force?: boolean) => void,
 *   isExpanded: (id: string) => boolean, requestDelete: (task: any) => void,
 *   focusFirstRow: () => HTMLElement | null, startRename: (id: string) => void,
 *   openDue: (task: any, row: HTMLElement) => void, getOrder: () => string[],
 *   bulk: ReturnType<typeof import('./useBulkActions.js').useBulkActions>,
 *   openMoveSelection: (ids: string[]) => void,
 *   openDueSelection: (ids: string[], row: HTMLElement) => void }} deps
 */
export function useProjectShortcuts(deps) {
  const {
    projectId,
    readOnly,
    board,
    detailOpen,
    actions,
    getState,
    run,
    closeDetail,
    openTask,
    openMove,
    newTask,
    setExpanded,
    isExpanded,
    requestDelete,
    focusFirstRow,
    startRename,
    openDue,
    getOrder,
    bulk,
    openMoveSelection,
    openDueSelection,
  } = deps;

  /** F4: vybrané úkoly v pořadí řádků, když jich je víc a řádek s fokusem je mezi nimi. */
  const selectionFor = (row) => {
    const { ids } = useSelectionStore.getState();
    const id = rowTaskId(row);
    if (readOnly || ids.size < 2 || !id || !ids.has(id)) return null;
    return getOrder().filter((taskId) => ids.has(taskId));
  };

  /** F4: řádek s fokusem v seznamu projektu (ne v detailu), jen když jde měnit. */
  const selectableRow = () => {
    const row = focusedRow();
    const id = rowTaskId(row);
    return row && id && !readOnly && getOrder().includes(id) ? { row, id } : null;
  };

  /** F4: Shift+↑/↓ — fokus na sousední řádek a výběr od kotvy po něj. */
  const extend = (direction) => () => {
    const target = selectableRow();
    if (!target) return false;
    const selection = useSelectionStore.getState();
    if (!selection.anchorId || !selection.ids.has(selection.anchorId)) {
      selection.selectRange(getOrder(), target.id);
    }
    const next = adjacentRow(target.row, direction);
    const nextId = rowTaskId(next);
    if (next && nextId) {
      next.focus();
      useSelectionStore.getState().selectRange(getOrder(), nextId);
    }
    return true;
  };

  const task = (row) => {
    const id = rowTaskId(row);
    return id ? getState()?.tasks.get(id) : undefined;
  };

  const move = (direction) => (event) => {
    const row = focusedRow();
    if (!row) {
      if (event.key.length === 1) return focusFirstRow() ? true : false; // j / k bez fokusu
      return false;
    }
    const next = adjacentRow(row, direction);
    if (next) next.focus();
    return true;
  };

  const complete = (event) => {
    const row = focusedRow();
    if (!row || readOnly) return false;
    // Mezerník na checkboxu uvnitř řádku vyřídí tlačítko samo.
    if (event.key === ' ' && event.target !== row) return false;
    const t = task(row);
    if (!t) return false;
    const picked = selectionFor(row);
    if (picked) bulk.complete(picked);
    else actions.complete(t);
    return true;
  };

  const step = (direction) => () => {
    const state = getState();
    if (!state || readOnly) return false;
    const row = focusedRow();
    if (row) {
      const id = rowTaskId(row);
      if (!actions.step(id, direction, { withinSection: board })) return true;
      refocusLater(() => document.querySelector(`${ROW}[data-row-id="${id}"]`));
      return true;
    }
    const header = document.activeElement?.closest?.('[data-section-header]');
    if (header) {
      const id = header.getAttribute('data-section-header');
      const target = stepListTarget(sectionsOf(state, projectId), id, direction);
      if (target) {
        run('section.move', target);
        refocusLater(() => document.querySelector(`[data-section-header="${id}"] button`));
      }
      return true;
    }
    return false;
  };

  /** N14: ←/→ na nástěnce — karta na stejné výšce v nejbližším neprázdném sloupci. */
  const column = (direction) => () => {
    const row = focusedRow();
    if (!row) return false;
    const next = neighbourColumnRow(row, direction);
    next?.focus();
    return true;
  };

  /** N14: Alt+←/→ na nástěnce — karta do sousedního sloupce, fokus zůstane na ní. */
  const shiftColumn = (direction) => () => {
    const row = focusedRow();
    if (!row || readOnly || !board) return false;
    const id = rowTaskId(row);
    const moving = actions.shiftColumn(id, direction);
    if (moving) moving.applied.then(() => focusWhenRendered(id, moving.sectionId));
    return true;
  };

  const reshape = (kind) => () => {
    const row = focusedRow();
    if (!row || readOnly) return false;
    const id = rowTaskId(row);
    const done = kind === 'indent' ? actions.indent(id) : actions.outdent(id);
    if (done) refocusLater(() => document.querySelector(`${ROW}[data-row-id="${id}"]`));
    return true;
  };

  /** Úkol v řádku s fokusem, jen když jde měnit (ne v archivu). */
  const editableTask = () => {
    const row = focusedRow();
    const t = row && !readOnly ? task(row) : undefined;
    return t ? { row, t } : null;
  };

  /** N26: priorita úkolu v řádku s fokusem. */
  const priority = (value) => () => {
    const target = editableTask();
    if (!target) return false;
    const picked = selectionFor(target.row);
    if (picked) bulk.setPriority(picked, value);
    else actions.setPriority(target.t, value);
    return true;
  };

  useShortcuts({
    n: () => {
      if (readOnly) return false;
      const row = focusedRow();
      const t = row ? task(row) : null;
      newTask(t?.sectionId ?? null);
      return true;
    },
    ArrowDown: move('next'),
    ArrowUp: move('prev'),
    j: move('next'),
    k: move('prev'),
    ArrowRight: () => {
      if (board) return column('right')();
      const row = focusedRow();
      const t = row && task(row);
      if (!t) return false;
      const state = getState();
      if (!childrenOf(state, t._id).length) return true;
      if (!isExpanded(t._id)) setExpanded(t._id, true);
      else adjacentRow(row, 'next')?.focus();
      return true;
    },
    ArrowLeft: () => {
      if (board) return column('left')();
      const row = focusedRow();
      const t = row && task(row);
      if (!t) return false;
      if (childrenOf(getState(), t._id).length && isExpanded(t._id)) setExpanded(t._id, false);
      else if (t.parentId) focusRowById(t.parentId, row.closest('[data-tree-root]') ?? document);
      return true;
    },
    Space: complete,
    x: complete,
    Enter: (event) => {
      const row = focusedRow();
      if (!row || event.target !== row) return false;
      const t = task(row);
      if (!t) return false;
      openTask(t);
      return true;
    },
    Escape: () => {
      const selection = useSelectionStore.getState();
      if (selection.ids.size || selection.selecting) {
        selection.clear();
        return true;
      }
      if (!detailOpen) return false;
      closeDetail();
      return true;
    },
    'Shift+ArrowDown': extend('next'),
    'Shift+ArrowUp': extend('prev'),
    'Shift+Space': () => {
      const target = selectableRow();
      if (!target) return false;
      useSelectionStore.getState().toggle(target.id);
      return true;
    },
    '$mod+a': () => {
      if (!selectableRow()) return false;
      useSelectionStore.getState().selectAll(getOrder());
      return true;
    },
    'Alt+ArrowUp': step('up'),
    'Alt+ArrowDown': step('down'),
    'Alt+ArrowLeft': shiftColumn('left'),
    'Alt+ArrowRight': shiftColumn('right'),
    'Control+BracketRight': reshape('indent'),
    'Control+BracketLeft': reshape('outdent'),
    m: () => {
      const row = focusedRow();
      const t = row && task(row);
      if (!t || readOnly) return false;
      const picked = selectionFor(row);
      if (picked) openMoveSelection(picked);
      else openMove(t);
      return true;
    },
    F2: () => {
      const target = editableTask();
      if (!target) return false;
      startRename(target.t._id);
      return true;
    },
    1: priority('high'),
    2: priority('medium'),
    3: priority('low'),
    0: priority('none'),
    d: () => {
      const target = editableTask();
      if (!target) return false;
      const picked = selectionFor(target.row);
      if (picked) openDueSelection(picked, target.row);
      else openDue(target.t, target.row);
      return true;
    },
    Delete: () => {
      const row = focusedRow();
      const t = row && task(row);
      if (!t || readOnly) return false;
      const picked = selectionFor(row);
      if (picked) bulk.remove(picked);
      else requestDelete(t);
      return true;
    },
  });
}
