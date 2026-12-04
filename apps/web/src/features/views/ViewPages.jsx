import { addDays, localDateString, longDate } from '@onward/domain';
import { useView } from '../../api/queries.js';
import { LoadingMessage } from '../../app/LoadingMessage.jsx';
import { PageHeader } from '../../app/PageHeader.jsx';
import { plural, ukolu } from '../../format.js';
import { Button } from '../../ui/Button.jsx';
import { EmptyState } from '../../ui/EmptyState.jsx';
import { TaskGroup } from './ViewTaskRow.jsx';
import styles from './ViewPages.module.css';

/** Počet dní, které pokrývá „Nadcházející“ (server výchozí `days=14`). */
export const UPCOMING_DAYS = 14;

/** Nadpis dne: „Zítra · so 5. 12.“, „Po 7. 12.“, v jiném roce i s rokem. */
export function dayHeading(due, today) {
  const [weekday, day, month, year] = longDate(due).split(' ');
  const date = `${day} ${month}${year !== today.slice(0, 4) ? ` ${year}` : ''}`;
  if (due === addDays(today, 1)) return `Zítra · ${weekday} ${date}`;
  return `${weekday[0].toUpperCase()}${weekday.slice(1)} ${date}`;
}

/** Načítání / chyba / obsah — společné pro oba pohledy. */
function ViewBody({ query, children }) {
  if (query.isPending) {
    return <LoadingMessage query={query} label="Načítání úkolů…" className={styles.state} />;
  }
  if (query.isError) {
    return (
      <div className={styles.state} role="alert">
        <p>Úkoly se nepodařilo načíst. Zkontrolujte připojení a zkuste to znovu.</p>
        <Button onPress={() => query.refetch()}>Zkusit znovu</Button>
      </div>
    );
  }
  return children(query.data);
}

/** N4 · „Dnes“: úkoly po termínu a s dnešním termínem ze všech aktivních projektů. */
export function TodayPage() {
  const query = useView('today');
  const today = query.data?.today ?? localDateString();
  const overdue = query.data?.tasks.filter((t) => t.due < today) ?? [];
  const dueToday = query.data?.tasks.filter((t) => t.due === today) ?? [];
  const subtitle = query.data
    ? [
        overdue.length ? `${ukolu(overdue.length)} po termínu` : null,
        `${ukolu(dueToday.length)} na dnes`,
      ]
        .filter(Boolean)
        .join(' · ')
    : null;

  return (
    <>
      <PageHeader title="Dnes" subtitle={subtitle} />
      <main className={styles.body}>
        <div className={styles.narrow}>
          <ViewBody query={query}>
            {(data) =>
              data.tasks.length === 0 ? (
                <EmptyState icon="check-c" title="Na dnešek nic nečeká">
                  Žádný otevřený úkol nemá termín dnes ani po termínu.
                </EmptyState>
              ) : (
                <>
                  {overdue.length ? (
                    <TaskGroup
                      id="overdue"
                      title="Po termínu"
                      tone="warning"
                      tasks={overdue}
                      today={today}
                    />
                  ) : null}
                  {dueToday.length ? (
                    <TaskGroup
                      id="today"
                      title="Dnes"
                      tone="accent"
                      tasks={dueToday}
                      today={today}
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

/** N4 · „Nadcházející“: otevřené úkoly s termínem v příštích 14 dnech, po dnech. */
export function UpcomingPage() {
  const query = useView('upcoming');
  const today = query.data?.today ?? localDateString();
  const days = groupByDue(query.data?.tasks ?? []);
  const total = query.data?.tasks.length ?? 0;
  const subtitle = query.data
    ? `${ukolu(total)} v příštích ${UPCOMING_DAYS} ${plural(UPCOMING_DAYS, 'dni', 'dnech', 'dnech')}`
    : null;

  return (
    <>
      <PageHeader title="Nadcházející" subtitle={subtitle} />
      <main className={styles.body}>
        <div className={styles.narrow}>
          <ViewBody query={query}>
            {(data) =>
              data.tasks.length === 0 ? (
                <EmptyState icon="cal" title="Nic naplánovaného">
                  V příštích {UPCOMING_DAYS} dnech nemá žádný otevřený úkol termín.
                </EmptyState>
              ) : (
                <>
                  {days.map(([due, tasks]) => (
                    <TaskGroup
                      key={due}
                      id={due}
                      title={dayHeading(due, today)}
                      tasks={tasks}
                      today={today}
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
  return <p className={styles.state}>Zobrazeno prvních 500 úkolů. Ostatní najdete v projektech.</p>;
}
