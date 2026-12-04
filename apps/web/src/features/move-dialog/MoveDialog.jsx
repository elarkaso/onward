/* eslint-disable jsx-a11y/no-autofocus -- fokus v dialogu a v přihlášení se řídí záměrně (D2: začíná na „Zrušit“) */
import { moveToSectionTarget } from '@onward/domain';
import { useId, useMemo, useState } from 'react';
import { useProjects } from '../../api/queries.js';
import { useCommand } from '../../api/useCommand.js';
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
export function buildOptions(projects, query) {
  const needle = normalize(query.trim());
  return projects
    .map((project) => {
      const projectMatch = !needle || normalize(project.name).includes(needle);
      const sections = (project.sections ?? []).filter(
        (section) => projectMatch || normalize(section.name).includes(needle),
      );
      return { project, sections };
    })
    .filter((group) => group.sections.length > 0);
}

function MoveBody({ task, onClose, onMoved }) {
  const { data: projects = [] } = useProjects('active');
  const run = useCommand();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const listId = useId();

  const groups = useMemo(() => buildOptions(projects, query), [projects, query]);
  const flat = useMemo(
    () =>
      groups.flatMap((group) =>
        group.sections.map((section) => ({ project: group.project, section })),
      ),
    [groups],
  );
  const activeIndex = Math.min(active, Math.max(flat.length - 1, 0));
  const optionId = (index) => `${listId}-o${index}`;

  function choose({ project, section }) {
    onClose();
    run('task.move', moveToSectionTarget(task._id, section._id), {
      targetProjectId: project._id === task.projectId ? undefined : project._id,
      message: `Přesunuto do ${section.name}`,
    });
    onMoved?.(task, project);
  }

  function onKeyDown(event) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!flat.length) return;
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      const next = (activeIndex + delta + flat.length) % flat.length;
      setActive(next);
      document.getElementById(optionId(next))?.scrollIntoView({ block: 'nearest' });
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (flat[activeIndex]) choose(flat[activeIndex]);
    }
  }

  const indexed = groups.map((group, i) => ({
    ...group,
    start: groups.slice(0, i).reduce((sum, g) => sum + g.sections.length, 0),
  }));
  return (
    <>
      <label className={styles.search}>
        <Icon name="search" />
        <span className="sr-only">Hledat oddíl nebo projekt</span>
        <input
          type="text"
          role="combobox"
          aria-expanded="true"
          aria-controls={listId}
          aria-activedescendant={flat.length ? optionId(activeIndex) : undefined}
          aria-autocomplete="list"
          autoFocus
          autoComplete="off"
          placeholder="Hledat oddíl nebo projekt…"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
        />
      </label>
      <div className={styles.picker} role="listbox" id={listId} aria-label="Oddíly">
        {groups.length === 0 ? (
          <p className={styles.none}>Nic nenalezeno. Zkuste jiné slovo.</p>
        ) : null}
        {indexed.map(({ project, sections, start }) => (
          <div key={project._id} role="group" aria-labelledby={`${listId}-g-${project._id}`}>
            <div className={styles.group} id={`${listId}-g-${project._id}`}>
              {project.name}
            </div>
            {sections.map((section, sectionIndex) => {
              const index = start + sectionIndex;
              const current = section._id === task.sectionId;
              return (
                // Volba se ovládá z pole hledání (aria-activedescendant), položky samy se nefokusují.
                // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/interactive-supports-focus
                <div
                  key={section._id}
                  id={optionId(index)}
                  role="option"
                  aria-selected={index === activeIndex}
                  className={cx(styles.option, index === activeIndex && styles.active)}
                  onMouseMove={() => index !== activeIndex && setActive(index)}
                  onClick={() => choose({ project, section })}
                >
                  {section.name}
                  {current ? (
                    <>
                      <Icon name="check" />
                      <span className="sr-only">(aktuální oddíl)</span>
                    </>
                  ) : null}
                </div>
              );
            })}
          </div>
        ))}
      </div>
      <p>
        Přesune se úkol „{task.title}“ včetně všech pod-úkolů na konec oddílu. Šipky +{' '}
        <kbd>Enter</kbd>.
      </p>
    </>
  );
}

/** D3: „Přesunout do…“ — hledání + oddíly aktivních projektů, šipky a Enter. */
export function MoveDialog({ task, onClose, onMoved }) {
  return (
    <AppDialog
      isOpen={Boolean(task)}
      onOpenChange={(next) => !next && onClose()}
      title="Přesunout do…"
      icon="move"
      sheet
      width={380}
    >
      {task ? <MoveBody task={task} onClose={onClose} onMoved={onMoved} /> : null}
    </AppDialog>
  );
}
