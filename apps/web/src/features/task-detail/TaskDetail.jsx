import { useState } from 'react';
import { count } from '../../format.js';
import { dueLabel, formatDate, longDate } from '../../i18n/dates.js';
import { useLocale, useT } from '../../i18n/index.js';
import { Button, IconButton } from '../../ui/Button.jsx';
import { Checkbox } from '../../ui/Checkbox.jsx';
import { Alert } from '../../ui/Dialog.jsx';
import { Icon } from '../../ui/Icon.jsx';
import { ActionMenu } from '../../ui/Menu.jsx';
import { cx } from '../../ui/cx.js';
import { LabelEditor } from './LabelEditor.jsx';
import { RepeatEditor } from './RepeatEditor.jsx';
import { TaskSubtree } from './TaskSubtree.jsx';
import styles from './TaskDetail.module.css';
import { useTaskDetail } from './useTaskDetail.js';

const PRIORITIES = [
  { value: 'none' },
  { value: 'low', bangs: '!' },
  { value: 'medium', bangs: '!!' },
  { value: 'high', bangs: '!!!' },
];

/** Drobečky detailu: Projekt › Oddíl › … › rodič (zkrácené, celá cesta po klepnutí na „…“). */
function Breadcrumb({ project, section, ancestors, onOpenTask }) {
  const [full, setFull] = useState(false);
  const t = useT();
  const shortened = ancestors.length > 1 && !full;
  const shown = shortened ? ancestors.slice(-1) : ancestors;
  const path = [project.name, section.name, ...ancestors.map((a) => a.title)].join(' › ');
  return (
    <nav aria-label={t('taskDetail.path')} className={styles.crumb} title={path}>
      <span className={styles.crumbItem}>{project.name}</span>
      <Icon name="chev-r" size="xs" />
      <span className={styles.crumbItem}>{section.name}</span>
      {shortened ? (
        <>
          <Icon name="chev-r" size="xs" />
          <button
            type="button"
            className={styles.crumbMore}
            aria-label={t('taskDetail.showPath', { path })}
            onClick={() => setFull(true)}
          >
            …
          </button>
        </>
      ) : null}
      {shown.map((ancestor) => (
        <span key={ancestor._id} className={styles.crumbGroup}>
          <Icon name="chev-r" size="xs" />
          <button type="button" className={styles.crumbLink} onClick={() => onOpenTask(ancestor)}>
            {ancestor.title}
          </button>
        </span>
      ))}
    </nav>
  );
}

/**
 * S3: detail úkolu. Panel vpravo (desktop), překryv (tablet) nebo celá obrazovka (mobil).
 * Pole se ukládají hned po změně (název: Enter / opuštění pole, poznámka: opuštění pole).
 */
export function TaskDetail({
  state,
  taskId,
  readOnly,
  mobile,
  today,
  actions,
  onClose,
  onOpenTask,
  onMove,
  onMenu,
  onDelete,
}) {
  const task = state.tasks.get(taskId);
  if (!task) return null;
  return (
    <DetailBody
      key={taskId}
      state={state}
      task={task}
      readOnly={readOnly}
      mobile={mobile}
      today={today}
      actions={actions}
      onClose={onClose}
      onOpenTask={onOpenTask}
      onMove={onMove}
      onMenu={onMenu}
      onDelete={onDelete}
    />
  );
}

function DetailBody({
  state,
  task,
  readOnly,
  mobile,
  today,
  actions,
  onClose,
  onOpenTask,
  onMove,
  onMenu,
  onDelete,
}) {
  const t = useT();
  const locale = useLocale();
  const {
    project,
    section,
    ancestors,
    titleError,
    titleField,
    noteField,
    menuItems,
    toggleDone,
    setPriority,
    setDue,
    setRepeat,
    setLabels,
    move,
    remove,
    subtaskCount,
  } = useTaskDetail({ state, task, today, actions, readOnly, onMove, onDelete });
  const due = task.due ? dueLabel(task.due, today, locale) : null;

  return (
    <aside className={styles.panel} aria-label={t('taskDetail.label')} data-detail-panel>
      <div className={styles.head}>
        {mobile ? (
          <button type="button" className={styles.back} onClick={onClose}>
            <Icon name="chev-l" size="lg" />
            {section?.name ?? t('taskDetail.back')}
          </button>
        ) : (
          <Breadcrumb
            project={project}
            section={section}
            ancestors={ancestors}
            onOpenTask={onOpenTask}
          />
        )}
        {!mobile && !readOnly ? (
          <IconButton label={t('project.menu.move')} shortcut="M" icon="move" onPress={move} />
        ) : null}
        {!readOnly ? <ActionMenu label={t('project.moreActions')} items={menuItems} /> : null}
        {!mobile ? (
          <IconButton label={t('taskDetail.close')} shortcut="Esc" icon="x" onPress={onClose} />
        ) : null}
      </div>

      <div className={styles.body}>
        {mobile ? (
          <Breadcrumb
            project={project}
            section={section}
            ancestors={ancestors}
            onOpenTask={onOpenTask}
          />
        ) : null}
        <div className={styles.titleRow}>
          <Checkbox
            checked={task.done}
            title={task.title}
            disabled={readOnly}
            onChange={toggleDone}
          />
          <div className={styles.titleField}>
            <input
              className={cx(styles.titleInput, task.done && styles.titleDone)}
              aria-label={t('taskDetail.title')}
              aria-invalid={titleError ? true : undefined}
              maxLength={500}
              readOnly={readOnly}
              {...titleField}
            />
            {titleError ? <Alert>{titleError}</Alert> : null}
          </div>
        </div>

        <div className={styles.fields}>
          <span id="detail-priority">{t('taskDetail.priority')}</span>
          <div className={styles.seg} role="group" aria-labelledby="detail-priority">
            {PRIORITIES.map((p) => (
              <button
                key={p.value}
                type="button"
                aria-pressed={task.priority === p.value}
                disabled={readOnly}
                onClick={() => setPriority(p.value)}
              >
                {p.bangs ? <span className={styles.bang}>{p.bangs}</span> : null}
                {t(`priority.${p.value}`)}
              </button>
            ))}
          </div>
          <label htmlFor="detail-due">{t('taskDetail.due')}</label>
          <div className={styles.dueRow}>
            <span className={styles.dateInput}>
              <Icon name="cal" />
              <input
                id="detail-due"
                type="date"
                value={task.due ?? ''}
                disabled={readOnly}
                onChange={(event) => setDue(event.target.value || null)}
              />
            </span>
            {due ? (
              <>
                <span className={styles.dueText}>
                  {['overdue', 'today', 'tomorrow'].includes(due.kind)
                    ? `${due.kind === 'overdue' ? t('taskDetail.overdue') : due.text} · `
                    : ''}
                  {longDate(task.due, locale)}
                </span>
                {!readOnly ? (
                  <IconButton
                    label={t('taskDetail.removeDue')}
                    icon="x"
                    size="sm"
                    onPress={() => setDue(null)}
                  />
                ) : null}
              </>
            ) : null}
          </div>
          <RepeatEditor task={task} readOnly={readOnly} onChange={setRepeat} />
          <LabelEditor task={task} readOnly={readOnly} onChange={setLabels} />
        </div>

        <div>
          <div className={styles.blockHead}>
            <h3>
              <label htmlFor="detail-note">{t('taskDetail.note')}</label>
            </h3>
          </div>
          <textarea
            id="detail-note"
            className={styles.textarea}
            rows={4}
            maxLength={20000}
            readOnly={readOnly}
            placeholder={readOnly ? '' : t('taskDetail.notePlaceholder')}
            {...noteField}
          />
        </div>

        <TaskSubtree
          state={state}
          task={task}
          readOnly={readOnly}
          mobile={mobile}
          today={today}
          actions={actions}
          onOpenTask={onOpenTask}
          onMenu={onMenu}
        />
      </div>

      <div className={styles.footer}>
        <span>{t('taskDetail.created', { date: formatDate(task.createdAt, locale) })}</span>
        {subtaskCount > 0 ? (
          <span className="sr-only">{count('subtasks', subtaskCount)}</span>
        ) : null}
        {!readOnly ? (
          <Button variant="ghost" icon="trash" className={styles.delete} onPress={remove}>
            {t('project.menu.delete')}
          </Button>
        ) : null}
      </div>

      {mobile && !readOnly ? (
        <div className={styles.bottomBar}>
          <button type="button" onClick={move}>
            <Icon name="move" size="lg" />
            {t('project.menu.move')}
          </button>
          <button type="button" className={styles.danger} onClick={remove}>
            <Icon name="trash" size="lg" />
            {t('project.menu.delete')}
          </button>
        </div>
      ) : null}
    </aside>
  );
}
