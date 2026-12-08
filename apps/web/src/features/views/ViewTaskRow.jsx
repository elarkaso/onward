import { highlight } from '@onward/domain';
import { onlineManager, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import { projectStateOf } from '../../api/cache.js';
import { projectQueryOptions } from '../../api/queries.js';
import { useToday } from '../../api/today.js';
import { useCommand } from '../../api/useCommand.js';
import { errorMessage } from '../../errors.js';
import { completedMessage } from '../../format.js';
import { t as translate, useT } from '../../i18n/index.js';
import { Checkbox } from '../../ui/Checkbox.jsx';
import { cx } from '../../ui/cx.js';
import { TaskMeta } from '../project/TaskRow.jsx';
import { showToast } from '../undo/store.js';
import { DueMenu } from './DueMenu.jsx';
import styles from './ViewTaskRow.module.css';

/**
 * Text se zvýrazněnými shodami hledání (`<mark>`).
 * @param {{ text: string, terms?: string[] }} props
 */
export function Highlighted({ text, terms }) {
  if (!terms?.length) return text;
  return highlight(text, terms).map((part, index) =>
    part.match ? <mark key={index}>{part.text}</mark> : <span key={index}>{part.text}</span>,
  );
}

/**
 * Příkaz nad úkolem mimo jeho projekt. Příkazy potřebují stav projektu v cache (stejná
 * doménová funkce jako v S2), díky tomu fungují optimistika, toast „Zpět“ i Ctrl+Z stejně jako
 * v projektu. Uložený stav se použije hned, i offline (TS54): příkaz vznikne, zapíše se do
 * fronty v zařízení a změna se promítne i do dat pohledů. Stav se načítá jen tehdy, když
 * v cache není (nebo v něm úkol chybí, např. přibyl na jiném zařízení) a zařízení je online.
 * Bez uloženého stavu offline se nic nezmění a toast to řekne. Vrací, zda příkaz uspěl.
 */
function useTaskCommand() {
  const queryClient = useQueryClient();
  const run = useCommand();
  return async (/** @type {any} */ task, /** @type {any} */ type, input, options) => {
    const cached = projectStateOf(queryClient, task.projectId);
    if (!cached?.tasks.has(task._id)) {
      if (!onlineManager.isOnline()) {
        if (!cached) {
          showToast({
            message: translate('views.offlineNotCached', { project: task.context.projectName }),
            tone: 'error',
          });
          return false;
        }
        // Úkol ve stavu chybí a síť taky: doména příkaz odmítne a toast řekne proč.
      } else {
        try {
          await queryClient.fetchQuery({ ...projectQueryOptions(task.projectId), staleTime: 0 });
        } catch (error) {
          showToast({ message: errorMessage(error), tone: 'error' });
          return false;
        }
      }
    }
    return (await run(type, input, options)).ok;
  };
}

/** Dokončení / znovuotevření úkolu mimo jeho projekt. */
function useToggleDone() {
  const command = useTaskCommand();
  return (task) =>
    task.done
      ? command(task, 'task.reopen', { id: task._id }, { message: translate('toast.reopened') })
      : command(task, 'task.complete', { id: task._id }, { message: completedMessage });
}

/**
 * Řádek úkolu v pohledu „Dnes“, „Nadcházející“ nebo ve výsledcích hledání.
 * Na rozdíl od S2 nejde o strom: každý řádek je položka seznamu s odkazem
 * do projektu a s cestou „Projekt › Oddíl › rodič“, aby bylo jasné, kam patří.
 *
 * Se `dueMenu` (Dnes, Nadcházející) nabídne i rychlou změnu termínu; hledání ji nemá.
 *
 * @param {{ task: any, today?: string, terms?: string[], dueMenu?: boolean }} props
 *   `today` bez hodnoty = dnešní místní datum (mění se o půlnoci).
 */
export function ViewTaskRow({ task, today: shownToday, terms, dueMenu = false }) {
  const t = useT();
  const toggle = useToggleDone();
  const command = useTaskCommand();
  const currentDay = useToday();
  const today = shownToday ?? currentDay;
  // Řádek ukazuje jen data z cache: změnu do ní zapíše optimistický příkaz (offline i online)
  // a vrátí ji při odmítnutí, takže se nemůže rozejít s frontou.
  const done = task.done;
  // Archivovaný projekt i oddíl (N16) jsou jen pro čtení.
  const archived = task.context.projectStatus === 'archived' || task.context.sectionArchived;
  const path = [task.context.projectName, task.context.sectionName, ...task.context.parents];

  /** @param {string | null} due @param {string} message */
  const onDue = (due, message) => command(task, 'task.update', { id: task._id, due }, { message });

  return (
    <li className={cx(styles.row, done && styles.done)}>
      <Checkbox
        checked={done}
        title={task.title}
        disabled={archived}
        onChange={() => toggle(task)}
      />
      <div className={styles.body}>
        <Link to={`/p/${task.projectId}/u/${task._id}`} className={styles.title}>
          <Highlighted text={task.title} terms={terms} />
        </Link>
        {/* TaskMeta zná jen `note`; seznamy posílají místo poznámky příznak `hasNote`. */}
        <TaskMeta
          task={{ ...task, note: task.hasNote ? '…' : '' }}
          progress={task.progress}
          today={today}
        />
        <p className={styles.path}>
          <span className="sr-only">{t('views.row.location')} </span>
          {path.join(' › ')}
          {archived ? <span className={styles.archived}> · {t('views.row.archived')}</span> : null}
        </p>
        {task.noteSnippet ? (
          <p className={styles.snippet}>
            <span className="sr-only">{t('views.row.fromNote')} </span>
            <Highlighted text={task.noteSnippet} terms={terms} />
          </p>
        ) : null}
      </div>
      {dueMenu && !archived ? (
        <div className={styles.actions}>
          <DueMenu task={task} today={today} onChange={onDue} />
        </div>
      ) : null}
    </li>
  );
}

/**
 * Skupina řádků (karta jako oddíl v S2): „Po termínu (2)“, „Zítra · so 5. 12.“…
 * @param {{ id: string, title: string, tone?: 'warning' | 'accent', tasks: Array<Parameters<typeof ViewTaskRow>[0]['task']>, today?: string,
 *   terms?: string[], dueMenu?: boolean }} props
 */
export function TaskGroup({ id, title, tone, tasks, today, terms, dueMenu }) {
  const headingId = `group-${id}`;
  return (
    <section className={styles.group} aria-labelledby={headingId}>
      <h2 id={headingId} className={cx(styles.groupTitle, tone && styles[tone])}>
        {title}
        <span className={styles.count}>{tasks.length}</span>
      </h2>
      <ul className={styles.list}>
        {tasks.map((task) => (
          <ViewTaskRow key={task._id} task={task} today={today} terms={terms} dueMenu={dueMenu} />
        ))}
      </ul>
    </section>
  );
}
