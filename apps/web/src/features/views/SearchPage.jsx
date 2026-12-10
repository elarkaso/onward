/* eslint-disable jsx-a11y/no-autofocus -- stránka hledání existuje jen kvůli poli, fokus do něj patří */
import { PRIORITIES, SEARCH_DUE_FILTERS, searchTerms } from '@onward/domain';
import { useEffect, useId, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { SEARCH_MIN_LENGTH, useLabels, useSearch } from '../../api/queries.js';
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

/**
 * Parametry URL hledání: dotaz, N24 filtr „Jen otevřené“ (`open=1`) a F3 filtry `label`,
 * `priority`, `due`.
 * @param {string} q @param {boolean} open
 * @param {{ label?: string, priority?: string, due?: string }} [filters]
 */
const searchParams = (q, open, { label = '', priority = '', due = '' } = {}) => ({
  ...(q ? { q } : {}),
  ...(open ? { open: '1' } : {}),
  ...(label ? { label } : {}),
  ...(priority ? { priority } : {}),
  ...(due ? { due } : {}),
});

/**
 * F3: rozbalovací filtr hledání („Štítek: Jakýkoli štítek“); prázdná hodnota = bez filtru.
 * @param {{ id: string, label: string, value: string, any: string, options: [string, string][],
 *   onChange: (value: string) => void }} props
 */
function FilterSelect({ id, label, value, any, options, onChange }) {
  return (
    <label htmlFor={id} className={styles.filterSelect}>
      <span>{label}</span>
      <select id={id} value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">{any}</option>
        {options.map(([optionValue, text]) => (
          <option key={optionValue} value={optionValue}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
}

/**
 * N5 · Hledání v názvech a poznámkách úkolů všech projektů (i v archivu).
 * Dotaz je v URL (`/hledat?q=…`), takže tlačítko Zpět z detailu vrátí stejné výsledky.
 * N24: filtr „Jen otevřené“ je v URL (`&open=1`) i v klíči dotazu; filtruje server.
 * F3: další filtry (štítek, priorita, termín) jsou taky v URL (`/hledat?q=&label=&priority=&due=`);
 * s filtrem se vypíšou úkoly i bez textu.
 */
export function SearchPage() {
  const t = useT();
  const inputId = useId();
  const openId = useId();
  const labelId = useId();
  const priorityId = useId();
  const dueId = useId();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const urlQuery = params.get('q') ?? '';
  const onlyOpen = params.get('open') === '1';
  const label = params.get('label') ?? '';
  /** Hodnota parametru URL, jen když je mezi povolenými (jinak bez filtru). */
  const oneOf = (name, allowed) => {
    const value = params.get(name) ?? '';
    return allowed.includes(value) ? value : '';
  };
  const priority = oneOf('priority', PRIORITIES);
  const due = oneOf('due', SEARCH_DUE_FILTERS);
  const filters = { label, priority, due };
  const filtered = Boolean(label || priority || due);
  const [input, setInput] = useState(urlQuery);
  const labels = useLabels().data ?? [];
  /** Úkol může odkazovat na štítek, který účet nezná (smazaný, cizí odkaz): zůstane v nabídce. */
  const labelNames =
    label && !labels.some((item) => item.name === label)
      ? [...labels.map((item) => item.name), label]
      : labels.map((item) => item.name);

  // Do URL (a tím na server) až po krátké pauze v psaní.
  useEffect(() => {
    if (input === urlQuery) return undefined;
    const timer = setTimeout(
      () => setParams(searchParams(input, onlyOpen, { label, priority, due }), { replace: true }),
      DEBOUNCE_MS,
    );
    return () => clearTimeout(timer);
  }, [input, urlQuery, onlyOpen, label, priority, due, setParams]);

  const query = useSearch(urlQuery, { open: onlyOpen, ...filters });
  const online = useOnline();
  // Bez filtru jedno písmeno vrátí skoro všechno; s filtrem dotaz být nemusí.
  const tooShort = urlQuery.trim().length < SEARCH_MIN_LENGTH && !filtered;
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
                  setParams(searchParams(input, event.target.checked, filters), { replace: true })
                }
              />
              {t('views.search.openOnly')}
            </label>
            <div className={styles.filters} role="group" aria-label={t('views.search.filters')}>
              <FilterSelect
                id={labelId}
                label={t('views.search.filterLabel')}
                value={label}
                any={t('views.search.anyLabel')}
                options={labelNames.map((name) => [name, name])}
                onChange={(value) =>
                  setParams(searchParams(input, onlyOpen, { ...filters, label: value }), {
                    replace: true,
                  })
                }
              />
              <FilterSelect
                id={priorityId}
                label={t('views.search.filterPriority')}
                value={priority}
                any={t('views.search.anyPriority')}
                options={PRIORITIES.map((value) => [value, t(`priority.${value}`)])}
                onChange={(value) =>
                  setParams(searchParams(input, onlyOpen, { ...filters, priority: value }), {
                    replace: true,
                  })
                }
              />
              <FilterSelect
                id={dueId}
                label={t('views.search.filterDue')}
                value={due}
                any={t('views.search.anyDue')}
                options={SEARCH_DUE_FILTERS.map((value) => [value, t(`views.search.due.${value}`)])}
                onChange={(value) =>
                  setParams(searchParams(input, onlyOpen, { ...filters, due: value }), {
                    replace: true,
                  })
                }
              />
            </div>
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
              {t(filtered ? 'views.search.emptyFiltered' : 'views.search.emptyText')}
            </EmptyState>
          ) : null}
        </div>
      </main>
    </>
  );
}
