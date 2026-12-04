import { childrenOf, stepListTarget, sectionsOf } from '@onward/domain';
import { useShortcuts } from '../shortcuts/useShortcuts.js';
import { ROW, adjacentRow, focusRowById, focusedRow, rowTaskId } from './rowDom.js';

/** Po změně pořadí se DOM přeuspořádá a fokus se může ztratit: vrátí se na prvek se stejným id. */
export function refocusLater(find) {
  requestAnimationFrame(() => requestAnimationFrame(() => find()?.focus()));
}

/**
 * Klávesové zkratky seznamu (vize 4.3). Všechny jednají na ŘÁDKU S FOKUSEM, ne na řádku otevřeném
 * v detailu. Handler vrací `false`, když se nic neprovedlo, aby prohlížeč zachoval výchozí chování.
 *
 * @param {{ projectId: string, readOnly: boolean, detailOpen: boolean, actions: any,
 *   getState: () => any, run: (type: string, input: any, options?: any) => any,
 *   closeDetail: () => void, openTask: (task: any) => void, openMove: (task: any) => void,
 *   newTask: (sectionId: string | null) => void, setExpanded: (id: string, force?: boolean) => void,
 *   isExpanded: (id: string) => boolean, requestDelete: (task: any) => void,
 *   focusFirstRow: () => HTMLElement | null }} deps
 */
export function useProjectShortcuts(deps) {
  const {
    projectId,
    readOnly,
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
  } = deps;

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
    actions.complete(t);
    return true;
  };

  const step = (direction) => () => {
    const state = getState();
    if (!state || readOnly) return false;
    const row = focusedRow();
    if (row) {
      const id = rowTaskId(row);
      if (!actions.step(id, direction)) return true;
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

  const reshape = (kind) => () => {
    const row = focusedRow();
    if (!row || readOnly) return false;
    const id = rowTaskId(row);
    const done = kind === 'indent' ? actions.indent(id) : actions.outdent(id);
    if (done) refocusLater(() => document.querySelector(`${ROW}[data-row-id="${id}"]`));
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
      if (!detailOpen) return false;
      closeDetail();
      return true;
    },
    'Alt+ArrowUp': step('up'),
    'Alt+ArrowDown': step('down'),
    'Control+BracketRight': reshape('indent'),
    'Control+BracketLeft': reshape('outdent'),
    m: () => {
      const row = focusedRow();
      const t = row && task(row);
      if (!t || readOnly) return false;
      openMove(t);
      return true;
    },
    Delete: () => {
      const row = focusedRow();
      const t = row && task(row);
      if (!t || readOnly) return false;
      requestDelete(t);
      return true;
    },
  });
}
