import { onlineManager, useMutationState } from '@tanstack/react-query';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { COMMAND_KEY } from '../api/useCommand.js';
import { commandKey, getCommandStates, subscribeCommandStates } from './commandQueue.js';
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

/**
 * Změny, které čekají na odeslání (bez sítě, nebo opakovaně selhává spojení se serverem).
 * `saved` jsou ty, jejichž záznam v zařízení už potvrdila transakce (TS41); `unsaved` ty, které
 * se uložit nepodařilo. Změna, jejíž zápis teprve probíhá, se nepočítá ani do jednoho.
 */
export function useWaitingChanges() {
  const states = useSyncExternalStore(subscribeCommandStates, getCommandStates);
  const waiting = useMutationState({
    filters: { mutationKey: COMMAND_KEY, status: 'pending' },
    select: (mutation) =>
      mutation.state.isPaused || mutation.state.failureCount > 0
        ? states.get(commandKey(/** @type {any} */ (mutation.state.variables)) ?? '')
        : null,
  });
  const queued = waiting.filter((state) => state !== null);
  return {
    total: queued.length,
    saved: queued.filter((state) => state === 'stored').length,
    unsaved: queued.filter((state) => state === 'failed').length,
  };
}

/**
 * N7: lišta stavu připojení. Offline se ukáže hned; čekající změny při připojení
 * až po chvíli, aby neproblikla při každém běžném uložení (to trvá desítky ms).
 */
export function ConnectionStatus() {
  const t = useT();
  const online = useOnline();
  const { total, saved, unsaved } = useWaitingChanges();
  const [showWaiting, setShowWaiting] = useState(false);

  const pending = online && total > 0;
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
    if (unsaved) message = t('offline.unsaved', { changes: count('changes', unsaved) });
    else if (saved)
      message = t('offline.waiting', { count: saved, changes: count('changes', saved) });
    else message = t('offline.idle');
  } else if (pending && showWaiting) {
    message = t('offline.server', { count: total, changes: count('changes', total) });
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
