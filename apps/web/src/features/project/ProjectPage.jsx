import {
  deleteCounts,
  localDateString,
  sectionOpenCount,
  sectionsOf,
  stepListTarget,
} from '@onward/domain';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useMatch, useNavigate, useParams } from 'react-router';
import { ApiError } from '../../api/client.js';
import { useProject } from '../../api/queries.js';
import { useCommand } from '../../api/useCommand.js';
import { useT } from '../../i18n/index.js';
import { NotFound } from '../../app/NotFound.jsx';
import { PageHeader, ProjectsCrumb } from '../../app/PageHeader.jsx';
import { useUiStore } from '../../app/uiStore.js';
import { useIsDesktop, useIsMobile } from '../../app/useMediaQuery.js';
import { Badge } from '../../ui/Badge.jsx';
import { Button } from '../../ui/Button.jsx';
import { DeleteDialog } from '../../ui/DeleteDialog.jsx';
import { EmptyState } from '../../ui/EmptyState.jsx';
import { Fab } from '../../ui/Fab.jsx';
import { ActionMenu, AnchoredMenu } from '../../ui/Menu.jsx';
import { NameDialog } from '../../ui/NameDialog.jsx';
import { MoveDialog } from '../move-dialog/MoveDialog.jsx';
import { TaskDetail } from '../task-detail/TaskDetail.jsx';
import { AddRow } from './AddRow.jsx';
import { ProjectContext } from './ProjectContext.js';
import styles from './ProjectPage.module.css';
import { QuickAdd } from './QuickAdd.jsx';
import { SectionCard } from './SectionCard.jsx';
import { ProjectDnd } from './dnd.jsx';
import { sectionRows } from './model.js';
import { ROW, focusRowById, firstRow } from './rowDom.js';
import { useLingering } from './useLingering.js';
import { refocusLater, useProjectShortcuts } from './useProjectShortcuts.js';
import { useTaskActions } from './useTaskActions.js';
import { useViewStore } from './viewStore.js';
import { ViewOptionsMenu } from './ViewOptionsMenu.jsx';
import { useViewPrefs } from './viewPrefs.js';
import { downloadFile } from '../transfer/prepare.js';
import { LoadingMessage } from '../../app/LoadingMessage.jsx';

/** S2 (+ S3): načte stav projektu a vykreslí ho; chyby a neexistující projekt ošetří tady. */
export function ProjectPage() {
  const { projectId } = useParams();
  const projectQuery = useProject(projectId);
  const t = useT();
  const { data: state, isPending, error } = projectQuery;

  if (isPending) {
    return (
      <LoadingMessage
        query={projectQuery}
        label={t('project.loading')}
        style={{ padding: 'var(--space-8)' }}
      />
    );
  }
  if (error instanceof ApiError && error.status === 404) return <NotFound />;
  if (error && !state) {
    return (
      <p role="alert" style={{ padding: 'var(--space-8)' }}>
        {t('project.loadError')}
      </p>
    );
  }
  if (!state?.projects.has(projectId)) return <NotFound />;
  return <ProjectView key={projectId} projectId={projectId} state={state} />;
}

function ProjectView({ projectId, state }) {
  const navigate = useNavigate();
  const location = useLocation();
  const run = useCommand();
  const t = useT();
  const actions = useTaskActions(projectId);
  const mobile = useIsMobile();
  const desktop = useIsDesktop();

  const match = useMatch('/p/:projectId/u/:taskId');
  const taskId = match?.params.taskId ?? null;
  const project = state.projects.get(projectId);
  const readOnly = project.status === 'archived';
  const today = localDateString();

  const expanded = useViewStore((s) => s.expanded);
  const doneOpen = useViewStore((s) => s.doneOpen);
  const addingSection = useViewStore((s) => s.addingSection);
  const lastSectionId = useViewStore((s) => s.lastSectionId);
  const lingering = useLingering(state.tasks);
  const { sort, hideDone } = useViewPrefs(projectId);

  const sections = useMemo(() => sectionsOf(state, projectId), [state, projectId]);
  const sectionIds = useMemo(() => sections.map((s) => s._id), [sections]);

  const rowsBySection = useMemo(() => {
    const map = new Map();
    for (const section of sections) {
      map.set(
        section._id,
        sectionRows(state, section._id, {
          expanded,
          lingering,
          topLevelOnly: mobile,
          sort,
          hideDone,
        }),
      );
    }
    return map;
  }, [state, sections, expanded, lingering, mobile, sort, hideDone]);

  // Roving tabindex: jedna zastávka Tab pro celý seznam.
  const flatIds = useMemo(() => {
    const ids = [];
    for (const section of sections) {
      if (section.collapsed) continue;
      const rows = rowsBySection.get(section._id);
      for (const row of rows.open) ids.push(row.task._id);
      if (doneOpen.has(section._id)) for (const row of rows.done) ids.push(row.task._id);
    }
    return ids;
  }, [sections, rowsBySection, doneOpen]);
  const [roving, setRoving] = useState(null);
  const tabbableId = flatIds.includes(roving) ? roving : (flatIds[0] ?? null);

  // Zmizí-li řádek s fokusem (dokončený úkol odplul do „Dokončené“, smazání), fokus se přesune na souseda.
  const previousFlat = useRef(flatIds);
  const lastFocused = useRef(null);
  useEffect(() => {
    const last = lastFocused.current;
    if (last && !flatIds.includes(last)) {
      const index = previousFlat.current.indexOf(last);
      const candidate = flatIds[Math.min(Math.max(index, 0), flatIds.length - 1)] ?? null;
      lastFocused.current = candidate;
      setRoving(candidate);
      const active = document.activeElement;
      if (candidate && (!active || active === document.body)) {
        requestAnimationFrame(() => focusRowById(candidate));
      }
    }
    previousFlat.current = flatIds;
  }, [flatIds]);

  // Nový projekt (D1): fokus na „Přidat úkol“ prvního oddílu.
  useEffect(() => {
    const sectionId = location.state?.focusAdd;
    if (!sectionId || readOnly) return;
    useViewStore.getState().startAdding(sectionId);
    navigate(location.pathname, { replace: true, state: null });
  }, [location.state, location.pathname, navigate, readOnly]);

  // Úkol otevřený v detailu zmizel (smazán, přesunut do jiného projektu): detail se zavře.
  useEffect(() => {
    if (taskId && !state.tasks.has(taskId)) navigate(`/p/${projectId}`, { replace: true });
  }, [taskId, state.tasks, projectId, navigate]);

  // ----- navigace do detailu -----
  const openTask = useCallback(
    (task) => {
      const switching = Boolean(taskId) && !mobile;
      navigate(`/p/${projectId}/u/${task._id}`, {
        replace: switching,
        state: switching ? location.state : { pushed: true },
      });
    },
    [navigate, projectId, taskId, mobile, location.state],
  );

  const closeDetail = useCallback(() => {
    const id = taskId;
    if (location.state?.pushed) navigate(-1);
    else navigate(`/p/${projectId}`, { replace: true });
    if (id) refocusLater(() => document.querySelector(`${ROW}[data-row-id="${id}"]`));
  }, [navigate, location.state, projectId, taskId]);

  // ----- dialogy a menu -----
  const [menu, setMenu] = useState(null);
  const anchorRef = useRef(null);
  const [moveTask, setMoveTask] = useState(null);
  const [renameSection, setRenameSection] = useState(null);
  const [deleteSectionTarget, setDeleteSectionTarget] = useState(null);
  const [renameProject, setRenameProject] = useState(false);
  const [deleteProject, setDeleteProject] = useState(false);
  const [quickAdd, setQuickAdd] = useState(false);
  const openShortcuts = useUiStore((s) => s.openShortcuts);

  const openMenu = useCallback((task, anchor) => {
    anchorRef.current = anchor;
    setMenu(task._id);
  }, []);
  const openMove = useCallback((task) => setMoveTask(task), []);

  const removeTask = useCallback(
    (task) => {
      actions.remove(task);
    },
    [actions],
  );

  const sectionActions = useMemo(
    () => ({
      rename: setRenameSection,
      remove(section) {
        const counts = deleteCounts(actions.state(), { sectionId: section._id });
        if (counts.tasks + counts.subtasks === 0) {
          run(
            'section.delete',
            { id: section._id },
            { message: t('project.toast.sectionDeleted') },
          );
        } else {
          setDeleteSectionTarget(section);
        }
      },
      move(section, direction) {
        const current = actions.state();
        const target = stepListTarget(sectionsOf(current, projectId), section._id, direction);
        if (target) run('section.move', target);
      },
      toggleCollapsed(section) {
        run('section.collapse', { id: section._id, collapsed: !section.collapsed });
      },
    }),
    [actions, run, projectId, t],
  );

  const projectCounts = useMemo(() => deleteCounts(state, { projectId }), [state, projectId]);
  const projectEmpty = projectCounts.tasks + projectCounts.subtasks === 0;

  const ctx = useMemo(
    () => ({
      projectId,
      readOnly,
      projectEmpty,
      mobile,
      today,
      sort,
      hideDone,
      selectedId: taskId,
      tabbableId,
      actions,
      lingering,
      openTask,
      openMenu,
      openMove,
      setRoving: (task) => {
        lastFocused.current = task._id;
        setRoving(task._id);
      },
      sectionActions,
    }),
    [
      projectId,
      readOnly,
      projectEmpty,
      mobile,
      today,
      sort,
      hideDone,
      taskId,
      tabbableId,
      actions,
      lingering,
      openTask,
      openMenu,
      openMove,
      sectionActions,
    ],
  );

  const newTask = useCallback(
    (sectionId) => {
      const current = actions.state();
      const all = sectionsOf(current, projectId);
      const id =
        sectionId ??
        (all.some((s) => s._id === lastSectionId) ? lastSectionId : (all[0]?._id ?? null));
      if (!id) return;
      const section = current.sections.get(id);
      if (section?.collapsed) run('section.collapse', { id, collapsed: false });
      useViewStore.getState().startAdding(id);
    },
    [actions, projectId, lastSectionId, run],
  );

  useProjectShortcuts({
    projectId,
    readOnly,
    detailOpen: Boolean(taskId),
    actions,
    getState: actions.state,
    run,
    closeDetail,
    openTask,
    openMove,
    newTask,
    setExpanded: useViewStore.getState().setExpanded,
    isExpanded: (id) => useViewStore.getState().expanded.has(id),
    requestDelete: removeTask,
    focusFirstRow: () => {
      const row =
        (tabbableId && document.querySelector(`${ROW}[data-row-id="${tabbableId}"]`)) || firstRow();
      row?.focus();
      return row;
    },
  });

  // ----- menu řádku (⋯, pravé tlačítko, dlouhý stisk) -----
  const menuTask = menu ? state.tasks.get(menu) : null;
  const rowMenuItems = menuTask
    ? [
        {
          id: 'indent',
          label: t('project.menu.indent'),
          icon: 'indent',
          disabled: !actions.canIndent(menuTask._id),
          onAction: () => actions.indent(menuTask._id),
        },
        {
          id: 'outdent',
          label: t('project.menu.outdent'),
          icon: 'outdent',
          disabled: !actions.canOutdent(menuTask._id),
          onAction: () => actions.outdent(menuTask._id),
        },
        {
          id: 'move',
          label: t('project.menu.move'),
          icon: 'move',
          onAction: () => setMoveTask(menuTask),
        },
        {
          id: 'delete',
          label: t('project.menu.delete'),
          icon: 'trash',
          danger: true,
          separatorBefore: true,
          onAction: () => removeTask(menuTask),
        },
      ]
    : [];

  const openFromLongPress = useCallback(
    (id) => {
      const row = document.querySelector(`${ROW}[data-row-id="${id}"]`);
      const task = state.tasks.get(id);
      if (row && task && !readOnly) openMenu(task, row);
    },
    [state.tasks, readOnly, openMenu],
  );

  // ----- menu projektu -----
  const exportItem = {
    id: 'export-csv',
    label: t('project.menu.exportCsv'),
    icon: 'download',
    separatorBefore: true,
    onAction: () => downloadFile(`/api/projects/${projectId}/export.csv`),
  };
  const projectItems = readOnly
    ? [
        {
          id: 'restore',
          label: t('project.menu.restore'),
          icon: 'restore',
          onAction: () =>
            run('project.restore', { id: projectId }, { message: t('project.toast.restored') }),
        },
        {
          id: 'delete',
          label: t('project.menu.deleteEllipsis'),
          icon: 'trash',
          danger: true,
          onAction: () => setDeleteProject(true),
        },
        exportItem,
        {
          id: 'keys',
          label: t('project.menu.keys'),
          icon: 'keyboard',
          onAction: openShortcuts,
        },
      ]
    : [
        {
          id: 'rename',
          label: t('project.menu.rename'),
          icon: 'edit',
          onAction: () => setRenameProject(true),
        },
        {
          id: 'section',
          label: t('project.addSection'),
          icon: 'plus',
          onAction: () => useViewStore.getState().setAddingSection(true),
        },
        {
          id: 'archive',
          label: t('project.menu.archive'),
          icon: 'archive',
          onAction: () => {
            run('project.archive', { id: projectId }, { message: t('project.toast.archived') });
            navigate('/');
          },
        },
        {
          id: 'delete',
          label: t('project.menu.deleteEllipsis'),
          icon: 'trash',
          danger: true,
          onAction: () => setDeleteProject(true),
        },
        exportItem,
        {
          id: 'keys',
          label: t('project.menu.keys'),
          icon: 'keyboard',
          onAction: openShortcuts,
        },
      ];

  const detailOverlay = Boolean(taskId) && !desktop;

  return (
    <ProjectContext.Provider value={ctx}>
      <div className={styles.layout}>
        <div className={styles.list} inert={detailOverlay || undefined}>
          <PageHeader
            title={project.name}
            crumb={<ProjectsCrumb />}
            titleExtra={readOnly ? <Badge tone="muted">{t('project.archivedBadge')}</Badge> : null}
            actions={
              <>
                {readOnly ? (
                  <Button
                    icon="restore"
                    onPress={() =>
                      run(
                        'project.restore',
                        { id: projectId },
                        { message: t('project.toast.restored') },
                      )
                    }
                  >
                    {t('project.restoreButton')}
                  </Button>
                ) : mobile ? null : (
                  <Button
                    icon="plus"
                    onPress={() => useViewStore.getState().setAddingSection(true)}
                  >
                    {t('project.sectionButton')}
                  </Button>
                )}
                <ViewOptionsMenu projectId={projectId} />
                <ActionMenu label={t('project.actions')} items={projectItems} />
              </>
            }
          />
          <main className={styles.body}>
            <div className={styles.narrow} data-tree-root="list">
              {projectEmpty && !readOnly ? (
                <div className={styles.e2}>
                  <EmptyState
                    icon="list"
                    title={t('project.empty.title')}
                    hint={t('project.empty.hint')}
                  >
                    {t('project.empty.body')}
                  </EmptyState>
                </div>
              ) : null}
              <ProjectDnd
                state={state}
                sectionIds={sectionIds}
                rowsBySection={rowsBySection}
                indentable={!mobile}
                onLongPress={openFromLongPress}
              >
                {sections.map((section, index) => (
                  <SectionCard
                    key={section._id}
                    section={section}
                    rows={rowsBySection.get(section._id)}
                    openCount={sectionOpenCount(state, section._id)}
                    index={index}
                    total={sections.length}
                  />
                ))}
              </ProjectDnd>
              {!readOnly ? (
                <div className={styles.addSection}>
                  <AddRow
                    label={t('project.addSection')}
                    ariaLabel={t('project.newSectionName')}
                    open={addingSection}
                    onOpen={() => useViewStore.getState().setAddingSection(true)}
                    onClose={() => useViewStore.getState().setAddingSection(false)}
                    onSubmit={({ title }) =>
                      run('section.create', { id: crypto.randomUUID(), projectId, name: title })
                    }
                  />
                </div>
              ) : null}
            </div>
          </main>
        </div>

        {taskId ? (
          <TaskDetail
            state={state}
            taskId={taskId}
            readOnly={readOnly}
            mobile={mobile}
            today={today}
            actions={actions}
            onClose={closeDetail}
            onOpenTask={openTask}
            onMove={openMove}
            onMenu={openMenu}
            onDelete={removeTask}
          />
        ) : null}
      </div>

      {!readOnly && mobile && !taskId ? (
        <Fab label={t('project.addTask')} onPress={() => setQuickAdd(true)} />
      ) : null}

      <AnchoredMenu
        anchorRef={anchorRef}
        open={Boolean(menuTask)}
        onClose={() => setMenu(null)}
        items={rowMenuItems}
        label={
          menuTask
            ? t('project.rowActions', { title: menuTask.title })
            : t('project.rowActionsGeneric')
        }
      />

      <MoveDialog
        task={moveTask}
        onClose={() => setMoveTask(null)}
        onMoved={(task, target) => {
          if (target._id !== projectId && taskId === task._id) closeDetail();
        }}
      />

      <QuickAdd
        open={quickAdd}
        onClose={() => setQuickAdd(false)}
        sections={sections}
        defaultSectionId={lastSectionId}
        onSection={(id) => useViewStore.setState({ lastSectionId: id })}
      />

      {renameSection ? (
        <NameDialog
          isOpen
          title={t('project.renameSection')}
          icon="edit"
          label={t('project.sectionName')}
          initial={renameSection.name}
          submitLabel={t('project.save')}
          onClose={() => setRenameSection(null)}
          onSubmit={(name) => run('section.rename', { id: renameSection._id, name })}
        />
      ) : null}

      <NameDialog
        isOpen={renameProject}
        title={t('project.renameProject')}
        icon="edit"
        label={t('project.projectName')}
        initial={project.name}
        submitLabel={t('project.save')}
        onClose={() => setRenameProject(false)}
        onSubmit={(name) => run('project.rename', { id: projectId, name })}
      />

      {deleteSectionTarget ? (
        <DeleteDialog
          isOpen
          kind="section"
          name={deleteSectionTarget.name}
          counts={deleteCounts(state, { sectionId: deleteSectionTarget._id })}
          onClose={() => setDeleteSectionTarget(null)}
          onConfirm={() =>
            run(
              'section.delete',
              { id: deleteSectionTarget._id },
              { message: t('project.toast.sectionDeleted') },
            )
          }
        />
      ) : null}

      <DeleteDialog
        isOpen={deleteProject}
        kind="project"
        name={project.name}
        counts={projectCounts}
        onClose={() => setDeleteProject(false)}
        onArchive={
          readOnly
            ? undefined
            : () => {
                run('project.archive', { id: projectId }, { message: t('project.toast.archived') });
                navigate('/');
              }
        }
        onConfirm={() => {
          run('project.delete', { id: projectId }, { message: t('project.toast.deleted') });
          navigate('/');
        }}
      />
    </ProjectContext.Provider>
  );
}
