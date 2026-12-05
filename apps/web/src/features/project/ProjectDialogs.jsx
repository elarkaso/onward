import { archivedSectionsOf, deleteCounts, topLevelOf } from '@onward/domain';
import { useCallback, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useCommand } from '../../api/useCommand.js';
import { count } from '../../format.js';
import { useT } from '../../i18n/index.js';
import { Button } from '../../ui/Button.jsx';
import { DeleteDialog } from '../../ui/DeleteDialog.jsx';
import { AppDialog, DialogButtons } from '../../ui/Dialog.jsx';
import { EmptyState } from '../../ui/EmptyState.jsx';
import { AnchoredMenu } from '../../ui/Menu.jsx';
import { NameDialog } from '../../ui/NameDialog.jsx';
import { MoveDialog } from '../move-dialog/MoveDialog.jsx';
import styles from './ProjectDialogs.module.css';
import { QuickAdd } from './QuickAdd.jsx';
import { useViewStore } from './viewStore.js';

/**
 * Stav dialogů a menu obrazovky S2. Seznam i nástěnka (N14) je otevírají stejně,
 * liší se jen tělem stránky.
 */
export function useProjectDialogs() {
  const [menuTaskId, setMenuTaskId] = useState(null);
  const anchorRef = useRef(null);
  const [moveTask, setMoveTask] = useState(null);
  const [renameSection, setRenameSection] = useState(null);
  const [deleteSection, setDeleteSection] = useState(null);
  const [renameProject, setRenameProject] = useState(false);
  const [deleteProject, setDeleteProject] = useState(false);
  const [quickAdd, setQuickAdd] = useState(false);
  const [archivedSections, setArchivedSections] = useState(false);

  const openMenu = useCallback((task, anchor) => {
    anchorRef.current = anchor;
    setMenuTaskId(task._id);
  }, []);

  return useMemo(
    () => ({
      menuTaskId,
      anchorRef,
      moveTask,
      renameSection,
      deleteSection,
      renameProject,
      deleteProject,
      quickAdd,
      archivedSections,
      openMenu,
      closeMenu: () => setMenuTaskId(null),
      setMoveTask,
      setRenameSection,
      setDeleteSection,
      setRenameProject,
      setDeleteProject,
      setQuickAdd,
      setArchivedSections,
    }),
    [
      menuTaskId,
      moveTask,
      renameSection,
      deleteSection,
      renameProject,
      deleteProject,
      quickAdd,
      archivedSections,
      openMenu,
    ],
  );
}

/**
 * Dialogy a menu S2: menu řádku, přesun (D3), rychlé přidání (mobil), přejmenování a smazání
 * oddílu i projektu, N16 archivované oddíly.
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
  const navigate = useNavigate();
  const lastSectionId = useViewStore((s) => s.lastSectionId);
  const project = state.projects.get(projectId);
  const projectCounts = deleteCounts(state, { projectId });

  const menuTask = dialogs.menuTaskId ? state.tasks.get(dialogs.menuTaskId) : null;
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

      <MoveDialog
        task={dialogs.moveTask}
        onClose={() => dialogs.setMoveTask(null)}
        onMoved={(task, target) => {
          if (target._id !== projectId && taskId === task._id) closeDetail();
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

/**
 * N16: archivované oddíly projektu s počtem úkolů a obnovením. Úkoly v nich jsou jen pro čtení;
 * najde je hledání (otevřou se v detailu bez úprav).
 */
function ArchivedSectionsDialog({ isOpen, onClose, state, projectId, readOnly }) {
  const t = useT();
  const run = useCommand();
  const archived = archivedSectionsOf(state, projectId);

  return (
    <AppDialog
      isOpen={isOpen}
      onOpenChange={(next) => !next && onClose()}
      title={t('project.archivedSections.title')}
      icon="archive"
      sheet
    >
      {({ close }) => (
        <div className={styles.archived}>
          {archived.length === 0 ? (
            <EmptyState compact title={t('project.archivedSections.empty')} />
          ) : (
            <ul className={styles.archivedList}>
              {archived.map((section) => (
                <li key={section._id} className={styles.archivedItem}>
                  <span className={styles.archivedName}>{section.name}</span>
                  <span className={styles.archivedCount}>
                    {count('tasks', topLevelOf(state, section._id).length)}
                  </span>
                  {!readOnly ? (
                    <Button
                      icon="restore"
                      aria-label={t('project.archivedSections.restoreLabel', {
                        name: section.name,
                      })}
                      onPress={() =>
                        run(
                          'section.restore',
                          { id: section._id },
                          { message: t('project.toast.sectionRestored', { name: section.name }) },
                        )
                      }
                    >
                      {t('project.archivedSections.restore')}
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
          <p className={styles.archivedHint}>{t('project.archivedSections.hint')}</p>
          <DialogButtons>
            <Button variant="secondary" onPress={close}>
              {t('project.archivedSections.close')}
            </Button>
          </DialogButtons>
        </div>
      )}
    </AppDialog>
  );
}
