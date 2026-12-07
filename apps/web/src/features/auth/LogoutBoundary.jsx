import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import {
  confirmLogout,
  isLogoutPending,
  logoutRevision,
  subscribeAccountChange,
  subscribeLogout,
} from '../../app/logoutIntent.js';
import { resetUserState } from '../../app/resetUserState.js';
import { useT } from '../../i18n/index.js';
import { Button } from '../../ui/Button.jsx';
import styles from './Login.module.css';
import { finishSignOut } from './session.js';

let attempt;

/**
 * @param {import('@tanstack/react-query').QueryClient} client
 * @param {string} revision
 */
function retryLogout(client, revision) {
  if (attempt?.revision === revision) return attempt.promise;
  const revoke = async () => {
    if (logoutRevision() !== revision) return;
    await finishSignOut(client);
    if (!navigator.onLine || logoutRevision() !== revision) return;
    const response = await fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'same-origin',
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
    });
    if (response.status !== 204) return;
    confirmLogout(revision);
  };
  // Souběžné karty nesmí poslat druhé odhlášení až po novém přihlášení.
  const operation = navigator.locks ? navigator.locks.request('onward.logout', revoke) : revoke();
  const promise = operation.finally(() => {
    if (attempt?.promise === promise) attempt = undefined;
  });
  attempt = { revision, promise };
  return promise;
}

/**
 * Nepřipojí databázi dotazů ani router, dokud server odhlášení nepotvrdí.
 * @param {{ client: import('@tanstack/react-query').QueryClient, children: import('react').ReactNode }} props
 */
export function LogoutBoundary({ client, children }) {
  const t = useT();
  const revision = useSyncExternalStore(subscribeLogout, logoutRevision);
  const pending = isLogoutPending(revision);
  const [applied, setApplied] = useState(revision);
  const retry = useCallback(
    () => retryLogout(client, revision).catch(() => {}),
    [client, revision],
  );

  // TS41: jiná karta smazala data zařízení (jiný účet, 401). Data a čekající příkazy v paměti
  // této karty patří předchozímu přihlášení a nesmí se odeslat pod novým.
  // TS51: totéž platí pro stav rozhraní (toast, `lastOpId`, odmítnuté změny). Zařízení už vymazala
  // karta, která účet změnila, a mohla do něj zapsat nové přihlášení, proto jen paměť této karty.
  useEffect(
    () =>
      subscribeAccountChange(() => {
        void resetUserState({ device: false });
        void client.cancelQueries().then(() => {
          client.clear();
        });
      }),
    [client],
  );

  useEffect(() => {
    if (pending) {
      void retry();
      window.addEventListener('online', retry);
      return () => window.removeEventListener('online', retry);
    }
    if (applied !== revision) {
      // I v jiné kartě vyřadit starou cache v paměti. Původní pokus už smazal IndexedDB.
      void resetUserState({ device: false });
      let active = true;
      void client.cancelQueries().then(() => {
        if (!active) return;
        client.clear();
        setApplied(revision);
      });
      return () => {
        active = false;
      };
    }
  }, [applied, client, pending, retry, revision]);

  if (!pending && applied === revision) return children;
  return (
    <main className={styles.page}>
      <section className={styles.card}>
        <h1 className={styles.title}>{t('auth.logoutPending')}</h1>
        <p role="status">{t('auth.logoutPendingHint')}</p>
        {pending ? <Button onPress={retry}>{t('app.retry')}</Button> : null}
      </section>
    </main>
  );
}
