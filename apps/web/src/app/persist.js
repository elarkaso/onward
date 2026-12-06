import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';
import { createStore, del, get, set } from 'idb-keyval';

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

export const persister = createAsyncStoragePersister({
  storage: {
    getItem: (key) => get(key, store),
    setItem: (key, value) => set(key, value, store),
    removeItem: (key) => del(key, store),
  },
  key: 'onward-cache',
  serialize: /** @type {(client: PersistedClient) => string} */ (/** @type {unknown} */ (identity)),
  deserialize: /** @type {(data: string) => PersistedClient} */ (/** @type {unknown} */ (identity)),
  throttleTime: 1000,
});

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
