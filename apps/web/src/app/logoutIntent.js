const KEY = 'onward.logout';
const CHANGE = 'onward:logout';

// Token revize zůstane i po potvrzení. Dříve naplánovaný zápis cache pak neprojde.
export const logoutRevision = () => localStorage.getItem(KEY) ?? '';
export const isLogoutPending = (revision = logoutRevision()) => revision.startsWith('pending:');

const ACCOUNT_KEY = 'onward.account';
const accountEpoch = () => localStorage.getItem(ACCOUNT_KEY) ?? '';

/**
 * TS41: identita účtu na zařízení pro příkazy a zápisy do úložiště. Mění ji odhlášení i každé
 * smazání dat zařízení (jiný účet, 401, smazání účtu), a to ve všech kartách naráz
 * (localStorage). Příkaz z karty se starým tokenem se neuloží, nepřevezme ani neodešle.
 * Začíná revizí odhlášení, takže `isLogoutPending` funguje i nad tokenem.
 */
export const accountToken = () => `${logoutRevision()}#${accountEpoch()}`;

/** Smazání dat zařízení: všechno rozpracované pod dosavadním tokenem přestává platit. */
export const advanceAccountEpoch = () => localStorage.setItem(ACCOUNT_KEY, crypto.randomUUID());

/**
 * Patří uložený token (`accountRevision` příkazu) k aktuálnímu účtu? Příkaz uložený před TS41
 * má jen revizi odhlášení.
 * @param {string} stored
 * @param {string} [current]
 */
export const isSameAccount = (stored, current = accountToken()) =>
  stored === current || (!stored.includes('#') && stored === logoutRevision());

/**
 * Jiná karta smazala data zařízení. Ve stejné kartě se nevolá: ta si výsledek řídí sama.
 * @param {() => void} listener
 */
export function subscribeAccountChange(listener) {
  const storage = (/** @type {StorageEvent} */ event) => {
    if (event.key === ACCOUNT_KEY || event.key === null) listener();
  };
  window.addEventListener('storage', storage);
  return () => window.removeEventListener('storage', storage);
}

function writeIntent(revision) {
  localStorage.setItem(KEY, revision);
  window.dispatchEvent(new Event(CHANGE));
}

export function beginLogout() {
  if (!isLogoutPending()) writeIntent(`pending:${crypto.randomUUID()}`);
}

/** @param {string} revision */
export function confirmLogout(revision) {
  if (logoutRevision() === revision) writeIntent(`confirmed:${revision.slice('pending:'.length)}`);
}

/** @param {() => void} listener */
export function subscribeLogout(listener) {
  const storage = (event) => {
    if (event.key === KEY || event.key === null) listener();
  };
  window.addEventListener(CHANGE, listener);
  window.addEventListener('storage', storage);
  return () => {
    window.removeEventListener(CHANGE, listener);
    window.removeEventListener('storage', storage);
  };
}
