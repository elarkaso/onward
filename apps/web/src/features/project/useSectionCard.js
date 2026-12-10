import { childrenOf, depthOf, topLevelOf } from '@onward/domain';
import { useCommand } from '../../api/useCommand.js';
import { count } from '../../format.js';
import { useT } from '../../i18n/index.js';
import { useProjectContext } from './ProjectContext.js';
import { useSectionDnd } from './useProjectDnd.js';
import { useViewStore } from './viewStore.js';

function previousSibling(state, sectionId, parentId) {
  if (!state) return undefined;
  return parentId
    ? childrenOf(state, parentId).at(-1)
    : topLevelOf(state, sectionId).findLast((task) => !task.done);
}

export function useSectionCard(section, rows, openCount, index, total) {
  const ctx = useProjectContext();
  const { readOnly, mobile, hideDone } = ctx;
  const run = useCommand();
  const t = useT();
  const sectionId = section._id;
  const dnd = useSectionDnd(sectionId, readOnly);
  const adding = useViewStore((s) => (s.adding?.sectionId === sectionId ? s.adding : null));
  const doneOpen = useViewStore((s) => s.doneOpen.has(sectionId));
  const { startAdding, stopAdding, setDoneOpen, setExpanded, setAddParent } =
    useViewStore.getState();
  const collapsed = section.collapsed;
  const board = ctx.layout === 'board';
  const isDoneSection = sectionId === ctx.doneSectionId;
  const shownCount = isDoneSection ? rows.open.length : openCount;
  const countLabel = count(isDoneSection ? 'tasks' : 'openTasks', shownCount);

  const parentId = adding?.parentId;
  const state = adding ? ctx.actions.state() : null;
  const addParent = parentId ? state?.tasks.get(parentId) : null;
  const addDepth = parentId && state ? depthOf(state, parentId) + 1 : 0;
  // Při řazení podle termínu / priority předchozí sourozenec nemusí být nad novým řádkem.
  const canIndent = adding && ctx.sort === 'manual' && previousSibling(state, sectionId, parentId);
  const toggleCollapsed = () => ctx.sectionActions.toggleCollapsed(section);

  function beginAdding() {
    if (collapsed) toggleCollapsed();
    startAdding(sectionId);
  }

  function submit({ title, due, priority, repeat, labels }) {
    if (parentId) setExpanded(parentId, true);
    run('task.create', {
      id: crypto.randomUUID(),
      sectionId,
      parentId: parentId ?? null,
      title,
      due,
      priority,
      repeat,
      labels,
    });
  }

  function indentNew() {
    const previous = previousSibling(ctx.actions.state(), sectionId, parentId);
    if (!previous) return;
    setExpanded(previous._id, true);
    setAddParent(previous._id);
  }

  function outdentNew() {
    const current = ctx.actions.state();
    if (!current || !parentId) return;
    setAddParent(current.tasks.get(parentId)?.parentId ?? null);
  }

  const menuItems = readOnly
    ? []
    : [
        {
          id: 'rename',
          label: t('project.menu.rename'),
          icon: 'edit',
          onAction: () => ctx.sectionActions.rename(section),
        },
        {
          id: 'up',
          label: t(board ? 'project.menu.moveLeft' : 'project.menu.moveUp'),
          icon: board ? 'left' : 'up',
          disabled: index === 0,
          onAction: () => ctx.sectionActions.move(section, 'up'),
        },
        {
          id: 'down',
          label: t(board ? 'project.menu.moveRight' : 'project.menu.moveDown'),
          icon: board ? 'right' : 'down',
          disabled: index === total - 1,
          onAction: () => ctx.sectionActions.move(section, 'down'),
        },
        {
          id: 'done',
          label: t(isDoneSection ? 'project.menu.unsetDoneSection' : 'project.menu.setDoneSection'),
          icon: 'check-c',
          separatorBefore: true,
          description: isDoneSection ? undefined : t('project.menu.doneSectionHint'),
          onAction: () => ctx.sectionActions.setDone(isDoneSection ? null : section),
        },
        {
          id: 'archive',
          label: t('project.menu.archiveSection'),
          icon: 'archive',
          disabled: total <= 1,
          description: total <= 1 ? t('project.menu.lastSection') : undefined,
          onAction: () => ctx.sectionActions.archive(section),
        },
        {
          id: 'delete',
          label: t('project.menu.deleteSection'),
          icon: 'trash',
          danger: true,
          separatorBefore: true,
          disabled: total <= 1,
          description: total <= 1 ? t('project.menu.lastSection') : undefined,
          onAction: () => ctx.sectionActions.remove(section),
        },
      ];

  return {
    dnd,
    mobile,
    hideDone,
    readOnly,
    collapsed,
    board,
    isDoneSection,
    shownCount,
    countLabel,
    menuItems,
    treeEmpty:
      rows.open.length === 0 && rows.done.length === 0 && rows.doneCount === 0 && !ctx.projectEmpty,
    allDone: rows.open.length === 0 && rows.doneCount > 0,
    doneOpen,
    toggleDone: () => setDoneOpen(sectionId),
    toggleCollapsed,
    addParent,
    draft: {
      open: Boolean(adding),
      depth: addDepth,
      onOpen: beginAdding,
      onClose: stopAdding,
      onSubmit: submit,
      onIndent: canIndent ? indentNew : undefined,
      onOutdent: parentId ? outdentNew : undefined,
    },
  };
}
