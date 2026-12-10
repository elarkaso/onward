import { deleteCounts } from '@onward/domain';
import { useCallback, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useToday } from '../../api/today.js';
import { useCommand } from '../../api/useCommand.js';
import { count } from '../../format.js';
import { useT } from '../../i18n/index.js';
import { DeleteDialog } from '../../ui/DeleteDialog.jsx';
import { AnchoredMenu } from '../../ui/Menu.jsx';
import { NameDialog } from '../../ui/NameDialog.jsx';
import { MoveDialog } from '../move-dialog/MoveDialog.jsx';
import { DueMenu } from '../views/DueMenu.jsx';
import { ArchivedSectionsDialog } from './ArchivedSectionsDialog.jsx';
import { QuickAdd } from './QuickAdd.jsx';
import { useSelectionStore } from './selection.js';
import { useBulkActions } from './useBulkActions.js';
import { useViewStore } from './viewStore.js';

/**
 * Stav dialogů a menu obrazovky S2. Seznam i nástěnka (N14) je otevírají stejně,
 * liší se jen tělem stránky.
 */
export function useProjectDialogs() {
  const [menuTaskId, setMenuTaskId] = useState(null);
  const anchorRef = useRef(null);
  // F4: přesouvané úkoly (jeden z menu / klávesy M, nebo vybrané) jako id; dokumenty z aktuálního stavu.
  const [moveIds, setMoveIds] = useState(/** @type {string[] | null} */ (null));
  const [renameSection, setRenameSection] = useState(null);
  const [deleteSection, setDeleteSection] = useState(null);
  const [renameProject, setRenameProject] = useState(false);
  const [deleteProject, setDeleteProject] = useState(false);
  const [quickAdd, setQuickAdd] = useState(false);
  const [archivedSections, setArchivedSections] = useState(false);
  // N26: nabídka rychlého termínu ukotvená na řádku (zkratka D).
  const [dueTaskId, setDueTaskId] = useState(null);
  // F4: nabídka termínu pro vybrané úkoly (zkratka D při výběru).
  const [dueIds, setDueIds] = useState(/** @type {string[] | null} */ (null));
  const dueAnchorRef = useRef(null);

  const openMenu = useCallback((task, anchor) => {
    anchorRef.current = anchor;
    setMenuTaskId(task._id);
  }, []);

  const openDue = useCallback((task, anchor) => {
    dueAnchorRef.current = anchor;
    setDueIds(null);
    setDueTaskId(task._id);
  }, []);

  const openDueSelection = useCallback((ids, anchor) => {
    dueAnchorRef.current = anchor;
    setDueTaskId(null);
    setDueIds(ids);
  }, []);

  const setMoveTask = useCallback((task) => setMoveIds(task ? [task._id] : null), []);

  return useMemo(
    () => ({
      menuTaskId,
      anchorRef,
      moveIds,
      renameSection,
      deleteSection,
      renameProject,
      deleteProject,
      quickAdd,
      archivedSections,
      dueTaskId,
      dueIds,
      dueAnchorRef,
      openMenu,
      openDue,
      openDueSelection,
      closeMenu: () => setMenuTaskId(null),
      closeDue: () => {
        setDueTaskId(null);
        setDueIds(null);
      },
      setMoveTask,
      setMoveIds,
      setRenameSection,
      setDeleteSection,
      setRenameProject,
      setDeleteProject,
      setQuickAdd,
      setArchivedSections,
    }),
    [
      menuTaskId,
      moveIds,
      renameSection,
      deleteSection,
      renameProject,
      deleteProject,
      quickAdd,
      archivedSections,
      dueTaskId,
      dueIds,
      openMenu,
      openDue,
      openDueSelection,
      setMoveTask,
    ],
  );
}

/**
 * Dialogy a menu S2: menu řádku, přesun (D3), rychlé přidání (mobil), přejmenování a smazání
 * oddílu i projektu, N16 archivované oddíly, N26 nabídka rychlého termínu.
 * @param {{ dialogs: ReturnType<typeof useProjectDialogs>, state: any, projectId: string,
 *   sections: any[], readOnly: boolean, actions: any, taskId: string | null,
 *   closeDetail: () => void, onArchiveProject: () => void }} props
 */
export function ProjectDialogs({
  dialogs,
  state,
  projectId,
  sections,
  readOnly,
  actions,
  taskId,
  closeDetail,
  onArchiveProject,
}) {
  const t = useT();
  const run = useCommand();
  const bulk = useBulkActions();
  const navigate = useNavigate();
  const lastSectionId = useViewStore((s) => s.lastSectionId);
  const today = useToday();
  const project = state.projects.get(projectId);
  const projectCounts = deleteCounts(state, { projectId });

  const menuTask = dialogs.menuTaskId ? state.tasks.get(dialogs.menuTaskId) : null;
  const dueTask = dialogs.dueTaskId ? state.tasks.get(dialogs.dueTaskId) : null;
  const dueTasks = (dialogs.dueIds ?? []).map((id) => state.tasks.get(id)).filter(Boolean);
  const moveTasks = (dialogs.moveIds ?? []).map((id) => state.tasks.get(id)).filter(Boolean);
  const rowMenuItems = menuTask
    ? [
        {
          id: 'rename',
          label: t('project.menu.rename'),
          icon: 'edit',
          // N25: až po zavření menu, které jinak vrátí fokus na řádek a pole by se hned zavřelo.
          onAction: () => {
            const id = menuTask._id;
            requestAnimationFrame(() =>
              requestAnimationFrame(() => useViewStore.getState().setRenaming(id)),
            );
          },
        },
        {
          // F4: režim výběru s tímto úkolem (dotyk: dlouhý stisk → Vybrat).
          id: 'select',
          label: t('bulk.select'),
          icon: 'check',
          onAction: () => useSelectionStore.getState().startSelecting(menuTask._id),
        },
        {
          id: 'duplicate',
          label: t('project.menu.duplicate'),
          icon: 'copy',
          onAction: () => actions.duplicate(menuTask),
        },
        {
          id: 'indent',
          label: t('project.menu.indent'),
          icon: 'indent',
          disabled: !actions.canIndent(menuTask._id),
          separatorBefore: true,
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
          onAction: () => dialogs.setMoveTask(menuTask),
        },
        {
          id: 'delete',
          label: t('project.menu.delete'),
          icon: 'trash',
          danger: true,
          separatorBefore: true,
          onAction: () => actions.remove(menuTask),
        },
      ]
    : [];

  return (
    <>
      <AnchoredMenu
        anchorRef={dialogs.anchorRef}
        open={Boolean(menuTask)}
        onClose={dialogs.closeMenu}
        items={rowMenuItems}
        label={
          menuTask
            ? t('project.rowActions', { title: menuTask.title })
            : t('project.rowActionsGeneric')
        }
      />

      {dueTask ? (
        <DueMenu
          task={dueTask}
          today={today}
          anchorRef={dialogs.dueAnchorRef}
          open
          onClose={dialogs.closeDue}
          onChange={(due, message) => actions.setDue(dueTask, due, message)}
        />
      ) : null}

      {dueTasks.length ? (
        <DueMenu
          task={{
            title: count('tasks', dueTasks.length),
            due: new Set(dueTasks.map((task) => task.due)).size === 1 ? dueTasks[0].due : undefined,
          }}
          today={today}
          anchorRef={dialogs.dueAnchorRef}
          open
          onClose={dialogs.closeDue}
          onChange={(due, message) =>
            bulk.setDue(
              dueTasks.map((task) => task._id),
              due,
              message,
            )
          }
        />
      ) : null}

      <MoveDialog
        tasks={moveTasks.length ? moveTasks : null}
        onClose={() => dialogs.setMoveIds(null)}
        onMoved={(moved, target) => {
          if (target._id !== projectId && moved.some((task) => task._id === taskId)) closeDetail();
        }}
      />

      <QuickAdd
        open={dialogs.quickAdd}
        onClose={() => dialogs.setQuickAdd(false)}
        sections={sections}
        defaultSectionId={lastSectionId}
        onSection={(id) => useViewStore.setState({ lastSectionId: id })}
      />

      {dialogs.renameSection ? (
        <NameDialog
          isOpen
          title={t('project.renameSection')}
          icon="edit"
          label={t('project.sectionName')}
          initial={dialogs.renameSection.name}
          submitLabel={t('project.save')}
          onClose={() => dialogs.setRenameSection(null)}
          onSubmit={(name) => run('section.rename', { id: dialogs.renameSection._id, name })}
        />
      ) : null}

      <NameDialog
        isOpen={dialogs.renameProject}
        title={t('project.renameProject')}
        icon="edit"
        label={t('project.projectName')}
        initial={project.name}
        submitLabel={t('project.save')}
        onClose={() => dialogs.setRenameProject(false)}
        onSubmit={(name) => run('project.rename', { id: projectId, name })}
      />

      {dialogs.deleteSection ? (
        <DeleteDialog
          isOpen
          kind="section"
          name={dialogs.deleteSection.name}
          counts={deleteCounts(state, { sectionId: dialogs.deleteSection._id })}
          onClose={() => dialogs.setDeleteSection(null)}
          onConfirm={() =>
            run(
              'section.delete',
              { id: dialogs.deleteSection._id },
              { message: t('project.toast.sectionDeleted') },
            )
          }
        />
      ) : null}

      <DeleteDialog
        isOpen={dialogs.deleteProject}
        kind="project"
        name={project.name}
        counts={projectCounts}
        onClose={() => dialogs.setDeleteProject(false)}
        onArchive={readOnly ? undefined : onArchiveProject}
        onConfirm={() => {
          run('project.delete', { id: projectId }, { message: t('project.toast.deleted') });
          navigate('/');
        }}
      />

      <ArchivedSectionsDialog
        isOpen={dialogs.archivedSections}
        onClose={() => dialogs.setArchivedSections(false)}
        state={state}
        projectId={projectId}
        readOnly={readOnly}
      />
    </>
  );
}
