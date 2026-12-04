import { onlineManager, useMutationState } from '@tanstack/react-query';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { COMMAND_KEY } from '../api/useCommand.js';
import { count } from '../format.js';
import { useT } from '../i18n/index.js';
import { Icon } from '../ui/Icon.jsx';
import styles from './ConnectionStatus.module.css';

/** Stav připojení podle prohlížeče (a TanStack Query). */
export function useOnline() {
  return useSyncExternalStore(
    (callback) => onlineManager.subscribe(callback),
    () => onlineManager.isOnline(),
  );
}

/** Kolik změn čeká na odeslání (bez sítě, nebo opakovaně selhává spojení se serverem). */
export function useWaitingChanges() {
  const waiting = useMutationState({
    filters: { mutationKey: COMMAND_KEY, status: 'pending' },
    select: (mutation) => mutation.state.isPaused || mutation.state.failureCount > 0,
  });
  return waiting.filter(Boolean).length;
}

/**
 * N7: lišta stavu připojení. Offline se ukáže hned; čekající změny při připojení
 * až po chvíli, aby neproblikla při každém běžném uložení (to trvá desítky ms).
 */
export function ConnectionStatus() {
  const t = useT();
  const online = useOnline();
  const waiting = useWaitingChanges();
  const [showWaiting, setShowWaiting] = useState(false);

  const pending = online && waiting > 0;
  useEffect(() => {
    if (!pending) return undefined;
    const timer = setTimeout(() => setShowWaiting(true), 1500);
    return () => {
      clearTimeout(timer);
      setShowWaiting(false);
    };
  }, [pending]);

  let message = null;
  if (!online) {
    message = waiting
      ? t('offline.waiting', { count: waiting, changes: count('changes', waiting) })
      : t('offline.idle');
  } else if (pending && showWaiting) {
    message = t('offline.server', { count: waiting, changes: count('changes', waiting) });
  }

  return (
    // Kontejner zůstává v DOM, aby čtečky spolehlivě ohlásily změnu.
    <div role="status" aria-live="polite" className={styles.region}>
      {message ? (
        <div className={styles.bar}>
          <Icon name="alert" />
          <span>{message}</span>
        </div>
      ) : null}
    </div>
  );
}
