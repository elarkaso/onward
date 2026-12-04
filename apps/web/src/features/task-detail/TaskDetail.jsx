import { childProgress, childrenOf, dueLabel, longDate } from '@onward/domain';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useCommand } from '../../api/useCommand.js';
import { NAME_REQUIRED, nameError } from '../../errors.js';
import { formatCreated, podukolu } from '../../format.js';
import { Button, IconButton } from '../../ui/Button.jsx';
import { Checkbox } from '../../ui/Checkbox.jsx';
import { Alert } from '../../ui/Dialog.jsx';
import { Icon } from '../../ui/Icon.jsx';
import { ActionMenu } from '../../ui/Menu.jsx';
import { cx } from '../../ui/cx.js';
import { AddRow } from '../project/AddRow.jsx';
import { TaskRow } from '../project/TaskRow.jsx';
import { ancestorChain } from '../project/model.js';
import { focusRowById } from '../project/rowDom.js';
import { useViewStore } from '../project/viewStore.js';
import styles from './TaskDetail.module.css';

const PRIORITIES = [
  { value: 'none', label: 'Žádná' },
  { value: 'low', bangs: '!', label: 'Nízká' },
  { value: 'medium', bangs: '!!', label: 'Střední' },
  { value: 'high', bangs: '!!!', label: 'Vysoká' },
];

/** Drobečky detailu: Projekt › Oddíl › … › rodič (zkrácené, celá cesta po klepnutí na „…“). */
function Breadcrumb({ project, section, ancestors, onOpenTask }) {
  const [full, setFull] = useState(false);
  const shortened = ancestors.length > 1 && !full;
  const shown = shortened ? ancestors.slice(-1) : ancestors;
  const path = [project.name, section.name, ...ancestors.map((a) => a.title)].join(' › ');
  return (
    <nav aria-label="Cesta k úkolu" className={styles.crumb} title={path}>
      <span className={styles.crumbItem}>{project.name}</span>
      <Icon name="chev-r" size="xs" />
      <span className={styles.crumbItem}>{section.name}</span>
      {shortened ? (
        <>
          <Icon name="chev-r" size="xs" />
          <button
            type="button"
            className={styles.crumbMore}
            aria-label={`Zobrazit celou cestu: ${path}`}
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

/** Pod-úkoly vybraného úkolu: stejná komponenta řádku, vlastní roving tabindex. */
function Subtree({ state, task, readOnly, mobile, today, actions, onOpenTask, onMenu }) {
  const expanded = useViewStore((s) => s.expanded);
  const setExpanded = useViewStore((s) => s.setExpanded);
  const [roving, setRoving] = useState(null);
  const [adding, setAdding] = useState(false);
  const run = useCommand();

  const rows = useMemo(() => {
    const out = [];
    const walk = (parent, depth) => {
      for (const child of childrenOf(state, parent._id)) {
        const kids = childrenOf(state, child._id);
        out.push({
          task: child,
          depth,
          hasChildren: kids.length > 0,
          progress: kids.length ? childProgress(state, child._id) : null,
        });
        if (!mobile && kids.length && expanded.has(child._id)) walk(child, depth + 1);
      }
    };
    walk(task, 0);
    return out;
  }, [state, task, expanded, mobile]);

  const tabbable = rows.some((r) => r.task._id === roving) ? roving : rows[0]?.task._id;
  const progress = childProgress(state, task._id);

  return (
    <div>
      <div className={styles.blockHead}>
        <h3>Pod-úkoly</h3>
        {progress.total > 0 ? (
          <span className={styles.count}>
            <span className="sr-only">Hotovo </span>
            {progress.done}/{progress.total}
          </span>
        ) : null}
      </div>
      <div className={styles.subtree}>
        {rows.length > 0 ? (
          <div role="tree" aria-label={`Pod-úkoly: ${task.title}`} data-tree-root="detail">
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
                onToggleExpanded={(t) => setExpanded(t._id)}
                onOpen={onOpenTask}
                onMenu={onMenu}
                onFocusRow={(t) => setRoving(t._id)}
              />
            ))}
          </div>
        ) : null}
        {!readOnly ? (
          <AddRow
            label="Přidat pod-úkol"
            ariaLabel={`Název nového pod-úkolu v úkolu ${task.title}`}
            open={adding}
            onOpen={() => setAdding(true)}
            onClose={() => setAdding(false)}
            onSubmit={(title) => {
              setExpanded(task._id, true);
              run('task.create', {
                id: crypto.randomUUID(),
                sectionId: task.sectionId,
                parentId: task._id,
                title,
              });
            }}
          />
        ) : null}
      </div>
    </div>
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
  const projectId = task.projectId;
  const project = state.projects.get(projectId);
  const section = state.sections.get(task.sectionId);
  const ancestors = ancestorChain(state, task._id);

  const [title, setTitle] = useState(task.title);
  const [titleError, setTitleError] = useState(null);
  const [note, setNote] = useState(task.note);
  const titleFocused = useRef(false);
  const noteFocused = useRef(false);
  const panelRef = useRef(null);

  // Změna ze serveru (např. Zpět) se promítne, když uživatel právě nepíše.
  useEffect(() => {
    if (!titleFocused.current) setTitle(task.title);
  }, [task.title]);
  useEffect(() => {
    if (!noteFocused.current) setNote(task.note);
  }, [task.note]);

  function commitTitle() {
    titleFocused.current = false;
    const problem = nameError(title, { max: 500 });
    if (problem) {
      setTitleError(title.trim() ? problem : NAME_REQUIRED);
      return;
    }
    setTitleError(null);
    if (title.trim() !== task.title) actions.update(task._id, { title: title.trim() });
    else setTitle(task.title);
  }

  function commitNote() {
    noteFocused.current = false;
    if (note !== task.note) actions.update(task._id, { note });
  }

  const due = task.due ? dueLabel(task.due, today) : null;
  const direct = childrenOf(state, task._id);

  const menuItems = readOnly
    ? []
    : [
        {
          id: 'indent',
          label: 'Zanořit',
          icon: 'indent',
          disabled: !actions.canIndent(task._id),
          onAction: () => actions.indent(task._id),
        },
        {
          id: 'outdent',
          label: 'Vynořit',
          icon: 'outdent',
          disabled: !actions.canOutdent(task._id),
          onAction: () => actions.outdent(task._id),
        },
        { id: 'move', label: 'Přesunout do…', icon: 'move', onAction: () => onMove(task) },
        {
          id: 'delete',
          label: 'Smazat',
          icon: 'trash',
          danger: true,
          separatorBefore: true,
          onAction: () => onDelete(task),
        },
      ];

  return (
    <aside className={styles.panel} aria-label="Detail úkolu" ref={panelRef} data-detail-panel>
      <div className={styles.head}>
        {mobile ? (
          <button type="button" className={styles.back} onClick={onClose}>
            <Icon name="chev-l" size="lg" />
            {section?.name ?? 'Zpět'}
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
          <IconButton label="Přesunout do…" shortcut="M" icon="move" onPress={() => onMove(task)} />
        ) : null}
        {!readOnly ? <ActionMenu label="Další akce" items={menuItems} /> : null}
        {!mobile ? (
          <IconButton label="Zavřít detail" shortcut="Esc" icon="x" onPress={onClose} />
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
            onChange={() => actions.complete(task)}
          />
          <div className={styles.titleField}>
            <input
              className={cx(styles.titleInput, task.done && styles.titleDone)}
              aria-label="Název úkolu"
              aria-invalid={titleError ? true : undefined}
              value={title}
              maxLength={500}
              readOnly={readOnly}
              onFocus={() => {
                titleFocused.current = true;
              }}
              onChange={(event) => {
                setTitle(event.target.value);
                setTitleError(null);
              }}
              onBlur={commitTitle}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  event.currentTarget.blur();
                } else if (event.key === 'Escape') {
                  event.preventDefault();
                  event.stopPropagation();
                  setTitle(task.title);
                  setTitleError(null);
                  titleFocused.current = false;
                  event.currentTarget.blur();
                }
              }}
            />
            {titleError ? <Alert>{titleError}</Alert> : null}
          </div>
        </div>

        <div className={styles.fields}>
          <span id="detail-priority">Priorita</span>
          <div className={styles.seg} role="group" aria-labelledby="detail-priority">
            {PRIORITIES.map((p) => (
              <button
                key={p.value}
                type="button"
                aria-pressed={task.priority === p.value}
                disabled={readOnly}
                onClick={() =>
                  task.priority !== p.value && actions.update(task._id, { priority: p.value })
                }
              >
                {p.bangs ? <span className={styles.bang}>{p.bangs}</span> : null}
                {p.label}
              </button>
            ))}
          </div>
          <label htmlFor="detail-due">Termín</label>
          <div className={styles.dueRow}>
            <span className={styles.dateInput}>
              <Icon name="cal" />
              <input
                id="detail-due"
                type="date"
                value={task.due ?? ''}
                disabled={readOnly}
                onChange={(event) => actions.update(task._id, { due: event.target.value || null })}
              />
            </span>
            {due ? (
              <>
                <span className={styles.dueText}>
                  {['overdue', 'today', 'tomorrow'].includes(due.kind)
                    ? `${due.kind === 'overdue' ? 'Po termínu' : due.text} · `
                    : ''}
                  {longDate(task.due)}
                </span>
                {!readOnly ? (
                  <IconButton
                    label="Odstranit termín"
                    icon="x"
                    size="sm"
                    onPress={() => actions.update(task._id, { due: null })}
                  />
                ) : null}
              </>
            ) : null}
          </div>
        </div>

        <div>
          <div className={styles.blockHead}>
            <h3>
              <label htmlFor="detail-note">Poznámka</label>
            </h3>
          </div>
          <textarea
            id="detail-note"
            className={styles.textarea}
            rows={4}
            maxLength={20000}
            value={note}
            readOnly={readOnly}
            placeholder={readOnly ? '' : 'Přidejte poznámku…'}
            onFocus={() => {
              noteFocused.current = true;
            }}
            onChange={(event) => setNote(event.target.value)}
            onBlur={commitNote}
          />
        </div>

        <Subtree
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
        <span>Vytvořeno {formatCreated(task.createdAt)}</span>
        {direct.length > 0 ? <span className="sr-only">{podukolu(direct.length)}</span> : null}
        {!readOnly ? (
          <Button
            variant="ghost"
            icon="trash"
            className={styles.delete}
            onPress={() => onDelete(task)}
          >
            Smazat
          </Button>
        ) : null}
      </div>

      {mobile && !readOnly ? (
        <div className={styles.bottomBar}>
          <button type="button" onClick={() => onMove(task)}>
            <Icon name="move" size="lg" />
            Přesunout do…
          </button>
          <button type="button" className={styles.danger} onClick={() => onDelete(task)}>
            <Icon name="trash" size="lg" />
            Smazat
          </button>
        </div>
      ) : null}
    </aside>
  );
}

export { focusRowById };
