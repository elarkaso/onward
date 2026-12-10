import { useCallback } from 'react';
import { ROW } from './rowDom.js';
import { refocusLater } from './useProjectShortcuts.js';
import { useViewStore } from './viewStore.js';
import { useRowDnd } from './useProjectDnd.js';
import { useProjectContext } from './ProjectContext.js';
import { TaskRow } from './TaskRow.jsx';
import { useSelectionStore } from './selection.js';

/** Řádek v seznamu S2: `TaskRow` napojený na kontext projektu, tažení a stav rozbalení. */
export function ProjectRow({ row }) {
  const ctx = useProjectContext();
  const { task, depth, hasChildren, progress } = row;
  const expanded = useViewStore((s) => s.expanded.has(task._id));
  const setExpanded = useViewStore((s) => s.setExpanded);
  // N25: úprava názvu v řádku (F2, menu řádku); jen v aktivním projektu.
  const editing = useViewStore((s) => s.renaming === task._id) && !ctx.readOnly;
  // F4: úkol ve výběru (každý řádek odebírá jen svůj stav).
  const picked = useSelectionStore((s) => s.ids.has(task._id));
  const { actions } = ctx;
  // Uloží nový název přes `task.update` (i offline, přes frontu) a po Enter / Esc vrátí fokus.
  const onRenameDone = useCallback(
    (/** @type {any} */ renamed, /** @type {string | null} */ title, { refocus }) => {
      useViewStore.getState().setRenaming(null);
      if (title) actions.update(renamed._id, { title });
      if (refocus) {
        refocusLater(() => document.querySelector(`${ROW}[data-row-id="${renamed._id}"]`));
      }
    },
    [actions],
  );
  // N9: při řazení podle termínu / priority nemá ruční pořadí smysl, tažení úkolů je vypnuté.
  const dnd = useRowDnd(
    task,
    depth,
    ctx.readOnly || ctx.sort !== 'manual',
    task.sectionId === ctx.doneSectionId,
  );

  return (
    <TaskRow
      task={task}
      depth={depth}
      hasChildren={hasChildren}
      progress={progress}
      expanded={expanded}
      selected={picked}
      current={ctx.selectedId === task._id}
      tabbable={ctx.tabbableId === task._id}
      readOnly={ctx.readOnly}
      mobile={ctx.mobile}
      today={ctx.today}
      lingering={ctx.lingering.has(task._id)}
      dnd={dnd}
      onToggleDone={ctx.actions.complete}
      onToggleExpanded={(t) => setExpanded(t._id)}
      onOpen={ctx.clickRow}
      onMove={ctx.openMove}
      onMenu={ctx.openMenu}
      onFocusRow={ctx.setRoving}
      editing={editing}
      onRenameDone={onRenameDone}
    />
  );
}
