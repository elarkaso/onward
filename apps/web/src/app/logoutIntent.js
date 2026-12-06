const KEY = 'onward.logout';
const CHANGE = 'onward:logout';

// Token revize zůstane i po potvrzení. Dříve naplánovaný zápis cache pak neprojde.
export const logoutRevision = () => localStorage.getItem(KEY) ?? '';
export const isLogoutPending = (revision = logoutRevision()) => revision.startsWith('pending:');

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
