import { Link } from 'react-router';
import { useToday } from '../../api/today.js';
import { count } from '../../format.js';
import { dueLabel } from '../../i18n/dates.js';
import { useLocale, useT } from '../../i18n/index.js';
import { Badge } from '../../ui/Badge.jsx';
import { Icon } from '../../ui/Icon.jsx';
import styles from './ProjectCard.module.css';

/**
 * Štítek v patičce karty: po termínu (⚠ warning + hodiny) > Dnes N (akcent + kalendář) > nejbližší termín.
 * @param {{ stats: any, today?: string }} props `today` bez hodnoty = dnešní místní datum
 */
export function DueBadge({ stats, today: shownToday }) {
  const t = useT();
  const currentDay = useToday();
  const today = shownToday ?? currentDay;
  const locale = useLocale();
  if (stats.overdue > 0) {
    return (
      <Badge tone="overdue">
        <Icon name="clock" />
        {t('projects.card.overdue', { count: stats.overdue })}
      </Badge>
    );
  }
  if (stats.dueToday > 0) {
    return (
      <Badge tone="today">
        <Icon name="cal" />
        {t('projects.card.dueToday', { count: stats.dueToday })}
      </Badge>
    );
  }
  if (stats.nearestDue) {
    const label = dueLabel(stats.nearestDue, today, locale);
    return (
      <Badge tone="muted">
        <Icon name="cal" />
        {label.text}
      </Badge>
    );
  }
  return null;
}

/** Karta projektu na S1: název, počty, průběh (progressbar s textovou hodnotou), hotovo, termín. */
export function ProjectCard({ project }) {
  const t = useT();
  const { stats } = project;
  const percent = stats.total ? Math.round((stats.done / stats.total) * 100) : 0;
  const doneText = t('projects.card.done', { done: stats.done, total: stats.total });
  return (
    <Link to={`/p/${project._id}`} className={styles.card}>
      <h2 className={styles.name}>{project.name}</h2>
      <div className={styles.stats}>
        {count('open', stats.open)} · {count('sections', stats.sections)}
      </div>
      <div
        className={styles.bar}
        role="progressbar"
        aria-label={t('projects.card.progress', { name: project.name })}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        aria-valuetext={doneText}
      >
        <i style={{ width: `${percent}%` }} />
      </div>
      <div className={styles.foot}>
        <span>{doneText}</span>
        <span className={styles.footBadge}>
          <DueBadge stats={stats} />
        </span>
      </div>
    </Link>
  );
}
