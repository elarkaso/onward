import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';
import { createStore, del, get, set } from 'idb-keyval';
import { isLogoutPending, logoutRevision } from './logoutIntent.js';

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
      if (revision?.cache === cacheGeneration && revision.logout === logoutRevision()) {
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

/** @type {import('@tanstack/react-query-persist-client').Persister} */
export const persister = {
  persistClient(client) {
    const logout = logoutRevision();
    if (isLogoutPending(logout)) return;
    revisions.set(client, { cache: cacheGeneration, logout });
    return asyncPersister.persistClient(client);
  },
  async restoreClient() {
    const revision = logoutRevision();
    if (isLogoutPending(revision)) return;
    const restored = await asyncPersister.restoreClient();
    if (logoutRevision() !== revision || !restored) return;
    // Po restartu už ani požadavek za letu, ani jeho časovač neběží.
    const optimisticProjects = new Set();
    for (const mutation of restored.clientState.mutations) {
      if (mutation.state.status !== 'pending') continue;
      mutation.state.isPaused = true;
      const variables =
        /** @type {{ projectId?: string, targetProjectId?: string } | undefined} */ (
          mutation.state.variables
        );
      if (variables?.projectId) optimisticProjects.add(variables.projectId);
      if (variables?.targetProjectId) optimisticProjects.add(variables.targetProjectId);
    }
    // Snímek může předcházet poslednímu zápisu na server (např. archivaci oddílu).
    // Při otevření projektu ho ověřit, pokud by čtení nepřepsalo dosud neodeslanou změnu.
    for (const query of restored.clientState.queries) {
      const [type, id] = query.queryKey;
      if (type === 'project' && !optimisticProjects.has(id)) query.state.isInvalidated = true;
    }
    return restored;
  },
  removeClient() {
    cacheGeneration++;
    return asyncPersister.removeClient();
  },
};

/** Mění se, když se změní tvar dat v cache; starou uloženou cache pak zahodí. */
const CACHE_VERSION = 'onward-cache-v1';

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
  await persister.removeClient();
}
