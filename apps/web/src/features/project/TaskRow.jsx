import { LIMITS } from '@onward/domain';
import { Fragment, memo, useEffect, useId, useRef } from 'react';
import { Link } from 'react-router';
import { dueLabel } from '../../i18n/dates.js';
import { useLocale, useT } from '../../i18n/index.js';
import { repeatSummary } from '../../i18n/repeat.js';
import { Badge } from '../../ui/Badge.jsx';
import { IconButton } from '../../ui/Button.jsx';
import { Checkbox } from '../../ui/Checkbox.jsx';
import { Icon } from '../../ui/Icon.jsx';
import { cx } from '../../ui/cx.js';
import styles from './TaskRow.module.css';

const PRIORITY = {
  high: { bangs: '!!!', tone: 'high' },
  medium: { bangs: '!!', tone: 'medium' },
  low: { bangs: '!', tone: 'low' },
};

/**
 * Štítky pod názvem: priorita, termín, `n/m` pod-úkolů, poznámka, F3 štítky úkolu (odkazy na
 * pohled štítku). Dnešní datum (`today`) dostává od volajícího, aby řádky seznamu nemusely odebírat
 * změnu dne každý zvlášť (TS53). `labelTabIndex={-1}`: odkazy na štítky v řádku stromu nejsou
 * zastávky Tab (strom má roving tabindex), vedou na ně myš a dotyk.
 * @param {{ task: any, progress?: { done: number, total: number } | null, mobile?: boolean,
 *   today?: string, labelTabIndex?: number }} props
 */
export function TaskMeta({ task, progress, mobile = false, today, labelTabIndex }) {
  const t = useT();
  const locale = useLocale();
  const priority = PRIORITY[task.priority];
  const priorityWord = priority ? t(`priority.${task.priority}`) : null;
  const due = task.due ? dueLabel(task.due, today, locale) : null;
  const overdue = due?.kind === 'overdue' && !task.done;
  const complete = progress && progress.total > 0 && progress.done === progress.total;
  const labels = task.labels ?? [];
  if (!priority && !due && !task.repeat && !progress && !task.note && !labels.length) return null;
  // F2: význam nese skrytý text (souhrn pravidla), ikona je jen vodítko; celý souhrn je i v tooltipu.
  const repeat = task.repeat ? repeatSummary(task.repeat, locale, task.due) : null;

  // Mezery mezi štítky: ve flex kontejneru se nevykreslí, ale oddělí slova v přístupném jménu
  // řádku. Skrytý text pro čtečky stojí ZA viditelným, aby viditelné štítky tvořily souvislou
  // část jména (WCAG 2.5.3 Label in Name).
  return (
    <div className={styles.meta}>
      {priority ? (
        <Badge tone={priority.tone}>
          <span className={styles.bang} aria-hidden="true">
            {priority.bangs}
          </span>
          <span className={mobile ? 'sr-only' : undefined}>
            {mobile
              ? t('project.row.priority', { priority: priorityWord.toLocaleLowerCase(locale) })
              : priorityWord}
          </span>
        </Badge>
      ) : null}{' '}
      {due ? (
        <Badge tone={overdue ? 'overdue' : due.kind === 'today' && !task.done ? 'today' : 'muted'}>
          <Icon name={overdue ? 'clock' : 'cal'} />
          {due.text}
        </Badge>
      ) : null}{' '}
      {repeat ? (
        <Badge title={repeat}>
          <Icon name="repeat" />
          <span className="sr-only">{repeat}</span>
        </Badge>
      ) : null}{' '}
      {progress ? (
        <Badge tone={complete ? 'done' : 'muted'}>
          <Icon name={complete ? 'check-c' : 'sub'} />
          {progress.done}/{progress.total}{' '}
          <span className="sr-only">
            {complete ? t('project.row.subtasksAllDone') : t('project.row.subtasksDone')}
          </span>
        </Badge>
      ) : null}{' '}
      {task.note ? (
        <Badge>
          <Icon name="note" />
          <span className="sr-only">{t('project.row.hasNote')}</span>
        </Badge>
      ) : null}
      {labels.map((label) => (
        <Fragment key={label}>
          {' '}
          <Link
            to={`/stitky/${encodeURIComponent(label)}`}
            className={styles.label}
            tabIndex={labelTabIndex}
          >
            <Icon name="tag" />
            {label} <span className="sr-only">({t('labels.chip')})</span>
          </Link>
        </Fragment>
      ))}
    </div>
  );
}

/**
 * N25: pole pro úpravu názvu přímo v řádku. Enter uloží, Esc zruší (obojí vrátí fokus na řádek),
 * odchod z pole uloží. Prázdný nebo nezměněný název se neodešle.
 * @param {{ task: { title: string }, label: string,
 *   onDone: (title: string | null, options: { refocus: boolean }) => void }} props
 */
function TitleEditor({ task, label, onDone }) {
  const input = useRef(/** @type {HTMLInputElement | null} */ (null));
  const finished = useRef(false);
  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);

  /** @param {boolean} save @param {boolean} refocus */
  const finish = (save, refocus) => {
    if (finished.current) return;
    finished.current = true;
    const title = input.current?.value.trim() ?? '';
    onDone(save && title && title !== task.title ? title : null, { refocus });
  };

  return (
    <input
      ref={input}
      className={styles.titleInput}
      aria-label={label}
      defaultValue={task.title}
      maxLength={LIMITS.title}
      autoComplete="off"
      onKeyDown={(event) => {
        // Klávesy patří poli, ne stromu (šipky, mezerník) ani dialogu (Esc).
        event.stopPropagation();
        if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
          event.preventDefault();
          finish(true, true);
        } else if (event.key === 'Escape') {
          event.preventDefault();
          finish(false, true);
        }
      }}
      onBlur={() => finish(true, false)}
      // Dlouhý stisk v poli je výběr textu, ne menu řádku.
      onTouchStart={(event) => event.stopPropagation()}
    />
  );
}

/**
 * Řádek úkolu (`role=treeitem`). Je to jediná zastávka Tab pro celý strom: `tabbable` určuje roving
 * tabindex, vnitřní ovládací prvky mají `tabIndex=-1`; klávesnice jedná na úrovni řádku.
 *
 * @param {{
 *   task: import('@onward/domain').Task, depth: number, hasChildren: boolean, expanded?: boolean,
 *   progress?: { done: number, total: number } | null, selected?: boolean, current?: boolean,
 *   tabbable?: boolean,
 *   readOnly?: boolean, mobile?: boolean, today?: string, lingering?: boolean,
 *   dnd?: any, className?: string,
 *   onToggleDone?: (task: any) => void, onToggleExpanded?: (task: any) => void,
 *   onOpen?: (task: any, event?: import('react').MouseEvent) => void, onMove?: (task: any) => void,
 *   onMenu?: (task: any, anchor: HTMLElement) => void, onFocusRow?: (task: any) => void,
 *   drill?: boolean, editing?: boolean,
 *   onRenameDone?: (task: any, title: string | null, options: { refocus: boolean }) => void
 * }} props
 *   N25: `editing` = místo názvu pole pro úpravu (`onRenameDone` s novým názvem, nebo `null`).
 *   F4: `selected` = úkol je ve výběru (`aria-selected` ve stromu s více výběry), `current` =
 *   úkol je otevřený v detailu (`aria-current`). Klik dostane i událost (Ctrl / Shift + klik).
 */
function TaskRowImpl({
  task,
  depth,
  hasChildren,
  expanded = false,
  progress = null,
  selected = false,
  current = false,
  tabbable = false,
  readOnly = false,
  mobile = false,
  today,
  lingering = false,
  dnd,
  className,
  drill = false,
  editing = false,
  onToggleDone,
  onToggleExpanded,
  onOpen,
  onMove,
  onMenu,
  onFocusRow,
  onRenameDone,
}) {
  const level = Math.min(depth, 3);
  const titleId = useId();
  const t = useT();
  // Jméno řádku = název + štítky: viditelný text řádku musí být obsažen v přístupném jménu (WCAG 2.5.3).
  const metaId = useId();
  const showAsDone = task.done || lingering;

  return (
    // Klávesnice jedná na úrovni řádku (zkratky seznamu), proto zde není onKeyDown.
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events
    <div
      role="treeitem"
      aria-level={depth + 1}
      aria-labelledby={`${titleId} ${metaId}`}
      aria-expanded={hasChildren ? expanded : undefined}
      aria-selected={selected}
      aria-current={current || undefined}
      data-row-id={task._id}
      tabIndex={tabbable ? 0 : -1}
      {...dnd?.rowProps}
      className={cx(
        styles.task,
        depth > 0 && styles.sub,
        showAsDone && styles.done,
        current && styles.current,
        selected && styles.picked,
        dnd?.isDragging && styles.dragging,
        dnd?.indicator === 'before' && styles.dropBefore,
        dnd?.indicator === 'after' && styles.dropAfter,
        className,
      )}
      style={{
        '--lvl': level,
        // N13: čára při tažení začíná v hloubce, kam úkol padne.
        ...(dnd?.indicator ? { '--drop-lvl': Math.min(dnd.indicatorDepth ?? depth, 3) } : {}),
      }}
      onFocus={(event) => {
        if (event.target === event.currentTarget) onFocusRow?.(task);
      }}
      onClick={(event) => {
        if (event.target instanceof Element && event.target.closest('button, input, a')) return;
        onOpen?.(task, event);
      }}
      onContextMenu={(event) => {
        if (!onMenu || readOnly || mobile) return;
        event.preventDefault();
        onMenu(task, event.currentTarget);
      }}
    >
      {dnd && !readOnly && !mobile ? (
        <span
          className={cx(styles.grip, !dnd.draggable && styles.gripOff)}
          aria-hidden="true"
          {...dnd.gripProps}
        >
          <Icon name="grip" />
        </span>
      ) : null}
      <span
        className={styles.chev}
        role="presentation"
        onClick={(event) => {
          if (!hasChildren) return;
          event.stopPropagation();
          onToggleExpanded?.(task);
        }}
      >
        {hasChildren && !mobile ? <Icon name={expanded ? 'chev-d' : 'chev-r'} /> : null}
      </span>
      <Checkbox
        checked={showAsDone}
        title={task.title}
        tabIndex={-1}
        disabled={readOnly}
        onChange={() => onToggleDone?.(task)}
      />
      <div className={styles.body}>
        {editing ? (
          <TitleEditor
            task={task}
            label={t('project.row.rename', { title: task.title })}
            onDone={(title, options) => onRenameDone?.(task, title, options)}
          />
        ) : null}
        <div className={styles.title} id={titleId} hidden={editing}>
          {task.title}
        </div>
        <div id={metaId} className={styles.metaWrap}>
          <TaskMeta
            task={task}
            progress={progress}
            mobile={mobile}
            today={today}
            labelTabIndex={-1}
          />
        </div>
      </div>
      {drill && mobile ? (
        <IconButton
          label={t('project.row.openSubtask', { title: task.title })}
          icon="chev-r"
          excludeFromTabOrder
          className={styles.drill}
          onPress={() => onOpen?.(task)}
        />
      ) : null}
      {!mobile && (!readOnly || drill) ? (
        <div className={styles.actions}>
          {drill ? (
            <IconButton
              label={t('project.row.openSubtask', { title: task.title })}
              icon="chev-r"
              excludeFromTabOrder
              onPress={() => onOpen?.(task)}
            />
          ) : onMove && !readOnly ? (
            <IconButton
              label={t('project.menu.move')}
              shortcut="M"
              icon="move"
              excludeFromTabOrder
              onPress={() => onMove(task)}
            />
          ) : null}
          {onMenu && !readOnly ? (
            <IconButton
              label={t('project.moreActions')}
              icon="more"
              excludeFromTabOrder
              onPress={(event) => {
                const row = event.target.closest?.(`[data-row-id]`);
                if (row) onMenu(task, row);
              }}
            />
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export const TaskRow = memo(TaskRowImpl);
