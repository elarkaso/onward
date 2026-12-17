/* eslint-disable jsx-a11y/no-autofocus -- po otevření palety patří fokus do pole hledání */
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { matchPath, useLocation, useNavigate } from 'react-router';
import { keys } from '../../api/keys.js';
import { SEARCH_MIN_LENGTH, useLabels, useProjects, useSearch } from '../../api/queries.js';
import { useCommand } from '../../api/useCommand.js';
import { useOnline } from '../../app/ConnectionStatus.jsx';
import { useUiStore } from '../../app/uiStore.js';
import { useLocaleStore, useT } from '../../i18n/index.js';
import { AppDialog } from '../../ui/Dialog.jsx';
import { Icon } from '../../ui/Icon.jsx';
import { cx } from '../../ui/cx.js';
import { focusedRow, rowTaskId } from '../project/rowDom.js';
import { duplicateTask } from '../project/useTaskActions.js';
import { useThemeStore } from '../theme/theme.js';
import styles from './CommandPalette.module.css';
import { buildMainItems, buildOptionItems, buildTargetItems } from './model.js';

const DEBOUNCE_MS = 200;

/**
 * N17: paleta příkazů (`Ctrl+K` / `⌘K`). Jeden dialog: skok na projekt, oddíl a úkol
 * (`/api/search`) a příkazy (nový úkol a projekt, Dnes, Nadcházející, Bez termínu, Koš, vzhled,
 * jazyk; N29 duplikace úkolu v řádku s fokusem nebo v otevřeném detailu).
 *
 * Akce se provede až po zavření dialogu, aby se fokus nebo dialog, který akce otevře
 * (nový projekt, pole nového úkolu), nepřebil návratem fokusu z palety.
 */
export function CommandPalette() {
  const t = useT();
  const open = useUiStore((s) => s.paletteOpen);
  const close = useUiStore((s) => s.closePalette);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const run = useCommand();
  const afterClose = useRef(/** @type {(() => void) | null} */ (null));

  useEffect(() => {
    if (open) {
      // Rychlé opětovné otevření nesmí zahodit akci, kterou uživatel právě vybral.
      const run = afterClose.current;
      afterClose.current = null;
      run?.();
      return undefined;
    }
    let frame = requestAnimationFrame(() => {
      // Druhý snímek: React Aria vrací fokus na původní prvek v prvním.
      frame = requestAnimationFrame(() => {
        const run = afterClose.current;
        afterClose.current = null;
        run?.();
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [open]);

  /** @param {import('./model.js').PaletteAction} action */
  function perform(action) {
    afterClose.current = () => {
      switch (action.type) {
        case 'navigate':
          navigate(action.to);
          break;
        case 'section':
          navigate(`/p/${action.projectId}`, {
            state: { reveal: { sectionId: action.sectionId, add: false } },
          });
          break;
        case 'newTask':
          navigate(`/p/${action.projectId}`, {
            state: { reveal: { sectionId: action.sectionId, add: true } },
          });
          break;
        case 'newProject':
          useUiStore.getState().openNewProject();
          break;
        case 'duplicateTask':
          duplicateTask(
            run,
            queryClient.getQueryData(keys.project(action.projectId)),
            action.taskId,
          );
          break;
        case 'theme':
          useThemeStore.getState().setPreference(/** @type {any} */ (action.id));
          break;
        case 'language':
          useLocaleStore.getState().setPreference(/** @type {any} */ (action.id));
          break;
        default:
      }
    };
    close();
  }

  return (
    <AppDialog
      isOpen={open}
      onOpenChange={(next) => !next && close()}
      title={t('palette.title')}
      icon="command"
      sheet
      width={620}
    >
      {open ? <PaletteBody onPerform={perform} onClose={close} /> : null}
    </AppDialog>
  );
}

/** Texty pod polem: stav hledání úkolů, offline, počet výsledků. */
function statusText({ t, online, loadingProjects, searching, failed, count, mode }) {
  if (loadingProjects) return t('palette.loadingProjects');
  if (mode === 'main') {
    if (!online) return t('palette.offline');
    if (searching) return t('palette.searching');
    if (failed) return t('palette.searchFailed');
  }
  return count ? t('palette.results', { count }) : '';
}

function PaletteBody({ onPerform, onClose }) {
  const t = useT();
  const location = useLocation();
  const online = useOnline();
  const listId = useId();
  const hintId = useId();
  const { data: projects = [], isPending: loadingProjects } = useProjects('active');
  const { data: labels = [] } = useLabels();
  const themePreference = useThemeStore((s) => s.preference);
  const localePreference = useLocaleStore((s) => s.preference);

  const [requestedMode, setMode] = useState(
    /** @type {'main' | 'newTask' | 'theme' | 'language'} */ ('main'),
  );
  const mode = online ? requestedMode : 'main';
  const [input, setInput] = useState('');
  const [settled, setSettled] = useState('');
  const [activeId, setActiveId] = useState(/** @type {string | null} */ (null));
  const inputRef = useRef(/** @type {HTMLInputElement | null} */ (null));

  const text = input.trim();
  const currentProjectId =
    matchPath('/p/:projectId/*', location.pathname)?.params.projectId ?? null;
  const queryClient = useQueryClient();
  // N29: řádek s fokusem v okamžiku otevření (fokus se do palety přesune až po prvním vykreslení).
  const [focusedTaskId] = useState(() => rowTaskId(focusedRow()));
  const detailTaskId = matchPath('/p/:projectId/u/:taskId', location.pathname)?.params.taskId;
  const targetTask = useMemo(() => {
    if (!currentProjectId) return null;
    /** @type {import('@onward/domain').ProjectState | undefined} */
    const state = queryClient.getQueryData(keys.project(currentProjectId));
    const id = focusedTaskId && state?.tasks.has(focusedTaskId) ? focusedTaskId : detailTaskId;
    const task = id ? state?.tasks.get(id) : undefined;
    // Jen úkol, který jde měnit: aktivní projekt a oddíl (I5, N16).
    if (!task || state.projects.get(task.projectId)?.status !== 'active') return null;
    return state.sections.get(task.sectionId)?.archivedAt ? null : task;
  }, [queryClient, currentProjectId, focusedTaskId, detailTaskId]);

  // Na server až po krátké pauze v psaní (stejně jako stránka hledání).
  useEffect(() => {
    if (text === settled) return undefined;
    const timer = setTimeout(() => setSettled(text), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [text, settled]);

  // Úkoly hledá server; offline se neptáme vůbec (zůstanou jen projekty a oddíly z cache).
  const wantsTasks = mode === 'main' && online && text.length >= SEARCH_MIN_LENGTH;
  const search = useSearch(wantsTasks ? settled : '');
  const current = wantsTasks && settled === text && !search.isPlaceholderData;
  // Zastaralé výsledky (starší dotaz) nesmí jít otevřít: Enter by skočil jinam, než uživatel píše.
  const fresh = current && search.data ? search.data : null;
  const failed = current && search.isError;
  const waiting = wantsTasks && !fresh && !failed;

  const items = useMemo(() => {
    if (mode === 'newTask') return buildTargetItems({ query: input, projects, currentProjectId });
    if (mode === 'theme' || mode === 'language') {
      return buildOptionItems({
        mode,
        query: input,
        t,
        current: mode === 'theme' ? themePreference : localePreference,
      });
    }
    return buildMainItems({
      query: input,
      projects,
      labels,
      tasks: fresh?.tasks ?? null,
      totalTasks: fresh?.total ?? 0,
      currentProjectId,
      task: targetTask,
      online,
      t,
    });
  }, [
    mode,
    input,
    projects,
    labels,
    currentProjectId,
    targetTask,
    online,
    t,
    themePreference,
    localePreference,
    fresh,
  ]);

  const active = items.find((item) => item.id === activeId) ?? items[0] ?? null;
  const optionId = (id) => `${listId}-${id}`;

  useEffect(() => {
    if (active) document.getElementById(optionId(active.id))?.scrollIntoView({ block: 'nearest' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active?.id]);

  function goTo(nextMode) {
    setMode(nextMode);
    setInput('');
    setSettled('');
    setActiveId(null);
    inputRef.current?.focus();
  }

  /** @param {import('./model.js').PaletteAction} action */
  function choose(action) {
    if (action.type === 'mode') goTo(action.mode);
    else onPerform(action);
  }

  function onKeyDown(event) {
    if (event.nativeEvent.isComposing) return;
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      // Stejná zkratka paletu zavře. Dialog se ještě animuje a zkratky ho už nepovažují za otevřený,
      // proto klávesa nesmí dojít k obsluze `$mod+k` v aplikaci (ta by paletu hned znovu otevřela).
      event.preventDefault();
      event.stopPropagation();
      onClose();
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!items.length) return;
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      const next =
        (items.indexOf(/** @type {any} */ (active)) + delta + items.length) % items.length;
      setActiveId(items[next].id);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (!active) return;
      // Shift+Enter: místo skoku nový úkol (u oddílů a projektů, kde to jde); příkaz bez
      // jiné volby se provede stejně jako Enterem.
      const action = (event.shiftKey && active.alt) || active.action;
      if (action) choose(action);
    } else if (event.key === 'Escape') {
      // Postupně: podrežim → text → zavření (Esc nesmí zahodit víc, než uživatel čeká).
      if (mode !== 'main') {
        event.preventDefault();
        event.stopPropagation();
        goTo('main');
      } else if (input) {
        event.preventDefault();
        event.stopPropagation();
        setInput('');
        setActiveId(null);
      }
    }
  }

  const groups = [];
  for (const item of items) {
    const last = groups.at(-1);
    if (last?.id === item.group) last.items.push(item);
    else groups.push({ id: item.group, label: item.groupLabel, items: [item] });
  }

  const status = statusText({
    t,
    online,
    loadingProjects,
    searching: waiting,
    failed,
    count: items.length,
    mode,
  });
  const empty = !items.length && !loadingProjects && !waiting;
  const modeTitle = {
    newTask: 'palette.mode.newTask',
    theme: 'palette.mode.theme',
    language: 'palette.mode.language',
  }[mode];
  const placeholder =
    mode === 'main'
      ? 'palette.placeholder'
      : mode === 'newTask'
        ? 'palette.placeholder.target'
        : 'palette.placeholder.option';

  return (
    <>
      {mode !== 'main' ? (
        <div className={styles.mode}>
          <button type="button" className={styles.back} onClick={() => goTo('main')}>
            <Icon name="chev-l" />
            {t('palette.back')}
          </button>
          <p className={styles.modeTitle}>{t(modeTitle)}</p>
        </div>
      ) : null}
      <label className={styles.search}>
        <Icon name="search" />
        <span className="sr-only">{t('palette.label')}</span>
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-expanded={items.length > 0}
          aria-controls={items.length ? listId : undefined}
          aria-activedescendant={active ? optionId(active.id) : undefined}
          aria-autocomplete="list"
          aria-describedby={hintId}
          aria-busy={waiting || undefined}
          autoFocus
          autoComplete="off"
          spellCheck={false}
          maxLength={100}
          placeholder={t(placeholder)}
          value={input}
          onChange={(event) => {
            setInput(event.target.value);
            setActiveId(null);
          }}
          onKeyDown={onKeyDown}
        />
      </label>
      {items.length ? (
        <div className={styles.picker} role="listbox" id={listId} aria-label={t('palette.list')}>
          {groups.map((group) => (
            <div key={group.id} role="group" aria-labelledby={optionId(`g-${group.id}`)}>
              <div className={styles.group} id={optionId(`g-${group.id}`)}>
                {group.label}
              </div>
              {group.items.map((item) => (
                // Volba se ovládá z pole hledání (aria-activedescendant), položky samy se nefokusují.
                // eslint-disable-next-line jsx-a11y/click-events-have-key-events
                <div
                  key={item.id}
                  id={optionId(item.id)}
                  role="option"
                  tabIndex={-1}
                  aria-selected={item.id === active?.id}
                  className={cx(styles.option, item.id === active?.id && styles.active)}
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseMove={() => item.id !== active?.id && setActiveId(item.id)}
                  onClick={() => choose(item.action)}
                >
                  <Icon name={item.icon} />
                  <span className={styles.label}>{item.label}</span>
                  {item.hint ? (
                    <span className={styles.hint}>
                      {item.hintPrefix ? <span className="sr-only">{item.hintPrefix} </span> : null}
                      {item.hint}
                    </span>
                  ) : null}
                </div>
              ))}
            </div>
          ))}
        </div>
      ) : empty ? (
        <p className={styles.none}>
          {t(mode === 'newTask' && !text ? 'palette.noTargets' : 'palette.noResults')}
        </p>
      ) : null}
      <p className={styles.status} role="status">
        {status}
      </p>
      <p className={styles.keys} id={hintId}>
        {t(mode === 'main' ? 'palette.hint' : 'palette.hint.mode')}
      </p>
    </>
  );
}
