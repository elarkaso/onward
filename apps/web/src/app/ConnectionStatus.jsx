import { onlineManager, useMutationState } from '@tanstack/react-query';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { COMMAND_KEY } from '../api/useCommand.js';
import { commandKey, getCommandStates, subscribeCommandStates } from './commandQueue.js';
import {
  clearRejected,
  describeRejected,
  dismissRejected,
  loadRejected,
  rejectionReason,
  useRejectedCommands,
  watchRejected,
} from './rejectedCommands.js';
import { count } from '../format.js';
import { formatDate, formatTime } from '../i18n/dates.js';
import { useLocale, useT } from '../i18n/index.js';
import { Button } from '../ui/Button.jsx';
import { AppDialog, DialogButtons } from '../ui/Dialog.jsx';
import { Icon } from '../ui/Icon.jsx';
import { usePwaUpdate } from './pwaUpdate.js';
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
 * TS55: seznam odmítnutých změn. Položku jde odstranit jednotlivě i všechny najednou.
 * @param {{ isOpen: boolean, onClose: () => void, entries: import('./rejectedCommands.js').RejectedCommand[] }} props
 */
function RejectedDialog({ isOpen, onClose, entries }) {
  const t = useT();
  const locale = useLocale();
  const body = useRef(/** @type {HTMLDivElement | null} */ (null));
  // Po překreslení seznamu: fokus na tlačítko, které zaujalo místo odstraněné položky (jinak
  // na „Zavřít“), aby se při ovládání klávesnicí neztratil.
  const focusAfterRemoval = (/** @type {number} */ index) =>
    setTimeout(() => {
      const buttons = body.current?.querySelectorAll('li button') ?? [];
      const target = buttons[Math.min(index, buttons.length - 1)] ?? closeButton();
      /** @type {HTMLElement | null} */ (target)?.focus();
    }, 0);
  const closeButton = () =>
    body.current?.closest('[role="dialog"], [role="alertdialog"]')?.querySelector('[data-close]');
  return (
    <AppDialog
      isOpen={isOpen}
      onOpenChange={(open) => !open && onClose()}
      title={t('rejected.title')}
      icon="alert"
      width={520}
    >
      <div ref={body} className={styles.dialogBody}>
        <p>{t('rejected.intro')}</p>
        {/* Změny seznamu (odebrání, nový záznam z jiné karty) čtečka ohlásí. */}
        <ul
          className={styles.list}
          aria-label={t('rejected.list')}
          aria-live="polite"
          aria-relevant="additions removals"
        >
          {entries.map((entry, index) => {
            const item = describeRejected(entry);
            return (
              <li key={entry.id} className={styles.item}>
                <div className={styles.itemText}>
                  <span className={styles.itemName}>{item}</span>
                  <span className={styles.itemReason}>{rejectionReason(entry)}</span>
                  <time className={styles.itemTime} dateTime={new Date(entry.at).toISOString()}>
                    {t('rejected.when', {
                      date: formatDate(entry.at, locale),
                      time: formatTime(entry.at, locale),
                    })}
                  </time>
                </div>
                <Button
                  variant="ghost"
                  aria-label={t('rejected.dismissItem', { item })}
                  onPress={() => {
                    dismissRejected(entry.id);
                    focusAfterRemoval(index);
                  }}
                >
                  {t('rejected.dismiss')}
                </Button>
              </li>
            );
          })}
        </ul>
        {entries.length === 0 ? <p>{t('rejected.empty')}</p> : null}
      </div>
      <DialogButtons>
        <Button
          variant="secondary"
          isDisabled={entries.length === 0}
          onPress={() => {
            clearRejected();
            setTimeout(() => /** @type {HTMLElement | null} */ (closeButton())?.focus(), 0);
          }}
        >
          {t('rejected.clearAll')}
        </Button>
        <Button variant="primary" data-close onPress={onClose}>
          {t('rejected.close')}
        </Button>
      </DialogButtons>
    </AppDialog>
  );
}

/**
 * N7: lišta stavu připojení. Offline se ukáže hned; čekající změny při připojení
 * až po chvíli, aby neproblikla při každém běžném uložení (to trvá desítky ms).
 * TS57: tamtéž trvalá lišta nové verze aplikace (zmizí až s načtením nové verze).
 */
export function ConnectionStatus() {
  const t = useT();
  const online = useOnline();
  const { total, saved, unsaved } = useWaitingChanges();
  const [showWaiting, setShowWaiting] = useState(false);
  const rejected = useRejectedCommands();
  const [listOpen, setListOpen] = useState(false);
  const applyUpdate = usePwaUpdate((state) => state.apply);

  // TS55: seznam odmítnutých změn přežije obnovení stránky; změny z jiných karet se promítnou.
  useEffect(() => {
    void loadRejected();
    return watchRejected();
  }, []);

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
      {applyUpdate ? (
        <div className={`${styles.bar} ${styles.update}`}>
          <Icon name="download" />
          <span>{t('pwa.updateReady')}</span>
          <Button variant="secondary" className={styles.action} onPress={applyUpdate}>
            {t('pwa.reload')}
          </Button>
        </div>
      ) : null}
      {rejected.length ? (
        <div className={`${styles.bar} ${styles.rejected}`}>
          <Icon name="alert" />
          <span>
            {t('rejected.summary', {
              count: rejected.length,
              changes: count('changes', rejected.length),
            })}
          </span>
          <Button variant="ghost" className={styles.action} onPress={() => setListOpen(true)}>
            {t('rejected.open')}
          </Button>
        </div>
      ) : null}
      <RejectedDialog isOpen={listOpen} onClose={() => setListOpen(false)} entries={rejected} />
    </div>
  );
}
