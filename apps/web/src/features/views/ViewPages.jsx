import { Label, Radio, RadioGroup } from 'react-aria-components';
import { Link, useParams } from 'react-router';
import { useLabelView, usePlan, useView } from '../../api/queries.js';
import { useToday } from '../../api/today.js';
import { LoadingMessage } from '../../app/LoadingMessage.jsx';
import { LabelsCrumb, PageHeader } from '../../app/PageHeader.jsx';
import { count } from '../../format.js';
import { dayHeading, shortDate } from '../../i18n/dates.js';
import { useLocale, useT } from '../../i18n/index.js';
import { Button } from '../../ui/Button.jsx';
import { EmptyState } from '../../ui/EmptyState.jsx';
import segmented from '../theme/ThemeSwitcher.module.css';
import { UPCOMING_RANGES, useUpcomingRangeStore } from './upcomingRange.js';
import { TaskGroup } from './ViewTaskRow.jsx';
import styles from './ViewPages.module.css';

/**
 * Načítání / chyba / obsah — společné pro oba pohledy. Data mají přednost před chybou: když se
 * obnovení nepovede (offline, výpadek), zůstanou vidět uložená data; ta odvozená pro nový den
 * (TS53) jsou označená.
 */
function ViewBody({ query, children }) {
  const t = useT();
  const locale = useLocale();
  if (query.isPending) {
    return <LoadingMessage query={query} label={t('views.loading')} className={styles.state} />;
  }
  if (query.isError && query.data === undefined) {
    return (
      <div className={styles.state} role="alert">
        <p>{t('views.loadFailed')}</p>
        <Button onPress={() => query.refetch()}>{t('views.retry')}</Button>
      </div>
    );
  }
  const derivedFrom = query.data.derivedFrom;
  return (
    <>
      {derivedFrom && query.fetchStatus !== 'fetching' ? (
        <p className={styles.state} role="status">
          {t('views.derived', { date: shortDate(derivedFrom, locale, query.data.today) })}
        </p>
      ) : null}
      {children(query.data)}
    </>
  );
}

/** N4 · „Dnes“: úkoly po termínu a s dnešním termínem ze všech aktivních projektů. */
export function TodayPage() {
  const t = useT();
  const query = useView('today');
  const currentDay = useToday();
  const today = query.data?.today ?? currentDay;
  // Dokončený úkol zůstane v seznamu přeškrtnutý, do počtů v podtitulku se nezapočítává.
  const overdue = query.data?.tasks.filter((task) => task.due < today) ?? [];
  const dueToday = query.data?.tasks.filter((task) => task.due === today) ?? [];
  const overdueOpen = overdue.filter((task) => !task.done).length;
  const dueTodayOpen = dueToday.filter((task) => !task.done).length;
  const subtitle = query.data
    ? [
        overdueOpen ? t('views.today.overdue', { tasks: count('tasks', overdueOpen) }) : null,
        t('views.today.dueToday', { tasks: count('tasks', dueTodayOpen) }),
      ]
        .filter(Boolean)
        .join(' · ')
    : null;

  return (
    <>
      <PageHeader title={t('views.today.title')} subtitle={subtitle} />
      <main className={styles.body}>
        <div className={styles.narrow}>
          <ViewBody query={query}>
            {(data) =>
              data.tasks.length === 0 ? (
                <EmptyState icon="check-c" title={t('views.today.emptyTitle')}>
                  {t('views.today.emptyText')}
                </EmptyState>
              ) : (
                <>
                  {overdue.length ? (
                    <TaskGroup
                      id="overdue"
                      title={t('views.today.groupOverdue')}
                      tone="warning"
                      tasks={overdue}
                      today={today}
                      dueMenu
                    />
                  ) : null}
                  {dueToday.length ? (
                    <TaskGroup
                      id="today"
                      title={t('views.today.groupToday')}
                      tone="accent"
                      tasks={dueToday}
                      today={today}
                      dueMenu
                    />
                  ) : null}
                  {data.truncated ? <TruncatedNote /> : null}
                </>
              )
            }
          </ViewBody>
        </div>
      </main>
    </>
  );
}

const PLAN_NOTE_ID = 'upcoming-plan-note';

/**
 * F1: rozsah „Nadcházejících“, který tarif účtu dovoluje. Uložená volba zůstává (po přechodu
 * na placený tarif platí znovu), jen se místo ní použije nejdelší dovolený rozsah.
 */
function useUpcomingRange() {
  const days = useUpcomingRangeStore((s) => s.days);
  const { plan } = usePlan();
  const max = plan?.features.upcomingDays ?? Infinity;
  const allowed = UPCOMING_RANGES.filter((range) => range <= max);
  return {
    range: days <= max ? days : (allowed.at(-1) ?? UPCOMING_RANGES[0]),
    max,
    locked: allowed.length < UPCOMING_RANGES.length,
  };
}

/**
 * N23: přepínač rozsahu „Nadcházejících“ (7 / 14 / 30 dní); volba se pamatuje v zařízení.
 * F1: rozsah nad limit tarifu je vypnutý a popsaný poznámkou pod záhlavím.
 */
function RangeSwitcher({ range: value, max, locked }) {
  const t = useT();
  const setDays = useUpcomingRangeStore((s) => s.setDays);
  return (
    <RadioGroup
      value={String(value)}
      onChange={(next) => setDays(Number(next))}
      orientation="horizontal"
      className={segmented.group}
      aria-describedby={locked ? PLAN_NOTE_ID : undefined}
    >
      <Label className="sr-only">{t('views.upcoming.range')}</Label>
      <div className={segmented.segments}>
        {UPCOMING_RANGES.map((range) => (
          <Radio
            key={range}
            value={String(range)}
            className={segmented.segment}
            isDisabled={range > max}
          >
            {t('views.upcoming.rangeOption', { days: range })}
          </Radio>
        ))}
      </div>
    </RadioGroup>
  );
}

/** N4 · „Nadcházející“: otevřené úkoly s termínem v příštích 7, 14 nebo 30 dnech (N23), po dnech. */
export function UpcomingPage() {
  const t = useT();
  const locale = useLocale();
  const limits = useUpcomingRange();
  const { range } = limits;
  const query = useView('upcoming', range);
  const currentDay = useToday();
  const today = query.data?.today ?? currentDay;
  const days = groupByDue(query.data?.tasks ?? []);
  const total = query.data?.tasks.length ?? 0;
  const subtitle = query.data
    ? t('views.upcoming.subtitle', { tasks: count('tasks', total), days: range })
    : null;

  return (
    <>
      <PageHeader
        title={t('views.upcoming.title')}
        subtitle={subtitle}
        actions={<RangeSwitcher {...limits} />}
      />
      <main className={styles.body}>
        <div className={styles.narrow}>
          {limits.locked ? (
            <p id={PLAN_NOTE_ID} className={styles.planNote}>
              {t('views.upcoming.planNote', { days: limits.max })}{' '}
              <Link to="/ucet">{t('views.upcoming.planLink')}</Link>
            </p>
          ) : null}
          <ViewBody query={query}>
            {(data) =>
              data.tasks.length === 0 ? (
                <EmptyState icon="cal" title={t('views.upcoming.emptyTitle')}>
                  {t('views.upcoming.emptyText', { days: range })}
                </EmptyState>
              ) : (
                <>
                  {days.map(([due, tasks]) => (
                    <TaskGroup
                      key={due}
                      id={due}
                      title={dayHeading(due, today, locale)}
                      tasks={tasks}
                      today={today}
                      dueMenu
                    />
                  ))}
                  {data.truncated ? <TruncatedNote /> : null}
                </>
              )
            }
          </ViewBody>
        </div>
      </main>
    </>
  );
}

/**
 * N27 · „Bez termínu“: otevřené úkoly bez termínu z aktivních projektů a oddílů, po projektech
 * v pořadí projektu. Termín jde nastavit z řádku (N20); úkol pak z pohledu zmizí.
 */
export function NoDuePage() {
  const t = useT();
  const query = useView('nodue');
  const today = useToday();
  const projects = groupByProject(query.data?.tasks ?? []);
  const subtitle = query.data
    ? t('views.noDue.subtitle', { tasks: count('tasks', query.data.tasks.length) })
    : null;

  return (
    <>
      <PageHeader title={t('views.noDue.title')} subtitle={subtitle} />
      <main className={styles.body}>
        <div className={styles.narrow}>
          <ViewBody query={query}>
            {(data) =>
              data.tasks.length === 0 ? (
                <EmptyState icon="check-c" title={t('views.noDue.emptyTitle')}>
                  {t('views.noDue.emptyText')}
                </EmptyState>
              ) : (
                <>
                  {projects.map(([projectId, tasks]) => (
                    <TaskGroup
                      key={projectId}
                      id={projectId}
                      title={tasks[0].context.projectName}
                      tasks={tasks}
                      today={today}
                      dueMenu
                    />
                  ))}
                  {data.truncated ? <TruncatedNote /> : null}
                </>
              )
            }
          </ViewBody>
        </div>
      </main>
    </>
  );
}

/**
 * F3 · Pohled štítku (`/stitky/:name`): otevřené úkoly se štítkem z aktivních projektů a oddílů,
 * po projektech v pořadí projektu. Řádky se mění stejně jako v ostatních pohledech; úkol, který
 * štítek ztratí, z pohledu zmizí.
 */
export function LabelPage() {
  const t = useT();
  const { name = '' } = useParams();
  const query = useLabelView(name);
  const today = useToday();
  const projects = groupByProject(query.data?.tasks ?? []);
  const subtitle = query.data
    ? t('views.label.subtitle', { tasks: count('openTasks', query.data.tasks.length) })
    : null;

  return (
    <>
      <PageHeader
        title={t('views.label.title', { name })}
        subtitle={subtitle}
        crumb={<LabelsCrumb />}
      />
      <main className={styles.body}>
        <div className={styles.narrow}>
          <ViewBody query={query}>
            {(data) =>
              data.tasks.length === 0 ? (
                <EmptyState icon="tag" title={t('views.label.emptyTitle')}>
                  {t('views.label.emptyText', { name })}
                </EmptyState>
              ) : (
                <>
                  {projects.map(([projectId, tasks]) => (
                    <TaskGroup
                      key={projectId}
                      id={projectId}
                      title={tasks[0].context.projectName}
                      tasks={tasks}
                      today={today}
                      dueMenu
                    />
                  ))}
                  {data.truncated ? <TruncatedNote /> : null}
                </>
              )
            }
          </ViewBody>
        </div>
      </main>
    </>
  );
}

/** Úkoly v pořadí projektů → `[id projektu, úkoly][]`. */
export function groupByProject(tasks) {
  const groups = new Map();
  for (const task of tasks) {
    if (!groups.has(task.projectId)) groups.set(task.projectId, []);
    groups.get(task.projectId).push(task);
  }
  return [...groups];
}

/** Úkoly seřazené podle termínu → `[termín, úkoly][]`. */
export function groupByDue(tasks) {
  const groups = new Map();
  for (const task of tasks) {
    if (!groups.has(task.due)) groups.set(task.due, []);
    groups.get(task.due).push(task);
  }
  return [...groups];
}

function TruncatedNote() {
  const t = useT();
  return <p className={styles.state}>{t('views.truncated')}</p>;
}
