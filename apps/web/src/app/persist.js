import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';
import { hydrate, onlineManager } from '@tanstack/react-query';
import { createStore, del, get, set } from 'idb-keyval';
import { COMMAND_KEY, reapplyCommands } from '../api/useCommand.js';
import { claimCommands, clearCommands, commandKey, onOwnerGone } from './commandQueue.js';
import { accountToken, advanceAccountEpoch, isLogoutPending } from './logoutIntent.js';

/** Jak dlouho drží zařízení data pro práci offline (N7). */
export const OFFLINE_MAX_AGE = 7 * 24 * 60 * 60 * 1000;

/**
 * Typy knihovny předpokládají text (`string`); do IndexedDB ukládáme objekty přímo, takže
 * `serialize` / `deserialize` jsou identita a typ se přetypovává přes `unknown`.
 * @template T
 * @param {T} value
 * @returns {T}
 */
const identity = (value) => value;

/** @typedef {import('@tanstack/react-query-persist-client').PersistedClient} PersistedClient */

/**
 * N7: uložená cache v IndexedDB.
 *
 * Proč IndexedDB a ne localStorage: localStorage má limit ~5 MB a ukládá jen text.
 * IndexedDB uloží objekty přímo (structured clone), včetně `Map`, ve kterých držíme
 * stav projektu (`createState`). Proto `serialize`/`deserialize` nic nepřevádí.
 */
const store = createStore('onward', 'query-cache');
let cacheGeneration = 0;
const revisions = new WeakMap();

const asyncPersister = createAsyncStoragePersister({
  storage: {
    getItem: (key) => get(key, store),
    setItem(key, value) {
      const state = /** @type {PersistedClient} */ (/** @type {unknown} */ (value));
      const revision = revisions.get(state);
      // Throttle může doběhnout i po smazání uložených dat nebo odhlášení z druhé karty.
      if (revision?.cache === cacheGeneration && revision.logout === accountToken()) {
        return set(key, state, store);
      }
    },
    removeItem: (key) => del(key, store),
  },
  key: 'onward-cache',
  serialize: /** @type {(client: PersistedClient) => string} */ (/** @type {unknown} */ (identity)),
  deserialize: /** @type {(data: string) => PersistedClient} */ (/** @type {unknown} */ (identity)),
  throttleTime: 1000,
});

/** Mění se, když se změní tvar dat v cache; starou uloženou cache pak zahodí. */
const CACHE_VERSION = 'onward-cache-v1';

/**
 * Hotová mutace pro `hydrate`: čeká a po připojení se odešle (po restartu už žádný požadavek
 * za letu ani jeho časovač neběží).
 * @param {import('./commandQueue.js').QueuedCommand} command
 */
function dehydratedMutation({ variables, seq }) {
  return {
    mutationKey: [...COMMAND_KEY, variables.type],
    scope: { id: variables.projectId ?? 'orphan' },
    state: {
      context: undefined,
      data: undefined,
      error: null,
      failureCount: 0,
      failureReason: null,
      isPaused: true,
      status: /** @type {const} */ ('pending'),
      variables,
      submittedAt: Math.floor(seq / 1000),
    },
  };
}

/** Příkazy z fronty, jejichž změnu ještě nemá obnovená cache; `startQueuedCommands` je promítne. */
let unreflected = [];

/** @type {import('@tanstack/react-query-persist-client').Persister} */
export const persister = {
  persistClient(client) {
    const logout = accountToken();
    if (isLogoutPending(logout)) return;
    revisions.set(client, { cache: cacheGeneration, logout });
    return asyncPersister.persistClient(client);
  },
  async restoreClient() {
    const revision = accountToken();
    if (isLogoutPending(revision)) return;
    const stored = await asyncPersister.restoreClient();
    if (accountToken() !== revision) return;
    // Cache má omezenou životnost a verzi; fronta ne (TS41). Prošlou cache zahodit tady,
    // aby ji knihovna nezahodila i s frontou.
    const fresh =
      stored && stored.buster === CACHE_VERSION && Date.now() - stored.timestamp <= OFFLINE_MAX_AGE;
    const restored = fresh ? stored : undefined;
    if (stored && !fresh) await persister.removeClient();
    /** @type {Awaited<ReturnType<typeof claimCommands>>} */
    let queue;
    try {
      // Pořadí a obsah určuje fronta. Mutace z dřívějšího snímku (před TS41) se do ní převedou.
      queue = await claimCommands(
        (stored?.clientState.mutations ?? [])
          .filter(({ state }) => state.status === 'pending')
          .map(({ state }) => ({ variables: /** @type {any} */ (state.variables) })),
      );
    } catch (error) {
      console.error('Offline queue is unavailable, using the saved cache only.', error);
      return restored && keepStoredMutations(restored);
    }
    if (accountToken() !== revision) return;

    const reflected = new Set(restored ? queue.migrated : []);
    for (const { state } of restored?.clientState.mutations ?? []) {
      const key = commandKey(/** @type {any} */ (state.variables));
      if (key && /** @type {any} */ (state.context)?.applied) reflected.add(key);
    }
    unreflected = queue.commands.filter(({ key }) => !reflected.has(key));
    const base =
      restored ??
      (queue.commands.length
        ? {
            buster: CACHE_VERSION,
            timestamp: Date.now(),
            clientState: { queries: [], mutations: [] },
          }
        : undefined);
    if (!base) return;
    base.clientState.mutations = queue.commands.map(dehydratedMutation);
    // Snímek může předcházet poslednímu zápisu na server (např. archivaci oddílu).
    // Při otevření projektu ho ověřit, pokud by čtení nepřepsalo dosud neodeslanou změnu.
    const optimisticProjects = new Set();
    for (const { variables } of queue.commands) {
      if (variables.projectId) optimisticProjects.add(variables.projectId);
      if (variables.targetProjectId) optimisticProjects.add(variables.targetProjectId);
    }
    for (const query of base.clientState.queries) {
      const [type, id] = query.queryKey;
      if (type === 'project' && !optimisticProjects.has(id)) query.state.isInvalidated = true;
    }
    return base;
  },
  /** Jen uložená cache. Fronta čekajících příkazů se maže výhradně přes `clearDeviceData`. */
  removeClient() {
    cacheGeneration++;
    return asyncPersister.removeClient();
  },
};

/** Fronta nejde otevřít: mutace ze snímku se aspoň obnoví tak, jak je uložila starší verze. */
function keepStoredMutations(/** @type {PersistedClient} */ restored) {
  for (const mutation of restored.clientState.mutations) mutation.state.isPaused = true;
  return restored;
}

/** @type {import('@tanstack/react-query-persist-client').PersistQueryClientProviderProps['persistOptions']} */
export const persistOptions = {
  persister,
  maxAge: OFFLINE_MAX_AGE,
  buster: CACHE_VERSION,
  dehydrateOptions: {
    // Úspěšná data kromě výsledků hledání (ty jsou jednorázové).
    shouldDehydrateQuery: (query) =>
      query.state.status === 'success' && query.queryKey[0] !== 'search',
    // Všechny nedokončené příkazy: čekající bez sítě i ty, které právě odcházely.
    shouldDehydrateMutation: (mutation) => mutation.state.status === 'pending',
  },
};

/**
 * Odhlášení: smazat data z paměti i ze zařízení (sdílený počítač).
 * @param {import('@tanstack/react-query').QueryClient} queryClient
 */
export async function clearPersistedCache(queryClient) {
  queryClient.getMutationCache().clear();
  queryClient.clear();
  await clearDeviceData();
}

/** Odhlášení a jiný účet: z IndexedDB pryč cache i fronta čekajících příkazů (TS3, TS41). */
export async function clearDeviceData() {
  // Nejdřív zneplatnit identitu ve všech kartách: jejich zápisy a odesílání už neprojdou.
  advanceAccountEpoch();
  unreflected = [];
  await Promise.all([persister.removeClient(), clearCommands()]);
}

/**
 * Po obnově cache: do ní promítne příkazy, které snímek ještě neobsahuje (zavření karty hned
 * po úpravě předběhlo zápis cache), a odešle frontu.
 * @param {import('@tanstack/react-query').QueryClient} queryClient
 */
export async function startQueuedCommands(queryClient) {
  const commands = unreflected;
  unreflected = [];
  if (isLogoutPending()) return;
  await reapplyCommands(queryClient, commands);
  watchOrphanedCommands(queryClient);
  void queryClient.resumePausedMutations();
}

/**
 * Obnova cache selhala: frontu to nesmí zablokovat.
 * @param {import('@tanstack/react-query').QueryClient} queryClient
 */
export async function recoverQueuedCommands(queryClient) {
  watchOrphanedCommands(queryClient);
  await adoptQueuedCommands(queryClient);
}

/**
 * Převezme příkazy karet, které už neběží, a odešle je. Zápis jejich změn do zobrazených dat
 * se neopakuje: po odeslání je sloučí odpověď serveru.
 * @param {import('@tanstack/react-query').QueryClient} queryClient
 */
export async function adoptQueuedCommands(queryClient) {
  const revision = accountToken();
  if (isLogoutPending(revision)) return;
  const { commands } = await claimCommands();
  if (!commands.length || accountToken() !== revision) return;
  hydrate(queryClient, { queries: [], mutations: commands.map(dehydratedMutation) });
  void queryClient.resumePausedMutations();
}

let watching = false;

/** Karta, která příkazy založila, mohla být zavřena offline; po připojení je dokončí jiná. */
function watchOrphanedCommands(
  /** @type {import('@tanstack/react-query').QueryClient} */ queryClient,
) {
  if (watching) return;
  watching = true;
  const adopt = () => void adoptQueuedCommands(queryClient).catch(() => {});
  onOwnerGone(() => {
    // Při offline reloadu se zámek na chvíli uvolní. Nechat nové stránce obnovit její frontu;
    // jiná karta ji převezme až ve chvíli, kdy ji může odeslat.
    if (onlineManager.isOnline()) adopt();
  });
  window.addEventListener('online', adopt);
}
