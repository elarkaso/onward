import {
  DndContext,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { stepListTarget } from '@onward/domain';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router';
import { useCommand } from '../api/useCommand.js';
import { api } from '../api/client.js';
import { useMe, useProjects, useTrash, useView } from '../api/queries.js';
import { count, initial } from '../format.js';
import { useT } from '../i18n/index.js';
import { IconButton } from '../ui/Button.jsx';
import { Icon } from '../ui/Icon.jsx';
import { cx } from '../ui/cx.js';
import { finishSignOut } from '../features/auth/session.js';
import styles from './Sidebar.module.css';
import { useUiStore } from './uiStore.js';

function ProjectNavItem({ project, onKeyDown }) {
  const t = useT();
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: project._id,
  });
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cx(styles.itemWrap, isDragging && styles.dragging)}
    >
      <NavLink
        to={`/p/${project._id}`}
        data-nav-id={project._id}
        className={({ isActive }) => cx(styles.item, isActive && styles.active)}
        onKeyDown={(event) => onKeyDown(event, project._id)}
      >
        <span className={styles.avatar} aria-hidden="true">
          {initial(project.name)}
        </span>
        <span className={styles.name}>{project.name}</span>
        <span className={styles.count} aria-label={count('openTasks', project.stats?.open ?? 0)}>
          {project.stats?.open ?? 0}
        </span>
      </NavLink>
      <button
        type="button"
        ref={setActivatorNodeRef}
        className={styles.grip}
        aria-label={t('sidebar.moveProject', { name: project.name })}
        {...attributes}
        {...listeners}
        tabIndex={-1}
      >
        <Icon name="grip" />
      </button>
    </li>
  );
}

export function Sidebar() {
  const t = useT();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const run = useCommand();
  const { data: active = [] } = useProjects('active');
  const { data: archived } = useProjects('archived');
  const { data: user } = useMe();
  const { data: todayView } = useView('today');
  const todayCount = todayView?.tasks.length ?? 0;
  const { data: trash } = useTrash();
  const open = useUiStore((s) => s.sidebarOpen);
  const setOpen = useUiStore((s) => s.setSidebarOpen);
  const openNewProject = useUiStore((s) => s.openNewProject);

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 300, tolerance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  // Výsuvný panel se po přechodu na jinou stránku zavře.
  useEffect(() => setOpen(false), [location.pathname, setOpen]);
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => event.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, setOpen]);

  /** @param {string} id */
  const refocus = (id) =>
    requestAnimationFrame(() => {
      /** @type {HTMLElement | null} */
      const item = document.querySelector(`[data-nav-id="${id}"]`);
      item?.focus();
    });

  function onItemKeyDown(event, id) {
    if (!event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return;
    event.preventDefault();
    const target = stepListTarget(active, id, event.key === 'ArrowUp' ? 'up' : 'down');
    if (!target) return;
    run('project.move', target);
    refocus(id);
  }

  function onDragEnd({ active: dragged, over }) {
    if (!over || dragged.id === over.id) return;
    const ids = active.map((p) => p._id);
    const from = ids.indexOf(dragged.id);
    const to = ids.indexOf(over.id);
    const afterId = to > from ? ids[to] : to > 0 ? ids[to - 1] : null;
    run('project.move', { id: dragged.id, afterId });
  }

  async function logout() {
    try {
      await api.post('/api/auth/logout');
    } finally {
      // Data i čekající změny pryč z paměti i ze zařízení (sdílený počítač).
      await finishSignOut(queryClient);
      navigate('/login', { replace: true });
    }
  }

  return (
    <>
      {open ? (
        <div className={styles.scrim} onClick={() => setOpen(false)} aria-hidden="true" />
      ) : null}
      <aside
        className={cx(styles.sidebar, open && styles.open)}
        aria-label={t('sidebar.navigation')}
      >
        <div className={styles.logoRow}>
          <div className={styles.logo}>
            <span className={styles.mark}>
              <Icon name="arrow" />
            </span>
            Onward
          </div>
          <IconButton
            label={t('sidebar.close')}
            icon="x"
            className={styles.close}
            onPress={() => setOpen(false)}
          />
        </div>
        <nav className={styles.nav} aria-label={t('sidebar.projectsNav')}>
          <NavLink
            to="/"
            end
            className={({ isActive }) => cx(styles.item, isActive && styles.active)}
          >
            <Icon name="folder" />
            <span className={styles.name}>{t('sidebar.allProjects')}</span>
          </NavLink>
          <NavLink
            to="/dnes"
            className={({ isActive }) => cx(styles.item, isActive && styles.active)}
          >
            <Icon name="cal" />
            <span className={styles.name}>{t('sidebar.today')}</span>
            {todayCount ? (
              <span
                className={styles.count}
                aria-label={t('sidebar.todayCount', { tasks: count('tasks', todayCount) })}
              >
                {todayCount}
              </span>
            ) : null}
          </NavLink>
          <NavLink
            to="/nadchazejici"
            className={({ isActive }) => cx(styles.item, isActive && styles.active)}
          >
            <Icon name="upcoming" />
            <span className={styles.name}>{t('sidebar.upcoming')}</span>
          </NavLink>
          <NavLink
            to="/hledat"
            className={({ isActive }) => cx(styles.item, isActive && styles.active)}
          >
            <Icon name="search" />
            <span className={styles.name}>{t('sidebar.search')}</span>
            <kbd className={styles.kbd} aria-hidden="true">
              /
            </kbd>
          </NavLink>
          <div className={styles.label}>
            <span id="nav-projects">{t('sidebar.projectsNav')}</span>
            <IconButton
              label={t('sidebar.newProject')}
              icon="plus"
              shortcut="P"
              size="sm"
              onPress={openNewProject}
            />
          </div>
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
            <SortableContext
              items={active.map((p) => p._id)}
              strategy={verticalListSortingStrategy}
            >
              <ul className={styles.list} aria-labelledby="nav-projects">
                {active.map((project) => (
                  <ProjectNavItem key={project._id} project={project} onKeyDown={onItemKeyDown} />
                ))}
              </ul>
            </SortableContext>
          </DndContext>
        </nav>
        <div className={styles.bottom}>
          <NavLink
            to="/archiv"
            className={({ isActive }) => cx(styles.item, isActive && styles.active)}
          >
            <Icon name="archive" />
            <span className={styles.name}>{t('sidebar.archive')}</span>
            {archived ? <span className={styles.count}>{archived.length}</span> : null}
          </NavLink>
          <NavLink
            to="/kos"
            className={({ isActive }) => cx(styles.item, isActive && styles.active)}
          >
            <Icon name="trash" />
            <span className={styles.name}>{t('sidebar.trash')}</span>
            {trash?.items.length ? (
              <span className={styles.count}>{trash.items.length}</span>
            ) : null}
          </NavLink>
          <button
            type="button"
            className={styles.item}
            onClick={() => useUiStore.getState().openShortcuts()}
          >
            <Icon name="sun" />
            <span className={styles.name}>{t('sidebar.appearance')}</span>
          </button>
          <button
            type="button"
            className={styles.item}
            onClick={() => useUiStore.getState().openTransfer()}
          >
            <Icon name="transfer" />
            <span className={styles.name}>{t('sidebar.transfer')}</span>
          </button>
          <NavLink
            to="/ucet"
            className={({ isActive }) => cx(styles.item, isActive && styles.active)}
            title={user?.email}
          >
            <Icon name="user" />
            <span className={styles.name}>{t('sidebar.account')}</span>
          </NavLink>
          <button type="button" className={styles.item} onClick={logout} title={user?.email}>
            <Icon name="logout" />
            <span className={styles.name}>{t('sidebar.logout')}</span>
          </button>
        </div>
      </aside>
    </>
  );
}
