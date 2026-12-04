import { useState } from 'react';
import { Link } from 'react-router';
import { LoadingMessage } from '../../app/LoadingMessage.jsx';
import { PageHeader } from '../../app/PageHeader.jsx';
import { useProjects } from '../../api/queries.js';
import { useCommand } from '../../api/useCommand.js';
import { otevrenych, oddilu, plural } from '../../format.js';
import { Button } from '../../ui/Button.jsx';
import { DeleteDialog } from '../../ui/DeleteDialog.jsx';
import { EmptyState } from '../../ui/EmptyState.jsx';
import styles from './ArchivePage.module.css';

/** S4: archivované projekty (jen pro čtení), akce Obnovit a Smazat (do koše, N6). */
export function ArchivePage() {
  const query = useProjects('archived');
  const { data: projects, isPending } = query;
  const run = useCommand();
  const [deleting, setDeleting] = useState(null);

  return (
    <>
      <PageHeader
        title="Archiv"
        subtitle={
          projects
            ? `${projects.length} ${plural(projects.length, 'archivovaný projekt', 'archivované projekty', 'archivovaných projektů')}`
            : undefined
        }
      />
      <main className={styles.body}>
        {isPending ? (
          <LoadingMessage query={query} label="Načítání archivu…" />
        ) : projects.length === 0 ? (
          <EmptyState icon="archive" title="Archiv je prázdný">
            Archivované projekty se objeví tady. Zůstanou jen pro čtení a můžete je kdykoli obnovit.
          </EmptyState>
        ) : (
          <ul className={styles.list}>
            {projects.map((project) => (
              <li key={project._id} className={styles.row}>
                <Link to={`/p/${project._id}`} className={styles.info}>
                  <b className={styles.name}>{project.name}</b>
                  <small>
                    {otevrenych(project.stats.open)} · {oddilu(project.stats.sections)}
                  </small>
                </Link>
                <div className={styles.actions}>
                  <Button
                    icon="restore"
                    aria-label={`Obnovit projekt ${project.name}`}
                    onPress={() =>
                      run('project.restore', { id: project._id }, { message: 'Projekt obnoven' })
                    }
                  >
                    Obnovit
                  </Button>
                  <Button
                    variant="danger"
                    icon="trash"
                    aria-label={`Smazat projekt ${project.name}`}
                    onPress={() => setDeleting(project)}
                  >
                    Smazat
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
            run('project.delete', { id: deleting._id }, { message: 'Projekt smazán' })
          }
        />
      ) : null}
    </>
  );
}
