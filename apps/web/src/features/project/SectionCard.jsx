import { useId } from 'react';
import { useT } from '../../i18n/index.js';
import { Badge } from '../../ui/Badge.jsx';
import { IconButton } from '../../ui/Button.jsx';
import { EmptyState } from '../../ui/EmptyState.jsx';
import { Icon } from '../../ui/Icon.jsx';
import { ActionMenu } from '../../ui/Menu.jsx';
import { cx } from '../../ui/cx.js';
import { AddRow } from './AddRow.jsx';
import { ProjectRow } from './ProjectRow.jsx';
import styles from './SectionCard.module.css';
import { useSectionCard } from './useSectionCard.js';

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
  const t = useT();
  const headingId = useId();
  const {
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
    treeEmpty,
    allDone,
    doneOpen,
    toggleDone,
    toggleCollapsed,
    addParent,
    draft,
  } = useSectionCard(section, rows, openCount, index, total);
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
          data-section-title=""
          aria-expanded={false}
          onClick={toggleCollapsed}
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
        {!readOnly && !mobile ? (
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
          onPress={toggleCollapsed}
        />
        <h2 id={headingId} className={styles.name} tabIndex={-1} data-section-title="">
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
                onPress={draft.onOpen}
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
              aria-multiselectable={!readOnly}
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
              {...draft}
              quickParse
              className={styles.addRow}
            />
          ) : null}

          {rows.hiddenDoneCount > 0 ? (
            <p className={styles.hiddenDone}>
              {t('projectView.hiddenDone', { count: rows.hiddenDoneCount })}
            </p>
          ) : null}
          {rows.doneCount > 0 && !hideDone ? (
            <>
              <button
                type="button"
                className={styles.doneToggle}
                aria-expanded={doneOpen}
                onClick={toggleDone}
              >
                <Icon name={doneOpen ? 'chev-d' : 'chev-r'} />
                {t('project.section.doneToggle', { count: rows.doneCount })}
              </button>
              {doneOpen ? (
                <div
                  role="tree"
                  aria-label={t('project.section.doneTasks', { name: section.name })}
                  aria-multiselectable={!readOnly}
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
