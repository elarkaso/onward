import { dueLabel, localDateString } from '@onward/domain';
import { Link } from 'react-router';
import { otevrenych, oddilu } from '../../format.js';
import { Badge } from '../../ui/Badge.jsx';
import { Icon } from '../../ui/Icon.jsx';
import styles from './ProjectCard.module.css';

/** Štítek v patičce karty: po termínu (⚠ warning + hodiny) > Dnes N (akcent + kalendář) > nejbližší termín. */
export function DueBadge({ stats, today = localDateString() }) {
  if (stats.overdue > 0) {
    return (
      <Badge tone="overdue">
        <Icon name="clock" />
        {stats.overdue} po termínu
      </Badge>
    );
  }
  if (stats.dueToday > 0) {
    return (
      <Badge tone="today">
        <Icon name="cal" />
        Dnes {stats.dueToday}
      </Badge>
    );
  }
  if (stats.nearestDue) {
    const label = dueLabel(stats.nearestDue, today);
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
  const { stats } = project;
  const percent = stats.total ? Math.round((stats.done / stats.total) * 100) : 0;
  const doneText = `${stats.done} z ${stats.total} hotovo`;
  return (
    <Link to={`/p/${project._id}`} className={styles.card}>
      <h2 className={styles.name}>{project.name}</h2>
      <div className={styles.stats}>
        {otevrenych(stats.open)} · {oddilu(stats.sections)}
      </div>
      <div
        className={styles.bar}
        role="progressbar"
        aria-label={`Průběh projektu ${project.name}`}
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
