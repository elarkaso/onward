import { useState } from 'react';
import { Link } from 'react-router';
import { LoadingMessage } from '../../app/LoadingMessage.jsx';
import { PageHeader } from '../../app/PageHeader.jsx';
import { useProjects } from '../../api/queries.js';
import { useCommand } from '../../api/useCommand.js';
import { useT } from '../../i18n/index.js';
import { count } from '../../format.js';
import { Button } from '../../ui/Button.jsx';
import { DeleteDialog } from '../../ui/DeleteDialog.jsx';
import { EmptyState } from '../../ui/EmptyState.jsx';
import styles from './ArchivePage.module.css';

/** S4: archivované projekty (jen pro čtení), akce Obnovit a Smazat (do koše, N6). */
export function ArchivePage() {
  const t = useT();
  const query = useProjects('archived');
  const { data: projects, isPending } = query;
  const run = useCommand();
  const [deleting, setDeleting] = useState(null);

  return (
    <>
      <PageHeader
        title={t('projects.archive.title')}
        subtitle={projects ? t('projects.archive.count', { count: projects.length }) : undefined}
      />
      <main className={styles.body}>
        {isPending ? (
          <LoadingMessage query={query} label={t('projects.archive.loading')} />
        ) : projects.length === 0 ? (
          <EmptyState icon="archive" title={t('projects.archive.emptyTitle')}>
            {t('projects.archive.emptyText')}
          </EmptyState>
        ) : (
          <ul className={styles.list}>
            {projects.map((project) => (
              <li key={project._id} className={styles.row}>
                <Link to={`/p/${project._id}`} className={styles.info}>
                  <b className={styles.name}>{project.name}</b>
                  <small>
                    {count('open', project.stats.open)} ·{' '}
                    {count('sections', project.stats.sections)}
                  </small>
                </Link>
                <div className={styles.actions}>
                  <Button
                    icon="restore"
                    aria-label={t('projects.archive.restoreLabel', { name: project.name })}
                    onPress={() =>
                      run(
                        'project.restore',
                        { id: project._id },
                        { message: t('projects.archive.restored') },
                      )
                    }
                  >
                    {t('projects.archive.restore')}
                  </Button>
                  <Button
                    variant="danger"
                    icon="trash"
                    aria-label={t('projects.archive.deleteLabel', { name: project.name })}
                    onPress={() => setDeleting(project)}
                  >
                    {t('projects.archive.delete')}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </main>
      {deleting ? (
        <DeleteDialog
          isOpen
          kind="project"
          name={deleting.name}
          counts={{
            sections: deleting.stats.sections,
            tasks: deleting.stats.allTasks,
            subtasks: 0,
          }}
          onClose={() => setDeleting(null)}
          onConfirm={() =>
            run('project.delete', { id: deleting._id }, { message: t('projects.archive.deleted') })
          }
        />
      ) : null}
    </>
  );
}
