import { useViewStore } from './viewStore.js';
import { useRowDnd } from './useProjectDnd.js';
import { useProjectContext } from './ProjectContext.js';
import { TaskRow } from './TaskRow.jsx';

/** Řádek v seznamu S2: `TaskRow` napojený na kontext projektu, tažení a stav rozbalení. */
export function ProjectRow({ row }) {
  const ctx = useProjectContext();
  const { task, depth, hasChildren, progress } = row;
  const expanded = useViewStore((s) => s.expanded.has(task._id));
  const setExpanded = useViewStore((s) => s.setExpanded);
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
      selected={ctx.selectedId === task._id}
      tabbable={ctx.tabbableId === task._id}
      readOnly={ctx.readOnly}
      mobile={ctx.mobile}
      today={ctx.today}
      lingering={ctx.lingering.has(task._id)}
      dnd={dnd}
      onToggleDone={ctx.actions.complete}
      onToggleExpanded={(t) => setExpanded(t._id)}
      onOpen={ctx.openTask}
      onMove={ctx.openMove}
      onMenu={ctx.openMenu}
      onFocusRow={ctx.setRoving}
    />
  );
}
