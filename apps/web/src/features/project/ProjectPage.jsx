import { useParams } from 'react-router';
import { ApiError } from '../../api/client.js';
import { useProject } from '../../api/queries.js';
import { LoadingMessage } from '../../app/LoadingMessage.jsx';
import { NotFound } from '../../app/NotFound.jsx';
import { PageHeader, ProjectsCrumb } from '../../app/PageHeader.jsx';
import { useT } from '../../i18n/index.js';
import { Badge } from '../../ui/Badge.jsx';
import { Button } from '../../ui/Button.jsx';
import { Fab } from '../../ui/Fab.jsx';
import { ActionMenu } from '../../ui/Menu.jsx';
import { cx } from '../../ui/cx.js';
import { TaskDetail } from '../task-detail/TaskDetail.jsx';
import { ProjectBoard, ProjectList } from './ProjectBody.jsx';
import { ProjectContext } from './ProjectContext.js';
import { ProjectDialogs } from './ProjectDialogs.jsx';
import styles from './ProjectPage.module.css';
import { useProjectView } from './useProjectView.js';
import { ViewOptionsMenu } from './ViewOptionsMenu.jsx';
import { SelectionAnnouncer } from './SelectionAnnouncer.jsx';
import { SelectionBar } from './SelectionBar.jsx';
import { useSelectionStore } from './selection.js';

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

/** Seznam i nástěnka sdílejí řádky, dialogy a kontext projektu. */
function ProjectView({ projectId, state }) {
  const t = useT();
  const {
    ctx,
    project,
    sections,
    sectionIds,
    rowsBySection,
    dialogs,
    menu,
    detail,
    onArchiveProject,
    onLongPress,
    selection,
  } = useProjectView(projectId, state);
  const selectionActive = useSelectionStore((s) => s.ids.size > 0 || s.selecting);
  const {
    readOnly,
    mobile,
    layout,
    today,
    selectedId: taskId,
    actions,
    openTask,
    openMove,
    openMenu,
  } = ctx;
  const board = layout === 'board';
  const Body = board ? ProjectBoard : ProjectList;

  return (
    <ProjectContext.Provider value={ctx}>
      <div className={styles.layout}>
        <div className={styles.list} inert={detail.overlay || undefined}>
          <PageHeader
            title={project.name}
            crumb={<ProjectsCrumb />}
            titleExtra={readOnly ? <Badge tone="muted">{t('project.archivedBadge')}</Badge> : null}
            actions={
              <>
                {readOnly ? (
                  <Button icon="restore" onPress={menu.restore}>
                    {t('project.restoreButton')}
                  </Button>
                ) : mobile ? null : (
                  <Button icon="plus" onPress={menu.addSection}>
                    {t('project.sectionButton')}
                  </Button>
                )}
                <ViewOptionsMenu projectId={projectId} view={layout} />
                <ActionMenu label={t('project.actions')} items={menu.items} />
              </>
            }
          />
          {!readOnly ? (
            <SelectionBar
              state={state}
              order={selection.order}
              today={today}
              onMove={selection.onMove}
              onDone={selection.onDone}
            />
          ) : null}
          <SelectionAnnouncer />
          <main className={cx(styles.body, board && styles.boardBody)}>
            <Body
              state={state}
              sections={sections}
              sectionIds={sectionIds}
              rowsBySection={rowsBySection}
              onLongPress={onLongPress}
            />
          </main>
        </div>

        {taskId ? (
          <TaskDetail
            state={state}
            taskId={taskId}
            readOnly={detail.readOnly}
            mobile={mobile}
            today={today}
            actions={actions}
            onClose={detail.close}
            onOpenTask={openTask}
            onMove={openMove}
            onMenu={openMenu}
            onDelete={detail.remove}
          />
        ) : null}
      </div>

      {!readOnly && mobile && !taskId && !selectionActive ? (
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
        closeDetail={detail.close}
        onArchiveProject={onArchiveProject}
      />
    </ProjectContext.Provider>
  );
}
