/* eslint-disable jsx-a11y/no-autofocus -- fokus v dialogu a v přihlášení se řídí záměrně (D2: začíná na „Zrušit“) */
import { moveToSectionTarget } from '@onward/domain';
import { useId, useMemo, useState } from 'react';
import { useProjects } from '../../api/queries.js';
import { useCommand } from '../../api/useCommand.js';
import { count, occurrenceMessage } from '../../format.js';
import { useBulkActions } from '../project/useBulkActions.js';
import { useT } from '../../i18n/index.js';
import { AppDialog } from '../../ui/Dialog.jsx';
import { Icon } from '../../ui/Icon.jsx';
import { cx } from '../../ui/cx.js';
import styles from './MoveDialog.module.css';

const normalize = (text) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

/** Možnosti D3: oddíly aktivních projektů seskupené po projektech, filtrované hledáním. */
function buildOptions(projects, query, currentProjectId) {
  const needle = normalize(query.trim());
  const groups = [];
  for (const project of projects) {
    const projectMatch = !needle || normalize(project.name).includes(needle);
    const sections = (project.sections ?? []).filter(
      (section) => projectMatch || normalize(section.name).includes(needle),
    );
    if (!sections.length) continue;
    const group = { project, sections };
    if (project._id === currentProjectId) groups.unshift(group);
    else groups.push(group);
  }
  return groups;
}

/**
 * @param {{ tasks: any[], onClose: () => void,
 *   onMoved?: (tasks: any[], project: any) => void }} props
 */
function MoveBody({ tasks, onClose, onMoved }) {
  const { data: projects = [] } = useProjects('active');
  const run = useCommand();
  const bulk = useBulkActions();
  const t = useT();
  const [task] = tasks;
  // Aktuální oddíl (nedá se vybrat) jen u úkolů z jednoho oddílu.
  const currentSectionId = tasks.every((other) => other.sectionId === task.sectionId)
    ? task.sectionId
    : null;
  const [query, setQuery] = useState('');
  const [activeId, setActiveId] = useState(null);
  const listId = useId();

  const groups = useMemo(
    () => buildOptions(projects, query, task.projectId),
    [projects, query, task.projectId],
  );
  const targets = useMemo(
    () =>
      groups.flatMap(({ project, sections }) =>
        sections
          .filter((section) => section._id !== currentSectionId)
          .map((section) => ({ project, section })),
      ),
    [groups, currentSectionId],
  );
  const active = targets.find(({ section }) => section._id === activeId);
  const optionId = (sectionId) => `${listId}-${sectionId}`;

  function choose({ project, section }) {
    onClose();
    const targetProjectId = project._id === task.projectId ? undefined : project._id;
    // F4: víc úkolů jedním příkazem (jedna operace pro „Zpět“).
    if (tasks.length > 1) {
      bulk.move(
        tasks.map((other) => other._id),
        section,
        targetProjectId,
      );
    } else {
      run('task.move', moveToSectionTarget(task._id, section._id), {
        targetProjectId,
        message: (ctx) => occurrenceMessage(ctx) ?? t('move.toast', { name: section.name }),
      });
    }
    onMoved?.(tasks, project);
  }

  function onKeyDown(event) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!targets.length) return;
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      let next = targets.indexOf(active) + delta;
      if (!active && delta < 0) next = targets.length - 1;
      const id = targets[(next + targets.length) % targets.length].section._id;
      setActiveId(id);
      document.getElementById(optionId(id))?.scrollIntoView({ block: 'nearest' });
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (active) choose(active);
    }
  }

  return (
    <>
      <label className={styles.search}>
        <Icon name="search" />
        <span className="sr-only">{t('move.search')}</span>
        <input
          type="text"
          role="combobox"
          aria-expanded={Boolean(groups.length)}
          aria-controls={groups.length ? listId : undefined}
          aria-activedescendant={active ? optionId(active.section._id) : undefined}
          aria-autocomplete="list"
          autoFocus
          autoComplete="off"
          placeholder={t('move.searchPlaceholder')}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setActiveId(null);
          }}
          onKeyDown={onKeyDown}
        />
      </label>
      {groups.length ? (
        <div className={styles.picker} role="listbox" id={listId} aria-label={t('move.sections')}>
          {groups.map(({ project, sections }) => (
            <div key={project._id} role="group" aria-labelledby={`${listId}-g-${project._id}`}>
              <div className={styles.group} id={`${listId}-g-${project._id}`}>
                {project.name}
              </div>
              {sections.map((section) => {
                const current = section._id === currentSectionId;
                const selected = active?.section._id === section._id;
                return (
                  // Volba se ovládá z pole hledání (aria-activedescendant), položky samy se nefokusují.
                  // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/interactive-supports-focus
                  <div
                    key={section._id}
                    id={optionId(section._id)}
                    role="option"
                    aria-selected={selected}
                    aria-disabled={current || undefined}
                    className={cx(styles.option, selected && styles.active)}
                    onClick={current ? undefined : () => choose({ project, section })}
                  >
                    {section.name}
                    {current ? <span className={styles.current}>{t('move.current')}</span> : null}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      ) : (
        <p className={styles.none}>{t('move.none')}</p>
      )}
      {targets.length ? (
        <p>
          {tasks.length > 1
            ? t('move.hintMany', { tasks: count('tasks', tasks.length) })
            : t('move.hint', { title: task.title })}{' '}
          <kbd>Enter</kbd>.
        </p>
      ) : groups.length ? (
        <p>{t('move.noTarget')}</p>
      ) : null}
    </>
  );
}

/**
 * D3: „Přesunout do…“ — hledání + oddíly aktivních projektů, šipky a Enter. F4: `tasks` může
 * obsahovat víc vybraných úkolů (jednoho projektu, v pořadí řádků).
 * @param {{ tasks: any[] | null, onClose: () => void,
 *   onMoved?: (tasks: any[], project: any) => void }} props
 */
export function MoveDialog({ tasks, onClose, onMoved }) {
  const t = useT();
  const open = Boolean(tasks?.length);
  return (
    <AppDialog
      isOpen={open}
      onOpenChange={(next) => !next && onClose()}
      title={t('move.title')}
      icon="move"
      sheet
      width={380}
    >
      {open ? <MoveBody tasks={tasks} onClose={onClose} onMoved={onMoved} /> : null}
    </AppDialog>
  );
}
