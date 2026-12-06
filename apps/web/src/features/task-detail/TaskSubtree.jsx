import { useT } from '../../i18n/index.js';
import { AddRow } from '../project/AddRow.jsx';
import { TaskRow } from '../project/TaskRow.jsx';
import styles from './TaskDetail.module.css';
import { useTaskSubtree } from './useTaskDetail.js';

/** Podúkoly používají stejný řádek jako projekt a vlastní zastávku klávesy Tab. */
export function TaskSubtree({ state, task, readOnly, mobile, today, actions, onOpenTask, onMenu }) {
  const t = useT();
  const { rows, expanded, tabbable, progress, onToggleExpanded, onFocusRow, draft } =
    useTaskSubtree(state, task, mobile);
  return (
    <div>
      <div className={styles.blockHead}>
        <h3>{t('taskDetail.subtasks')}</h3>
        {progress.total > 0 ? (
          <span className={styles.count}>
            <span className="sr-only">{t('taskDetail.subtasksDone')} </span>
            {progress.done}/{progress.total}
          </span>
        ) : null}
      </div>
      <div className={styles.subtree}>
        {rows.length > 0 ? (
          <div
            role="tree"
            aria-label={t('taskDetail.subtasksOf', { title: task.title })}
            data-tree-root="detail"
          >
            {rows.map((row) => (
              <TaskRow
                key={row.task._id}
                {...row}
                expanded={expanded.has(row.task._id)}
                tabbable={tabbable === row.task._id}
                readOnly={readOnly}
                mobile={mobile}
                today={today}
                drill={row.hasChildren || !mobile}
                onToggleDone={actions.complete}
                onToggleExpanded={onToggleExpanded}
                onOpen={onOpenTask}
                onMenu={onMenu}
                onFocusRow={onFocusRow}
              />
            ))}
          </div>
        ) : null}
        {!readOnly ? (
          <AddRow
            label={t('taskDetail.addSubtask')}
            ariaLabel={t('taskDetail.newSubtaskName', { title: task.title })}
            {...draft}
            quickParse
          />
        ) : null}
      </div>
    </div>
  );
}
