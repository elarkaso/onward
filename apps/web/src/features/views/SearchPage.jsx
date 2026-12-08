/* eslint-disable jsx-a11y/no-autofocus -- stránka hledání existuje jen kvůli poli, fokus do něj patří */
import { searchTerms } from '@onward/domain';
import { useEffect, useId, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { SEARCH_MIN_LENGTH, useSearch } from '../../api/queries.js';
import { useOnline } from '../../app/ConnectionStatus.jsx';
import { PageHeader } from '../../app/PageHeader.jsx';
import { t as translate, useT } from '../../i18n/index.js';
import { EmptyState } from '../../ui/EmptyState.jsx';
import { Icon } from '../../ui/Icon.jsx';
import { TaskGroup } from './ViewTaskRow.jsx';
import styles from './ViewPages.module.css';

const DEBOUNCE_MS = 200;

/** „Nalezeno 3 úkoly“ / „Zobrazeno 50 nejlepších z 120 úkolů“ (v jazyce uživatele). */
export function resultSummary(shown, total) {
  if (total > shown) return translate('views.search.capped', { shown, total });
  return translate('views.search.found', { count: total });
}

/** Parametry URL hledání: dotaz a N24 filtr „Jen otevřené“ (`open=1`). */
const searchParams = (q, open) => ({ ...(q ? { q } : {}), ...(open ? { open: '1' } : {}) });

/**
 * N5 · Hledání v názvech a poznámkách úkolů všech projektů (i v archivu).
 * Dotaz je v URL (`/hledat?q=…`), takže tlačítko Zpět z detailu vrátí stejné výsledky.
 * N24: filtr „Jen otevřené“ je v URL (`&open=1`) i v klíči dotazu; filtruje server.
 */
export function SearchPage() {
  const t = useT();
  const inputId = useId();
  const openId = useId();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const urlQuery = params.get('q') ?? '';
  const onlyOpen = params.get('open') === '1';
  const [input, setInput] = useState(urlQuery);

  // Do URL (a tím na server) až po krátké pauze v psaní.
  useEffect(() => {
    if (input === urlQuery) return undefined;
    const timer = setTimeout(
      () => setParams(searchParams(input, onlyOpen), { replace: true }),
      DEBOUNCE_MS,
    );
    return () => clearTimeout(timer);
  }, [input, urlQuery, onlyOpen, setParams]);

  const query = useSearch(urlQuery, { open: onlyOpen });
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
  if (!online && !tooShort) status = t('views.search.offline');
  else if (data) status = resultSummary(data.tasks.length, data.total);
  else if (query.isError && !tooShort) status = t('views.search.failed');

  return (
    <>
      <PageHeader title={t('views.search.title')} />
      <main className={styles.body}>
        <div className={styles.narrow}>
          <div className={styles.searchField}>
            <label htmlFor={inputId} className="sr-only">
              {t('views.search.label')}
            </label>
            <div className={styles.searchWrap}>
              <Icon name="search" className={styles.searchIcon} />
              <input
                id={inputId}
                type="search"
                className={styles.searchInput}
                placeholder={t('views.search.placeholder')}
                value={input}
                autoFocus
                autoComplete="off"
                maxLength={100}
                onChange={(event) => setInput(event.target.value)}
                onKeyDown={onKeyDown}
              />
            </div>
            <label htmlFor={openId} className={styles.filter}>
              <input
                id={openId}
                type="checkbox"
                checked={onlyOpen}
                onChange={(event) =>
                  setParams(searchParams(input, event.target.checked), { replace: true })
                }
              />
              {t('views.search.openOnly')}
            </label>
            <p className={styles.hint} role="status">
              {status || t('views.search.hint')}
            </p>
          </div>

          {data && data.tasks.length > 0 ? (
            <TaskGroup
              id="results"
              title={t('views.search.results')}
              tasks={data.tasks}
              terms={terms}
            />
          ) : null}
          {data && data.tasks.length === 0 ? (
            <EmptyState icon="search" title={t('views.search.emptyTitle')}>
              {t('views.search.emptyText')}
            </EmptyState>
          ) : null}
        </div>
      </main>
    </>
  );
}
