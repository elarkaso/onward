import { clear, createStore, del, entries, set } from 'idb-keyval';
import { useMemo } from 'react';
import { create } from 'zustand';
import { projectDocsFromLists } from '../api/cache.js';
import { errorMessage } from '../errors.js';
import { t } from '../i18n/index.js';

/**
 * TS55: seznam definitivně odmítnutých příkazů (server je odmítl, nebo už je nelze opakovat).
 * Příkaz po odmítnutí z fronty zmizí (`discardCommand`), proto se změna, o kterou uživatel přišel,
 * zapíše sem: typ akce, název položky (z proměnných příkazu nebo uložené cache, tedy bez serveru),
 * kód chyby a čas. Seznam žije v zařízení (IndexedDB) a patří účtu (`owner`), takže jiný účet
 * ho nevidí. Mazání: výslovně (`dismissRejected`, `clearRejected`) a při odhlášení, odvolání
 * přihlášení a změně účtu (`resetUserState`).
 */

/** Id posledního přihlášeného uživatele v tomto zařízení (komu patří uložená cache). */
export const LAST_USER_KEY = 'onward.lastUser';
/** Kolik odmítnutých změn zařízení drží (nejstarší se zahazují). */
export const MAX_REJECTED = 50;

/** Vlastník seznamu = uživatel, kterému zařízení patří; spolehlivě známý i při obnově fronty po reloadu. */
export const deviceOwner = () => localStorage.getItem(LAST_USER_KEY) ?? '';

/**
 * @typedef {{ id: string, owner: string, type: string, title: string | null, code: string,
 *   quota?: string, plan?: string, at: number }} RejectedCommand
 */

export const useRejectedStore = create(() => ({
  /** @type {RejectedCommand[]} nejnovější první */
  entries: [],
}));

const TICK_KEY = 'onward.rejected';
let db;
/** Úložiště vzniká až při prvním použití (modul se importuje i tam, kde IndexedDB není potřeba). */
const store = () => (db ??= createStore('onward-rejected', 'rejected'));

/** Čas záznamu je v jedné kartě striktně rostoucí, aby pořadí v seznamu bylo jednoznačné. */
let lastAt = 0;

/** Mění se při smazání stavu uživatele: zápisy, které ho nepřežily, se už neprovedou. */
let generation = 0;
/** Zápisy do IndexedDB jdou za sebou (smazání nepředběhne zápis). */
/** @type {Promise<unknown>} */
let chain = Promise.resolve();
/** Záznamy, které se nepodařilo uložit do zařízení: zůstanou aspoň v paměti, i když se seznam znovu načte. */
const unsaved = new Map();

/** @param {() => Promise<unknown>} operation */
function enqueue(operation) {
  const next = chain.then(operation, operation);
  chain = next.catch(() => {});
  return next;
}

const newestFirst = (/** @type {RejectedCommand} */ a, /** @type {RejectedCommand} */ b) =>
  b.at - a.at;

/** Nejvýše `MAX_REJECTED` nejnovějších záznamů jednoho vlastníka. */
function capped(/** @type {RejectedCommand[]} */ list) {
  return list.sort(newestFirst).slice(0, MAX_REJECTED);
}

/** Ostatní karty si seznam načtou znovu (`storage` se v kartě, která zapisuje, nespouští). */
function notifyOtherTabs() {
  try {
    localStorage.setItem(TICK_KEY, crypto.randomUUID());
  } catch {
    // Bez localStorage zůstanou ostatní karty u svého seznamu až do dalšího načtení.
  }
}

/** Zapíše záznam do zařízení a zahodí nejstarší nad limit. */
async function persist(/** @type {RejectedCommand} */ entry, /** @type {number} */ started) {
  try {
    await set(entry.id, entry, store());
    const mine = (await entries(store())).filter(([, value]) => value.owner === entry.owner);
    const newest = new Set(
      mine
        .map(([, value]) => /** @type {RejectedCommand} */ (value))
        .sort(newestFirst)
        .slice(0, MAX_REJECTED)
        .map((value) => value.id),
    );
    await Promise.all(
      mine.filter(([key]) => !newest.has(String(key))).map(([key]) => del(key, store())),
    );
    unsaved.delete(entry.id);
    if (started === generation) notifyOtherTabs();
  } catch (error) {
    console.error('Rejected change could not be saved on this device.', error);
    if (started === generation) unsaved.set(entry.id, entry);
  }
}

/**
 * Přidá odmítnutý příkaz do seznamu (hned v paměti, pak do zařízení).
 * @param {Omit<RejectedCommand, 'owner' | 'at'> & { owner?: string, at?: number }} fields
 * @returns {RejectedCommand}
 */
export function addRejected(fields) {
  /** @type {RejectedCommand} */
  const entry = {
    owner: deviceOwner(),
    at: (lastAt = Math.max(lastAt + 1, Date.now())),
    ...fields,
  };
  const started = generation;
  useRejectedStore.setState((state) => ({
    entries: capped([entry, ...state.entries.filter((other) => other.id !== entry.id)]),
  }));
  void enqueue(() => (started === generation ? persist(entry, started) : Promise.resolve()));
  return entry;
}

/** @param {string} id */
export function dismissRejected(id) {
  const started = generation;
  unsaved.delete(id);
  useRejectedStore.setState((state) => ({ entries: state.entries.filter((e) => e.id !== id) }));
  void enqueue(async () => {
    if (started !== generation) return;
    await del(id, store());
    notifyOtherTabs();
  }).catch((error) => console.error('Rejected change could not be removed.', error));
}

/** Vymaže celý seznam aktuálního účtu. */
export function clearRejected() {
  const started = generation;
  const owner = deviceOwner();
  const ids = useRejectedStore
    .getState()
    .entries.filter((e) => e.owner === owner)
    .map((e) => e.id);
  for (const id of ids) unsaved.delete(id);
  useRejectedStore.setState((state) => ({
    entries: state.entries.filter((e) => e.owner !== owner),
  }));
  void enqueue(async () => {
    if (started !== generation) return;
    const stored = await entries(store());
    await Promise.all(
      stored.filter(([, value]) => value.owner === owner).map(([key]) => del(key, store())),
    );
    notifyOtherTabs();
  }).catch((error) => console.error('Rejected changes could not be cleared.', error));
}

/**
 * Načte seznam aktuálního účtu ze zařízení (po obnově stránky, nebo když ho změnila jiná karta).
 */
export function loadRejected() {
  const started = generation;
  return /** @type {Promise<void>} */ (
    enqueue(async () => {
      const stored = await entries(store());
      if (started !== generation) return;
      const owner = deviceOwner();
      const mine = [
        ...stored.map(([, value]) => /** @type {RejectedCommand} */ (value)),
        ...unsaved.values(),
      ].filter((entry) => entry.owner === owner);
      const unique = [...new Map(mine.map((entry) => [entry.id, entry])).values()];
      useRejectedStore.setState({ entries: capped(unique) });
    })
  ).catch((error) => console.error('Rejected changes could not be loaded.', error));
}

/**
 * Sleduje změny seznamu z jiných karet. Vrací funkci pro odhlášení odběru.
 * @returns {() => void}
 */
export function watchRejected() {
  const onStorage = (/** @type {StorageEvent} */ event) => {
    if (event.key === TICK_KEY) void loadRejected();
  };
  window.addEventListener('storage', onStorage);
  return () => window.removeEventListener('storage', onStorage);
}

/**
 * Smaže seznam z paměti i ze zařízení (odhlášení, jiný účet). `device: false` jen z paměti:
 * zařízení už smazala jiná karta a mezitím v něm mohl vzniknout seznam nového přihlášení.
 * @param {{ device?: boolean }} [options]
 */
export async function resetRejected({ device = true } = {}) {
  generation++;
  unsaved.clear();
  useRejectedStore.setState({ entries: [] });
  if (!device) return;
  try {
    await enqueue(() => clear(store()));
  } catch (error) {
    console.error('Rejected changes could not be cleared on this device.', error);
  }
}

/** Záznamy aktuálního účtu pro komponenty (nejnovější první). */
export function useRejectedCommands() {
  const all = useRejectedStore((state) => state.entries);
  const owner = deviceOwner();
  return useMemo(() => all.filter((entry) => entry.owner === owner), [all, owner]);
}

// ---------------------------------------------------------------------------------------
// Popis příkazu bez serveru
// ---------------------------------------------------------------------------------------

/** Název položky z uložené cache (projekt, oddíl, úkol podle id), nebo `undefined`. */
function cachedTitle(queryClient, id) {
  if (!id) return undefined;
  for (const [, state] of queryClient.getQueriesData({ queryKey: ['project'] })) {
    const doc = state?.tasks?.get(id) ?? state?.sections?.get(id) ?? state?.projects?.get(id);
    if (doc) return doc.title ?? doc.name;
  }
  return projectDocsFromLists(queryClient).get(id)?.name;
}

/**
 * Název položky, které se příkaz týká: z cache (aktuální název), jinak ze vstupu příkazu
 * (`title` / `name` nové položky nebo přejmenování). Bez serveru; `null` = neznámý.
 * @param {import('@tanstack/react-query').QueryClient} queryClient
 * @param {import('../api/useCommand.js').CommandVariables} variables
 * @returns {string | null}
 */
export function commandTitle(queryClient, variables) {
  const input = variables.input ?? {};
  const title = cachedTitle(queryClient, input.id) ?? input.title ?? input.name;
  return typeof title === 'string' && title.trim() ? title.trim() : null;
}

/** Věta „Úprava úkolu „Název““ nebo jen název akce, když položku neznáme. */
export function describeRejected(/** @type {Pick<RejectedCommand, 'type' | 'title'>} */ entry) {
  const key = `rejected.type.${entry.type}`;
  const action = t(t(key) === key ? 'rejected.type.unknown' : key);
  return entry.title ? t('rejected.item', { action, title: entry.title }) : action;
}

/** Důvod odmítnutí podle uloženého kódu chyby (F1: limit tarifu podle `plan`). */
export function rejectionReason(
  /** @type {Pick<RejectedCommand, 'code' | 'quota' | 'plan'>} */ entry,
) {
  const issue = { quota: entry.quota, ...(entry.plan ? { plan: entry.plan } : {}) };
  return errorMessage({ code: entry.code, issues: entry.quota ? [issue] : [] });
}

/**
 * Zapíše definitivně odmítnutý příkaz.
 * @param {import('@tanstack/react-query').QueryClient} queryClient
 * @param {import('../api/useCommand.js').CommandVariables} variables
 * @param {any} error
 */
export function recordRejectedCommand(queryClient, variables, error) {
  return addRejected({
    id: variables.requestId ?? variables.queueKey ?? crypto.randomUUID(),
    type: variables.type,
    title: commandTitle(queryClient, variables),
    code: error?.code ?? 'INTERNAL',
    quota: error?.issues?.[0]?.quota,
    plan: error?.issues?.[0]?.plan,
  });
}
