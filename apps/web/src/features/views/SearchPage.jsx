/* eslint-disable jsx-a11y/no-autofocus -- stránka hledání existuje jen kvůli poli, fokus do něj patří */
import { searchTerms } from '@onward/domain';
import { useEffect, useId, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { SEARCH_MIN_LENGTH, useSearch } from '../../api/queries.js';
import { useOnline } from '../../app/ConnectionStatus.jsx';
import { PageHeader } from '../../app/PageHeader.jsx';
import { plural } from '../../format.js';
import { EmptyState } from '../../ui/EmptyState.jsx';
import { Icon } from '../../ui/Icon.jsx';
import { TaskGroup } from './ViewTaskRow.jsx';
import styles from './ViewPages.module.css';

const DEBOUNCE_MS = 200;

/** „Nalezeno 3 úkoly“ / „Zobrazeno 50 z 120 úkolů“. */
export function resultSummary(shown, total) {
  if (total > shown) return `Zobrazeno ${shown} nejlepších z ${total} úkolů`;
  return `${plural(total, 'Nalezen', 'Nalezeny', 'Nalezeno')} ${total} ${plural(total, 'úkol', 'úkoly', 'úkolů')}`;
}

/**
 * N5 · Hledání v názvech a poznámkách úkolů všech projektů (i v archivu).
 * Dotaz je v URL (`/hledat?q=…`), takže tlačítko Zpět z detailu vrátí stejné výsledky.
 */
export function SearchPage() {
  const inputId = useId();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const urlQuery = params.get('q') ?? '';
  const [input, setInput] = useState(urlQuery);

  // Do URL (a tím na server) až po krátké pauze v psaní.
  useEffect(() => {
    if (input === urlQuery) return undefined;
    const timer = setTimeout(
      () => setParams(input ? { q: input } : {}, { replace: true }),
      DEBOUNCE_MS,
    );
    return () => clearTimeout(timer);
  }, [input, urlQuery, setParams]);

  const query = useSearch(urlQuery);
  const online = useOnline();
  const tooShort = urlQuery.trim().length < SEARCH_MIN_LENGTH;
  const data = tooShort ? null : query.data;
  const terms = searchTerms(urlQuery);

  function onKeyDown(event) {
    // Enter otevře první výsledek.
    const first = data?.tasks[0];
    if (event.key === 'Enter' && first) navigate(`/p/${first.projectId}/u/${first._id}`);
  }

  let status = '';
  // Hledání prochází data na serveru (i projekty, které zařízení nemá uložené).
  if (!online && !tooShort) status = 'Hledání funguje jen online. Po připojení se výsledky načtou.';
  else if (data) status = resultSummary(data.tasks.length, data.total);
  else if (query.isError && !tooShort) status = 'Hledání se nepodařilo. Zkuste to znovu.';

  return (
    <>
      <PageHeader title="Hledat" />
      <main className={styles.body}>
        <div className={styles.narrow}>
          <div className={styles.searchField}>
            <label htmlFor={inputId} className="sr-only">
              Hledat v úkolech
            </label>
            <div className={styles.searchWrap}>
              <Icon name="search" className={styles.searchIcon} />
              <input
                id={inputId}
                type="search"
                className={styles.searchInput}
                placeholder="Název nebo text poznámky…"
                value={input}
                autoFocus
                autoComplete="off"
                maxLength={100}
                onChange={(event) => setInput(event.target.value)}
                onKeyDown={onKeyDown}
              />
            </div>
            <p className={styles.hint} role="status">
              {status ||
                'Hledá se v názvech a poznámkách všech projektů včetně archivu. Na diakritice nezáleží.'}
            </p>
          </div>

          {data && data.tasks.length > 0 ? (
            <TaskGroup id="results" title="Úkoly" tasks={data.tasks} terms={terms} />
          ) : null}
          {data && data.tasks.length === 0 ? (
            <EmptyState icon="search" title="Nic nenalezeno">
              Zkuste jiné nebo kratší slovo, třeba jen začátek („dlaž“ najde i „dlažbu“).
            </EmptyState>
          ) : null}
        </div>
      </main>
    </>
  );
}
