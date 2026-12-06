import { localDateString } from '@onward/domain';
import { Label, Radio, RadioGroup } from 'react-aria-components';
import { useView } from '../../api/queries.js';
import { LoadingMessage } from '../../app/LoadingMessage.jsx';
import { PageHeader } from '../../app/PageHeader.jsx';
import { count } from '../../format.js';
import { dayHeading } from '../../i18n/dates.js';
import { useLocale, useT } from '../../i18n/index.js';
import { Button } from '../../ui/Button.jsx';
import { EmptyState } from '../../ui/EmptyState.jsx';
import segmented from '../theme/ThemeSwitcher.module.css';
import { UPCOMING_RANGES, useUpcomingRangeStore } from './upcomingRange.js';
import { TaskGroup } from './ViewTaskRow.jsx';
import styles from './ViewPages.module.css';

/** Načítání / chyba / obsah — společné pro oba pohledy. */
function ViewBody({ query, children }) {
  const t = useT();
  if (query.isPending) {
    return <LoadingMessage query={query} label={t('views.loading')} className={styles.state} />;
  }
  if (query.isError) {
    return (
      <div className={styles.state} role="alert">
        <p>{t('views.loadFailed')}</p>
        <Button onPress={() => query.refetch()}>{t('views.retry')}</Button>
      </div>
    );
  }
  return children(query.data);
}

/** N4 · „Dnes“: úkoly po termínu a s dnešním termínem ze všech aktivních projektů. */
export function TodayPage() {
  const t = useT();
  const query = useView('today');
  const today = query.data?.today ?? localDateString();
  const overdue = query.data?.tasks.filter((task) => task.due < today) ?? [];
  const dueToday = query.data?.tasks.filter((task) => task.due === today) ?? [];
  const subtitle = query.data
    ? [
        overdue.length ? t('views.today.overdue', { tasks: count('tasks', overdue.length) }) : null,
        t('views.today.dueToday', { tasks: count('tasks', dueToday.length) }),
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

/** N23: přepínač rozsahu „Nadcházejících“ (7 / 14 / 30 dní); volba se pamatuje v zařízení. */
function RangeSwitcher() {
  const t = useT();
  const days = useUpcomingRangeStore((s) => s.days);
  const setDays = useUpcomingRangeStore((s) => s.setDays);
  return (
    <RadioGroup
      value={String(days)}
      onChange={(value) => setDays(Number(value))}
      orientation="horizontal"
      className={segmented.group}
    >
      <Label className="sr-only">{t('views.upcoming.range')}</Label>
      <div className={segmented.segments}>
        {UPCOMING_RANGES.map((range) => (
          <Radio key={range} value={String(range)} className={segmented.segment}>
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
  const range = useUpcomingRangeStore((s) => s.days);
  const query = useView('upcoming', range);
  const today = query.data?.today ?? localDateString();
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
        actions={<RangeSwitcher />}
      />
      <main className={styles.body}>
        <div className={styles.narrow}>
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
