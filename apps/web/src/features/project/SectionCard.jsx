import { childrenOf, depthOf, topLevelOf } from '@onward/domain';
import { useId } from 'react';
import { useCommand } from '../../api/useCommand.js';
import { count } from '../../format.js';
import { useT } from '../../i18n/index.js';
import { Button, IconButton } from '../../ui/Button.jsx';
import { EmptyState } from '../../ui/EmptyState.jsx';
import { Icon } from '../../ui/Icon.jsx';
import { ActionMenu } from '../../ui/Menu.jsx';
import { cx } from '../../ui/cx.js';
import { AddRow } from './AddRow.jsx';
import { ProjectRow } from './ProjectRow.jsx';
import { useProjectContext } from './ProjectContext.js';
import { useSectionDnd } from './dnd.jsx';
import styles from './SectionCard.module.css';
import { useViewStore } from './viewStore.js';
import { Badge } from '../../ui/Badge.jsx';

/**
 * Karta oddílu: hlavička (sbalení, název `<h2>`, počet otevřených, +, ⋯), strom úkolů,
 * řádek přidání a skupina „Dokončené (n)“.
 *
 * N14: na nástěnce je to sloupec (stejný obsah, jen úkoly nejvyšší úrovně jako karty);
 * sbalený sloupec je úzký svislý pruh s názvem a počtem. Každý sloupec je samostatný
 * kořen pro šipky ↑/↓ (`data-tree-root`), ←/→ přechází mezi sloupci.
 * N16: oddíl pro dokončené má štítek, hotové úkoly jsou jeho obsahem a nemá řádek přidání.
 *
 * @param {{ section: any, rows: { open: any[], done: any[], doneCount: number,
 *   hiddenDoneCount: number }, openCount: number,
 *   index: number, total: number }} props
 */
export function SectionCard({ section, rows, openCount, index, total }) {
  const ctx = useProjectContext();
  const run = useCommand();
  const t = useT();
  const headingId = useId();
  const dnd = useSectionDnd(section._id, ctx.readOnly);
  const adding = useViewStore((s) => (s.adding?.sectionId === section._id ? s.adding : null));
  const doneOpen = useViewStore((s) => s.doneOpen.has(section._id));
  const { startAdding, stopAdding, setDoneOpen, setExpanded, setAddParent } =
    useViewStore.getState();
  const collapsed = section.collapsed;
  const readOnly = ctx.readOnly;
  const board = ctx.layout === 'board';
  const isDoneSection = section._id === ctx.doneSectionId;
  // V oddílu pro dokončené ukazuje hlavička počet karet (hotových úkolů), ne otevřených.
  const shownCount = isDoneSection ? rows.open.length : openCount;
  const countLabel = count(isDoneSection ? 'tasks' : 'openTasks', shownCount);

  const state = ctx.actions.state();
  const addParent = adding?.parentId ? state?.tasks.get(adding.parentId) : null;
  const addDepth = adding?.parentId && state ? depthOf(state, adding.parentId) + 1 : 0;

  function beginAdding() {
    if (collapsed) ctx.sectionActions.toggleCollapsed(section);
    startAdding(section._id);
  }

  function submit({ title, due, priority }) {
    const parentId = adding?.parentId ?? null;
    if (parentId) setExpanded(parentId, true);
    run('task.create', {
      id: crypto.randomUUID(),
      sectionId: section._id,
      parentId,
      title,
      due,
      priority,
    });
  }

  // Tab: nový řádek se stane posledním dítětem předchozího sourozence na své úrovni.
  function indentNew() {
    const current = ctx.actions.state();
    if (!current) return;
    const parentId = adding?.parentId ?? null;
    const siblings = parentId
      ? childrenOf(current, parentId)
      : topLevelOf(current, section._id).filter((t) => !t.done);
    const previous = siblings.at(-1);
    if (!previous) return;
    setExpanded(previous._id, true);
    setAddParent(previous._id);
  }

  function outdentNew() {
    const current = ctx.actions.state();
    const parentId = adding?.parentId;
    if (!current || !parentId) return;
    setAddParent(current.tasks.get(parentId)?.parentId ?? null);
  }

  // N9: při řazení podle termínu / priority „předchozí sourozenec“ není ten nad řádkem.
  const canIndentNew = (() => {
    if (!adding || ctx.sort !== 'manual') return false;
    const current = ctx.actions.state();
    if (!current) return false;
    const siblings = adding.parentId
      ? childrenOf(current, adding.parentId)
      : topLevelOf(current, section._id).filter((t) => !t.done);
    return siblings.length > 0;
  })();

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

  const treeEmpty =
    rows.open.length === 0 && rows.done.length === 0 && rows.doneCount === 0 && !ctx.projectEmpty;
  const allDone = rows.open.length === 0 && rows.doneCount > 0;
  const sectionClass = cx(
    styles.section,
    board && styles.column,
    collapsed && styles.collapsed,
    dnd.isDragging && styles.dragging,
    dnd.isTaskOver && styles.dropTarget,
  );

  // N14: sbalený sloupec nástěnky = úzký pruh; celý je tlačítkem pro rozbalení a dál cílem tažení.
  if (board && collapsed) {
    return (
      <section
        {...dnd.nodeProps}
        data-section-id={section._id}
        className={cx(sectionClass, styles.strip)}
      >
        <button
          type="button"
          className={styles.stripButton}
          aria-expanded={false}
          onClick={() => ctx.sectionActions.toggleCollapsed(section)}
        >
          {/* Jméno skládá viditelný text (název, počet) se skrytými slovy pro čtečky (WCAG 2.5.3). */}
          <Icon name="chev-r" />
          <span className="sr-only">{t('project.section.expandStrip')} </span>
          <span className={styles.stripName}>{section.name}</span>{' '}
          <span className={styles.count}>{shownCount}</span>
          <span className="sr-only">
            {' '}
            {t(isDoneSection ? 'count.tasksWord' : 'count.openTasksWord', { count: shownCount })}
          </span>
        </button>
      </section>
    );
  }

  return (
    <section
      {...dnd.nodeProps}
      data-section-id={section._id}
      {...(board ? { 'data-tree-root': 'board' } : {})}
      className={sectionClass}
    >
      <div className={styles.header} data-section-header={section._id}>
        {!readOnly && !ctx.mobile ? (
          <span className={styles.grip} aria-hidden="true" {...dnd.gripProps}>
            <Icon name="grip" />
          </span>
        ) : null}
        <IconButton
          label={t(collapsed ? 'project.section.expand' : 'project.section.collapse', {
            name: section.name,
          })}
          icon={collapsed ? 'chev-r' : 'chev-d'}
          size="sm"
          aria-expanded={!collapsed}
          onPress={() => ctx.sectionActions.toggleCollapsed(section)}
        />
        <h2 id={headingId} className={styles.name}>
          {section.name}
        </h2>
        <span className={styles.count} aria-label={countLabel}>
          {shownCount}
        </span>
        {isDoneSection ? (
          <Badge tone="done" className={styles.doneBadge}>
            <Icon name="check-c" />
            {t('project.section.doneBadge')}
          </Badge>
        ) : null}
        <span className={styles.spacer} />
        {!readOnly ? (
          <>
            {!isDoneSection ? (
              <IconButton
                label={t('project.section.newTask', { name: section.name })}
                icon="plus"
                size="sm"
                onPress={beginAdding}
              />
            ) : null}
            <ActionMenu
              label={t('project.section.actions', { name: section.name })}
              items={menuItems}
              size="sm"
            />
          </>
        ) : null}
      </div>

      {!collapsed ? (
        <>
          {rows.open.length > 0 ? (
            <div
              role="tree"
              aria-labelledby={headingId}
              aria-multiselectable="false"
              className={styles.tree}
            >
              {rows.open.map((row) => (
                <ProjectRow key={row.task._id} row={row} />
              ))}
            </div>
          ) : null}

          {treeEmpty && isDoneSection ? (
            <EmptyState compact title={t('project.section.doneEmpty')}>
              {t('project.section.doneEmptyHint')}
            </EmptyState>
          ) : treeEmpty ? (
            <EmptyState compact title={t('project.section.empty')}>
              {readOnly ? null : t('project.section.emptyHint')}
            </EmptyState>
          ) : allDone ? (
            <EmptyState compact title={t('project.section.allDone')} />
          ) : null}

          {!readOnly && !isDoneSection ? (
            <AddRow
              label={t('project.addTask')}
              ariaLabel={t('project.section.newTaskName', { name: section.name })}
              context={
                addParent ? t('project.section.subtaskOf', { title: addParent.title }) : undefined
              }
              open={Boolean(adding)}
              depth={addDepth}
              quickParse
              onOpen={beginAdding}
              onClose={stopAdding}
              onSubmit={submit}
              onIndent={canIndentNew ? indentNew : undefined}
              onOutdent={adding?.parentId ? outdentNew : undefined}
              className={styles.addRow}
            />
          ) : null}

          {rows.hiddenDoneCount > 0 ? (
            <p className={styles.hiddenDone}>
              {t('projectView.hiddenDone', { count: rows.hiddenDoneCount })}
            </p>
          ) : null}
          {rows.doneCount > 0 && !ctx.hideDone ? (
            <>
              <button
                type="button"
                className={styles.doneToggle}
                aria-expanded={doneOpen}
                onClick={() => setDoneOpen(section._id)}
              >
                <Icon name={doneOpen ? 'chev-d' : 'chev-r'} />
                {t('project.section.doneToggle', { count: rows.doneCount })}
              </button>
              {doneOpen ? (
                <div
                  role="tree"
                  aria-label={t('project.section.doneTasks', { name: section.name })}
                  className={styles.tree}
                >
                  {rows.done.map((row) => (
                    <ProjectRow key={row.task._id} row={row} />
                  ))}
                </div>
              ) : null}
            </>
          ) : null}
        </>
      ) : null}
    </section>
  );
}

export { Button };
