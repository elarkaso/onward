import { Link } from 'react-router';
import { useUiStore } from '../../app/uiStore.js';
import { LoadingMessage } from '../../app/LoadingMessage.jsx';
import { PageHeader } from '../../app/PageHeader.jsx';
import { useIsMobile } from '../../app/useMediaQuery.js';
import { useProjects } from '../../api/queries.js';
import { aktivnich, otevrenychUkolu, plural, initial, otevrenych } from '../../format.js';
import { Button } from '../../ui/Button.jsx';
import { EmptyState } from '../../ui/EmptyState.jsx';
import { Fab } from '../../ui/Fab.jsx';
import { Icon } from '../../ui/Icon.jsx';
import { ProjectCard } from './ProjectCard.jsx';
import styles from './ProjectsPage.module.css';

/** Krátký popis pro mobilní seznam: „9 otevřených · 1 po termínu“. */
function mobileSubtitle(stats) {
  const parts = [otevrenych(stats.open)];
  if (stats.overdue > 0) parts.push(`${stats.overdue} po termínu`);
  else if (stats.dueToday > 0) parts.push(`${stats.dueToday} dnes`);
  return parts.join(' · ');
}

/** S1: všechny aktivní projekty. */
export function ProjectsPage() {
  const query = useProjects('active');
  const { data: projects, isPending, isError, refetch } = query;
  const openNewProject = useUiStore((s) => s.openNewProject);
  const mobile = useIsMobile();

  const openTasks = (projects ?? []).reduce((sum, p) => sum + p.stats.open, 0);

  let body;
  if (isPending) {
    body = <LoadingMessage query={query} label="Načítání projektů…" className={styles.state} />;
  } else if (isError) {
    body = (
      <div className={styles.state} role="alert">
        <p>Projekty se nepodařilo načíst. Zkontrolujte připojení a zkuste to znovu.</p>
        <Button onPress={() => refetch()}>Zkusit znovu</Button>
      </div>
    );
  } else if (projects.length === 0) {
    body = (
      <EmptyState
        icon="folder"
        title="Zatím žádný projekt"
        hint="nebo stiskněte P"
        action={
          <Button variant="primary" icon="plus" onPress={openNewProject}>
            Vytvořit první projekt
          </Button>
        }
      >
        Projekt sdruží související úkoly. Začněte třeba „Osobní“ nebo „Práce“.
      </EmptyState>
    );
  } else if (mobile) {
    body = (
      <ul className={styles.plist}>
        {projects.map((project) => (
          <li key={project._id}>
            <Link to={`/p/${project._id}`} className={styles.prow}>
              <span className={styles.avatar} aria-hidden="true">
                {initial(project.name)}
              </span>
              <span className={styles.tx}>
                <b>{project.name}</b>
                <small>{mobileSubtitle(project.stats)}</small>
              </span>
              <Icon name="chev-r" className={styles.chev} />
            </Link>
          </li>
        ))}
      </ul>
    );
  } else {
    body = (
      <ul className={styles.grid}>
        {projects.map((project) => (
          <li key={project._id} className={styles.cell}>
            <ProjectCard project={project} />
          </li>
        ))}
        <li className={styles.cell}>
          <button type="button" className={styles.newCard} onClick={openNewProject}>
            <span>
              <Icon name="plus" />
              Nový projekt
            </span>
          </button>
        </li>
      </ul>
    );
  }

  return (
    <>
      <PageHeader
        title="Projekty"
        subtitle={
          projects
            ? `${aktivnich(projects.length)} ${plural(projects.length, 'projekt', 'projekty', 'projektů')} · ${otevrenychUkolu(openTasks)}`
            : undefined
        }
        actions={
          mobile ? null : (
            <Button variant="primary" icon="plus" onPress={openNewProject}>
              Nový projekt
            </Button>
          )
        }
      />
      <main className={styles.body}>{body}</main>
      {projects?.length ? <Fab label="Nový projekt" onPress={openNewProject} /> : null}
    </>
  );
}
