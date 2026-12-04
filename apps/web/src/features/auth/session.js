import { keys } from '../../api/keys.js';
import { clearPersistedCache } from '../../app/persist.js';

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
  queryClient.setQueryData(keys.me, user);
}

/** Po odhlášení nebo smazání účtu: data i čekající změny pryč z paměti i ze zařízení. */
export async function finishSignOut(queryClient, { forget = false } = {}) {
  await clearPersistedCache(queryClient);
  if (forget) localStorage.removeItem(LAST_USER_KEY);
  queryClient.setQueryData(keys.me, null);
}
