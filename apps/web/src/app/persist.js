import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';
import { createStore, del, get, set } from 'idb-keyval';
import { OFFLINE_MAX_AGE } from './queryClient.js';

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
  serialize: (data) => data,
  deserialize: (data) => data,
  throttleTime: 1000,
});

/** Mění se, když se změní tvar dat v cache; starou uloženou cache pak zahodí. */
const CACHE_VERSION = 'onward-cache-v1';

/** @type {import('@tanstack/react-query-persist-client').PersistQueryClientOptions['persistOptions']} */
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

/** Odhlášení: smazat data z paměti i ze zařízení (sdílený počítač). */
export async function clearPersistedCache(queryClient) {
  queryClient.getMutationCache().clear();
  queryClient.clear();
  await persister.removeClient();
}
