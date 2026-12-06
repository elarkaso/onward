import {
  archivedSectionsOf,
  deleteCounts,
  doneSectionOf,
  localDateString,
  sectionsOf,
  stepListTarget,
} from '@onward/domain';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useMatch, useNavigate, useParams } from 'react-router';
import { ApiError } from '../../api/client.js';
import { useProject } from '../../api/queries.js';
import { useCommand } from '../../api/useCommand.js';
import { useT } from '../../i18n/index.js';
import { LoadingMessage } from '../../app/LoadingMessage.jsx';
import { NotFound } from '../../app/NotFound.jsx';
import { PageHeader, ProjectsCrumb } from '../../app/PageHeader.jsx';
import { useUiStore } from '../../app/uiStore.js';
import { useIsDesktop, useIsMobile } from '../../app/useMediaQuery.js';
import { Badge } from '../../ui/Badge.jsx';
import { Button } from '../../ui/Button.jsx';
import { Fab } from '../../ui/Fab.jsx';
import { ActionMenu } from '../../ui/Menu.jsx';
import { cx } from '../../ui/cx.js';
import { TaskDetail } from '../task-detail/TaskDetail.jsx';
import { downloadFile } from '../transfer/prepare.js';
import { ProjectBoard, ProjectList } from './ProjectBody.jsx';
import { ProjectContext } from './ProjectContext.js';
import { ProjectDialogs, useProjectDialogs } from './ProjectDialogs.jsx';
import styles from './ProjectPage.module.css';
import { sectionRows } from './model.js';
import { ROW, focusRowById, firstRow } from './rowDom.js';
import { useLingering } from './useLingering.js';
import { refocusLater, useProjectShortcuts } from './useProjectShortcuts.js';
import { useTaskActions } from './useTaskActions.js';
import { useViewStore } from './viewStore.js';
import { ViewOptionsMenu } from './ViewOptionsMenu.jsx';
import { useViewPrefs } from './viewPrefs.js';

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

/**
 * S2: stav, zkratky, hlavička, detail a dialogy projektu. Tělo stránky je seznam, nebo
 * nástěnka (N14, `project.view`); obě dostávají stejné řádky (`rowsBySection`) a kontext.
 */
function ProjectView({ projectId, state }) {
  const navigate = useNavigate();
  const location = useLocation();
  const run = useCommand();
  const t = useT();
  const actions = useTaskActions(projectId);
  const mobile = useIsMobile();
  const desktop = useIsDesktop();
  const dialogs = useProjectDialogs();

  const match = useMatch('/p/:projectId/u/:taskId');
  const taskId = match?.params.taskId ?? null;
  const project = state.projects.get(projectId);
  const readOnly = project.status === 'archived';
  /** @type {'board' | 'list'} */
  const layout = project.view === 'board' ? 'board' : 'list';
  const board = layout === 'board';
  const doneSectionId = doneSectionOf(state, projectId);
  const today = localDateString();

  const expanded = useViewStore((s) => s.expanded);
  const doneOpen = useViewStore((s) => s.doneOpen);
  const lastSectionId = useViewStore((s) => s.lastSectionId);
  const lingering = useLingering(state.tasks);
  const { sort, hideDone } = useViewPrefs(projectId);

  const sections = useMemo(() => sectionsOf(state, projectId), [state, projectId]);
  const sectionIds = useMemo(() => sections.map((s) => s._id), [sections]);
  const archivedCount = useMemo(
    () => archivedSectionsOf(state, projectId).length,
    [state, projectId],
  );

  const rowsBySection = useMemo(() => {
    const map = new Map();
    for (const section of sections) {
      map.set(
        section._id,
        sectionRows(state, section._id, {
          expanded,
          lingering,
          // Mobil a nástěnka: jen úkoly nejvyšší úrovně, pod-úkoly jako `n/m`.
          topLevelOnly: mobile || board,
          sort,
          hideDone,
          doneSection: section._id === doneSectionId,
        }),
      );
    }
    return map;
  }, [state, sections, expanded, lingering, mobile, board, sort, hideDone, doneSectionId]);

  // Roving tabindex: jedna zastávka Tab pro celý seznam (i nástěnku).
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

  const openShortcuts = useUiStore((s) => s.openShortcuts);
  const { openMenu, setMoveTask: openMove, setRenameSection, setDeleteSection } = dialogs;
  const removeTask = useCallback((task) => actions.remove(task), [actions]);

  const archiveProject = useCallback(() => {
    run('project.archive', { id: projectId }, { message: t('project.toast.archived') });
    navigate('/');
  }, [run, projectId, t, navigate]);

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
          setDeleteSection(section);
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
      // N16
      archive(section) {
        run(
          'section.archive',
          { id: section._id },
          { message: t('project.toast.sectionArchived', { name: section.name }) },
        );
      },
      setDone(section) {
        run(
          'project.doneSection',
          { id: projectId, sectionId: section?._id ?? null },
          {
            message: section
              ? t('project.toast.doneSectionSet', { name: section.name })
              : t('project.toast.doneSectionUnset'),
          },
        );
      },
    }),
    [actions, run, projectId, t, setRenameSection, setDeleteSection],
  );

  const projectCounts = useMemo(() => deleteCounts(state, { projectId }), [state, projectId]);
  const projectEmpty = projectCounts.tasks + projectCounts.subtasks === 0;

  const ctx = useMemo(
    () => ({
      projectId,
      readOnly,
      projectEmpty,
      mobile,
      layout,
      doneSectionId,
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
      layout,
      doneSectionId,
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
    board,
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
      /** @type {HTMLElement | null} */
      const tabbable = tabbableId
        ? document.querySelector(`${ROW}[data-row-id="${tabbableId}"]`)
        : null;
      const row = tabbable || firstRow();
      row?.focus();
      return row;
    },
  });

  const openFromLongPress = useCallback(
    (id) => {
      const row = document.querySelector(`${ROW}[data-row-id="${id}"]`);
      const task = state.tasks.get(id);
      if (row && task && !readOnly) openMenu(task, row);
    },
    [state.tasks, readOnly, openMenu],
  );

  // ----- menu projektu -----
  const restore = () =>
    run('project.restore', { id: projectId }, { message: t('project.toast.restored') });
  const common = [
    {
      id: 'export-csv',
      label: t('project.menu.exportCsv'),
      icon: 'download',
      separatorBefore: true,
      onAction: () => downloadFile(`/api/projects/${projectId}/export.csv`),
    },
    ...(archivedCount > 0
      ? [
          {
            id: 'archived-sections',
            label: t('project.menu.archivedSections', { count: archivedCount }),
            icon: 'archive',
            onAction: () => dialogs.setArchivedSections(true),
          },
        ]
      : []),
    { id: 'keys', label: t('project.menu.keys'), icon: 'keyboard', onAction: openShortcuts },
  ];
  const projectItems = readOnly
    ? [
        { id: 'restore', label: t('project.menu.restore'), icon: 'restore', onAction: restore },
        {
          id: 'delete',
          label: t('project.menu.deleteEllipsis'),
          icon: 'trash',
          danger: true,
          onAction: () => dialogs.setDeleteProject(true),
        },
        ...common,
      ]
    : [
        {
          id: 'rename',
          label: t('project.menu.rename'),
          icon: 'edit',
          onAction: () => dialogs.setRenameProject(true),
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
          onAction: archiveProject,
        },
        {
          id: 'delete',
          label: t('project.menu.deleteEllipsis'),
          icon: 'trash',
          danger: true,
          onAction: () => dialogs.setDeleteProject(true),
        },
        ...common,
      ];

  const detailOverlay = Boolean(taskId) && !desktop;
  const detailTask = taskId ? state.tasks.get(taskId) : null;
  // N16: úkol z archivovaného oddílu (otevřený z hledání) je jen pro čtení.
  const detailReadOnly = readOnly || Boolean(state.sections.get(detailTask?.sectionId)?.archivedAt);
  const Body = board ? ProjectBoard : ProjectList;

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
                  <Button icon="restore" onPress={restore}>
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
                <ViewOptionsMenu projectId={projectId} view={layout} />
                <ActionMenu label={t('project.actions')} items={projectItems} />
              </>
            }
          />
          <main className={cx(styles.body, board && styles.boardBody)}>
            <Body
              state={state}
              sections={sections}
              sectionIds={sectionIds}
              rowsBySection={rowsBySection}
              onLongPress={openFromLongPress}
            />
          </main>
        </div>

        {taskId ? (
          <TaskDetail
            state={state}
            taskId={taskId}
            readOnly={detailReadOnly}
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
        <Fab label={t('project.addTask')} onPress={() => dialogs.setQuickAdd(true)} />
      ) : null}

      <ProjectDialogs
        dialogs={dialogs}
        state={state}
        projectId={projectId}
        sections={sections}
        readOnly={readOnly}
        actions={actions}
        taskId={taskId}
        closeDetail={closeDetail}
        onArchiveProject={archiveProject}
      />
    </ProjectContext.Provider>
  );
}
