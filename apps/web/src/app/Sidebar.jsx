import { DndContext, closestCenter } from '@dnd-kit/core';
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { NavLink } from 'react-router';
import { count, initial } from '../format.js';
import { useT } from '../i18n/index.js';
import { IconButton } from '../ui/Button.jsx';
import { Icon } from '../ui/Icon.jsx';
import { cx } from '../ui/cx.js';
import styles from './Sidebar.module.css';
import { useSidebar } from './useSidebar.js';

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
  const {
    active,
    archivedCount,
    email,
    todayCount,
    trashCount,
    open,
    close,
    openNewProject,
    openPalette,
    openShortcuts,
    openTransfer,
    logout,
    sensors,
    projectIds,
    onItemKeyDown,
    onDragEnd,
  } = useSidebar();

  return (
    <>
      {open ? <div className={styles.scrim} onClick={close} aria-hidden="true" /> : null}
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
            onPress={close}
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
            to="/bez-terminu"
            className={({ isActive }) => cx(styles.item, isActive && styles.active)}
          >
            <Icon name="nodue" />
            <span className={styles.name}>{t('sidebar.noDue')}</span>
          </NavLink>
          <NavLink
            to="/stitky"
            className={({ isActive }) => cx(styles.item, isActive && styles.active)}
          >
            <Icon name="tag" />
            <span className={styles.name}>{t('sidebar.labels')}</span>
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
          <button
            type="button"
            className={styles.item}
            onClick={openPalette}
            aria-keyshortcuts="Control+K Meta+K"
          >
            <Icon name="command" />
            <span className={styles.name}>{t('palette.open')}</span>
            <kbd className={styles.kbd} aria-hidden="true">
              Ctrl K
            </kbd>
          </button>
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
            <SortableContext items={projectIds} strategy={verticalListSortingStrategy}>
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
            {archivedCount !== undefined ? (
              <span className={styles.count}>{archivedCount}</span>
            ) : null}
          </NavLink>
          <NavLink
            to="/kos"
            className={({ isActive }) => cx(styles.item, isActive && styles.active)}
          >
            <Icon name="trash" />
            <span className={styles.name}>{t('sidebar.trash')}</span>
            {trashCount ? <span className={styles.count}>{trashCount}</span> : null}
          </NavLink>
          <button type="button" className={styles.item} onClick={openShortcuts}>
            <Icon name="sun" />
            <span className={styles.name}>{t('sidebar.appearance')}</span>
          </button>
          <button type="button" className={styles.item} onClick={openTransfer}>
            <Icon name="transfer" />
            <span className={styles.name}>{t('sidebar.transfer')}</span>
          </button>
          <NavLink
            to="/ucet"
            className={({ isActive }) => cx(styles.item, isActive && styles.active)}
            title={email}
          >
            <Icon name="user" />
            <span className={styles.name}>{t('sidebar.account')}</span>
          </NavLink>
          <button type="button" className={styles.item} onClick={logout} title={email}>
            <Icon name="logout" />
            <span className={styles.name}>{t('sidebar.logout')}</span>
          </button>
        </div>
      </aside>
    </>
  );
}
