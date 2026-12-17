import { deleteCounts, doneSectionOf, sectionsOf, stepListTarget } from '@onward/domain';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useLocation, useMatch, useNavigate } from 'react-router';
import { useToday } from '../../api/today.js';
import { useCommand } from '../../api/useCommand.js';
import { useUiStore } from '../../app/uiStore.js';
import { useIsDesktop, useIsMobile } from '../../app/useMediaQuery.js';
import { useT } from '../../i18n/index.js';
import { downloadFile } from '../transfer/prepare.js';
import { showToast } from '../undo/store.js';
import { useProjectDialogs } from './ProjectDialogs.jsx';
import { revealSection } from './revealSection.js';
import { ROW, firstRow } from './rowDom.js';
import { useSelectionStore } from './selection.js';
import { useBulkActions } from './useBulkActions.js';
import { useProjectRows } from './useProjectRows.js';
import { refocusLater, useProjectShortcuts } from './useProjectShortcuts.js';
import { useTaskActions } from './useTaskActions.js';
import { useViewPrefs } from './viewPrefs.js';
import { useViewStore } from './viewStore.js';

/** @param {string} projectId @param {ReturnType<typeof import('@onward/domain').createState>} state */
export function useProjectView(projectId, state) {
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
  const today = useToday();

  const lastSectionId = useViewStore((s) => s.lastSectionId);
  const { sort, hideDone } = useViewPrefs(projectId);

  const {
    sections,
    sectionIds,
    archivedCount,
    rowsBySection,
    lingering,
    flatIds,
    tabbableId,
    setRovingTask,
  } = useProjectRows(state, projectId, { board, mobile, doneSectionId, sort, hideDone });
  const bulk = useBulkActions();

  // ----- F4: výběr více úkolů -----
  // Pořadí viditelných řádků pro rozsah (Shift) a řazení vybraných; čtou ho i zastaralé closure.
  const order = useRef(flatIds);
  const getOrder = useCallback(() => order.current, []);
  // Ve výběru zůstanou jen viditelné řádky (dokončené odplulé, smazané, sbalený oddíl).
  useEffect(() => {
    order.current = flatIds;
    useSelectionStore.getState().keepOnly(flatIds);
  }, [flatIds]);
  // Výběr patří projektu: odchodem z něj (i archivací) zmizí.
  useEffect(() => () => useSelectionStore.getState().clear(), []);
  useEffect(() => {
    if (readOnly) useSelectionStore.getState().clear();
  }, [readOnly]);
  const addSection = () => useViewStore.getState().setAddingSection(true);

  // Nový projekt (D1): fokus na „Přidat úkol“ prvního oddílu.
  useEffect(() => {
    const sectionId = location.state?.focusAdd;
    if (!sectionId || readOnly) return;
    useViewStore.getState().startAdding(sectionId);
    navigate(location.pathname, { replace: true, state: null });
  }, [location.state, location.pathname, navigate, readOnly]);

  // N25: rozpracovaná úprava názvu v řádku nepřežije odchod z projektu.
  useEffect(() => () => useViewStore.getState().setRenaming(null), []);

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

  /**
   * Klik na řádek: Ctrl / Cmd přidá nebo odebere úkol z výběru, Shift vybere rozsah od kotvy,
   * v režimu výběru (dotyk) klepnutí vybírá. Jinak se otevře detail a výběr se zruší.
   */
  const clickRow = useCallback(
    (task, event) => {
      const selection = useSelectionStore.getState();
      if (!readOnly && event?.shiftKey) {
        // Shift + klik jinak v prohlížeči označí text mezi kliky.
        window.getSelection()?.removeAllRanges();
        selection.selectRange(order.current, task._id);
        return;
      }
      if (!readOnly && (event?.ctrlKey || event?.metaKey || selection.selecting)) {
        selection.toggle(task._id);
        return;
      }
      if (selection.ids.size) selection.clear();
      openTask(task);
    },
    [readOnly, openTask],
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
      clickRow,
      openMenu,
      openMove,
      setRoving: setRovingTask,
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
      clickRow,
      openMenu,
      openMove,
      setRovingTask,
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

  // N17: paleta příkazů otevřela tento projekt na oddílu (posun a fokus) nebo v něm s novým úkolem.
  const handledReveal = useRef(/** @type {string | null} */ (null));
  useEffect(() => {
    const reveal = location.state?.reveal;
    if (!reveal || handledReveal.current === location.key) return;
    handledReveal.current = location.key;
    navigate(location.pathname, { replace: true, state: null });
    const section = state.sections.get(reveal.sectionId);
    if (!section || section.archivedAt || section.projectId !== projectId) {
      showToast({ message: t('palette.sectionGone'), tone: 'error' });
      return;
    }
    const adding = reveal.add && !readOnly && reveal.sectionId !== doneSectionId;
    revealSection(reveal.sectionId, { board, focus: !adding });
    if (adding) newTask(reveal.sectionId);
  }, [location, navigate, state.sections, projectId, readOnly, doneSectionId, board, newTask, t]);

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
    startRename: (id) => useViewStore.getState().setRenaming(id),
    openDue: dialogs.openDue,
    getOrder,
    bulk,
    openMoveSelection: dialogs.setMoveIds,
    openDueSelection: dialogs.openDueSelection,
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
          onAction: addSection,
        },
        {
          // F4: režim výběru (dotyk; myší jde i Ctrl / Shift + klik).
          id: 'select',
          label: t('bulk.selectTasks'),
          icon: 'check',
          onAction: () => useSelectionStore.getState().startSelecting(),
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

  /** Po akci z lišty výběru, která lištu skryje: fokus zpět na řádek seznamu. */
  const focusList = () =>
    refocusLater(
      () =>
        (tabbableId && document.querySelector(`${ROW}[data-row-id="${tabbableId}"]`)) || firstRow(),
    );

  return {
    ctx,
    project,
    selection: {
      order: flatIds,
      onMove: dialogs.setMoveIds,
      onDone: focusList,
    },
    sections,
    sectionIds,
    rowsBySection,
    dialogs,
    menu: { items: projectItems, restore, addSection },
    detail: {
      overlay: detailOverlay,
      readOnly: detailReadOnly,
      close: closeDetail,
      remove: removeTask,
    },
    onArchiveProject: archiveProject,
    onLongPress: openFromLongPress,
  };
}
