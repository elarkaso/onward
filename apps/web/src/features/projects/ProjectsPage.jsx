import { Link } from 'react-router';
import { useUiStore } from '../../app/uiStore.js';
import { LoadingMessage } from '../../app/LoadingMessage.jsx';
import { PageHeader } from '../../app/PageHeader.jsx';
import { useIsMobile } from '../../app/useMediaQuery.js';
import { useProjects } from '../../api/queries.js';
import { count, initial } from '../../format.js';
import { useT } from '../../i18n/index.js';
import { Button } from '../../ui/Button.jsx';
import { EmptyState } from '../../ui/EmptyState.jsx';
import { Fab } from '../../ui/Fab.jsx';
import { Icon } from '../../ui/Icon.jsx';
import { ProjectCard } from './ProjectCard.jsx';
import styles from './ProjectsPage.module.css';

/** Krátký popis pro mobilní seznam: „9 otevřených · 1 po termínu“. */
function mobileSubtitle(stats, t) {
  const parts = [count('open', stats.open)];
  if (stats.overdue > 0) parts.push(t('projects.mobile.overdue', { count: stats.overdue }));
  else if (stats.dueToday > 0) parts.push(t('projects.mobile.dueToday', { count: stats.dueToday }));
  return parts.join(' · ');
}

/** S1: všechny aktivní projekty. */
export function ProjectsPage() {
  const t = useT();
  const query = useProjects('active');
  const { data: projects, isPending, isError, refetch } = query;
  const openNewProject = useUiStore((s) => s.openNewProject);
  const mobile = useIsMobile();

  const openTasks = (projects ?? []).reduce((sum, p) => sum + p.stats.open, 0);

  let body;
  if (isPending) {
    body = (
      <LoadingMessage query={query} label={t('projects.page.loading')} className={styles.state} />
    );
  } else if (isError) {
    body = (
      <div className={styles.state} role="alert">
        <p>{t('projects.page.loadFailed')}</p>
        <Button onPress={() => refetch()}>{t('projects.page.retry')}</Button>
      </div>
    );
  } else if (projects.length === 0) {
    body = (
      <EmptyState
        icon="folder"
        title={t('projects.page.emptyTitle')}
        hint={t('projects.page.emptyHint')}
        action={
          <Button variant="primary" icon="plus" onPress={openNewProject}>
            {t('projects.page.emptyAction')}
          </Button>
        }
      >
        {t('projects.page.emptyText')}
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
                <small>{mobileSubtitle(project.stats, t)}</small>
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
              {t('projects.new')}
            </span>
          </button>
        </li>
      </ul>
    );
  }

  return (
    <>
      <PageHeader
        title={t('projects.page.title')}
        subtitle={
          projects
            ? t('projects.page.subtitle', {
                projects: count('activeProjects', projects.length),
                tasks: count('openTasks', openTasks),
              })
            : undefined
        }
        actions={
          mobile ? null : (
            <Button variant="primary" icon="plus" onPress={openNewProject}>
              {t('projects.new')}
            </Button>
          )
        }
      />
      <main className={styles.body}>{body}</main>
      {projects?.length ? <Fab label={t('projects.new')} onPress={openNewProject} /> : null}
    </>
  );
}
