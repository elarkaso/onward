import { hashKey } from '@tanstack/react-query';
import { keys } from '../../api/keys.js';
import { clearPersistedCache, persister } from '../../app/persist.js';
import { useUiStore } from '../../app/uiStore.js';

/** Id posledního přihlášeného uživatele v tomto zařízení (komu patří uložená cache). */
const LAST_USER_KEY = 'onward.lastUser';

/**
 * Po přihlášení nebo registraci: uložená cache (N7) patří poslednímu uživateli zařízení,
 * jiný účet začíná načisto. Pak uložit uživatele, ať AuthGate pustí dál.
 */
export async function finishSignIn(queryClient, user) {
  if (localStorage.getItem(LAST_USER_KEY) !== user.id) {
    await clearPersistedCache(queryClient);
    localStorage.setItem(LAST_USER_KEY, user.id);
  }
  useUiStore.setState({ sessionRevoked: false });
  queryClient.setQueryData(keys.me, user);
}

/** Po odhlášení nebo smazání účtu: data i čekající změny pryč z paměti i ze zařízení. */
export async function finishSignOut(queryClient, { forget = false } = {}) {
  await clearPersistedCache(queryClient);
  if (forget) localStorage.removeItem(LAST_USER_KEY);
  queryClient.setQueryData(keys.me, null);
}

/**
 * TS3: 401 mimo `/api/auth/*` (odvolané nebo vypršelé přihlášení). Data i čekající změny
 * pryč z paměti i ze zařízení jako při odhlášení: „Odhlásit ostatní zařízení“ má chránit
 * právě data v cizím zařízení. Čekající změny by server stejně odmítl (401).
 *
 * Pořadí: nejdřív `me = null` na existujícím dotazu, ať AuthGate přesměruje na /login
 * (`queryClient.clear()` by dotaz odstranil a pozorovatelé by o změně nevěděli), potom
 * zbytek cache a uložená kopie. `lastUser` zůstává: přihlášení stejným účtem nic dalšího nemaže.
 * @param {import('@tanstack/react-query').QueryClient} queryClient
 * @param {string} code `SESSION_REVOKED` = přihlášení vypnula změna hesla nebo jiné zařízení
 */
export async function signOutOnUnauthorized(queryClient, code) {
  if (code === 'SESSION_REVOKED') useUiStore.setState({ sessionRevoked: true });
  queryClient.setQueryData(keys.me, null);
  queryClient.getMutationCache().clear();
  const me = hashKey(keys.me);
  queryClient.removeQueries({ predicate: (query) => query.queryHash !== me });
  await persister.removeClient();
}
