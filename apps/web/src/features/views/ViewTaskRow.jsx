import { highlight, localDateString } from '@onward/domain';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { projectQueryOptions } from '../../api/queries.js';
import { useCommand } from '../../api/useCommand.js';
import { errorMessage } from '../../errors.js';
import { completedMessage } from '../../format.js';
import { t as translate, useT } from '../../i18n/index.js';
import { Checkbox } from '../../ui/Checkbox.jsx';
import { cx } from '../../ui/cx.js';
import { TaskMeta } from '../project/TaskRow.jsx';
import { showToast } from '../undo/store.js';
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
 * Dokončení / znovuotevření úkolu mimo jeho projekt. Příkazy potřebují stav projektu
 * v cache (stejná doménová funkce jako v S2), proto se projekt nejdřív načte.
 * Díky tomu fungují optimistika, toast „Zpět“ i Ctrl+Z stejně jako v projektu.
 */
function useToggleDone() {
  const queryClient = useQueryClient();
  const run = useCommand();
  return async (task) => {
    try {
      await queryClient.fetchQuery(projectQueryOptions(task.projectId));
    } catch (error) {
      showToast({ message: errorMessage(error), tone: 'error' });
      return false;
    }
    const result = task.done
      ? await run('task.reopen', { id: task._id }, { message: translate('toast.reopened') })
      : await run('task.complete', { id: task._id }, { message: completedMessage });
    return result.ok;
  };
}

/**
 * Řádek úkolu v pohledu „Dnes“, „Nadcházející“ nebo ve výsledcích hledání.
 * Na rozdíl od S2 nejde o strom: každý řádek je položka seznamu s odkazem
 * do projektu a s cestou „Projekt › Oddíl › rodič“, aby bylo jasné, kam patří.
 *
 * @param {{ task: any, today?: string, terms?: string[] }} props
 */
export function ViewTaskRow({ task, today = localDateString(), terms }) {
  const t = useT();
  const toggle = useToggleDone();
  // Okamžitá odezva: řádek se přeškrtne hned, pohled se po uložení načte znovu.
  const [doneOverride, setDoneOverride] = useState(null);
  const done = doneOverride ?? task.done;
  // Archivovaný projekt i oddíl (N16) jsou jen pro čtení.
  const archived = task.context.projectStatus === 'archived' || task.context.sectionArchived;
  const path = [task.context.projectName, task.context.sectionName, ...task.context.parents];

  async function onToggle() {
    setDoneOverride(!done);
    const ok = await toggle({ ...task, done });
    if (!ok) setDoneOverride(null);
  }

  return (
    <li className={cx(styles.row, done && styles.done)}>
      <Checkbox checked={done} title={task.title} disabled={archived} onChange={onToggle} />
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
    </li>
  );
}

/**
 * Skupina řádků (karta jako oddíl v S2): „Po termínu (2)“, „Zítra · so 5. 12.“…
 * @param {{ id: string, title: string, tone?: 'warning' | 'accent', tasks: Array<Parameters<typeof ViewTaskRow>[0]['task']>, today?: string,
 *   terms?: string[] }} props
 */
export function TaskGroup({ id, title, tone, tasks, today, terms }) {
  const headingId = `group-${id}`;
  return (
    <section className={styles.group} aria-labelledby={headingId}>
      <h2 id={headingId} className={cx(styles.groupTitle, tone && styles[tone])}>
        {title}
        <span className={styles.count}>{tasks.length}</span>
      </h2>
      <ul className={styles.list}>
        {tasks.map((task) => (
          // Klíč s `updatedAt`: když přijdou čerstvá data, okamžitý stav se zahodí.
          <ViewTaskRow
            key={`${task._id}:${task.updatedAt}`}
            task={task}
            today={today}
            terms={terms}
          />
        ))}
      </ul>
    </section>
  );
}
