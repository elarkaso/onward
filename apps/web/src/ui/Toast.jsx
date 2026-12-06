import { useEffect, useRef, useState } from 'react';
import { useT } from '../i18n/index.js';
import { Icon } from './Icon.jsx';
import styles from './Toast.module.css';
import { cx } from './cx.js';

const DURATION_MS = 8000;

/**
 * Toast (`role=status`). Zavře se po 8 s, při najetí myší nebo fokusu se časovač pozastaví.
 * Kontejner `role=status` zůstává v DOM stále, aby ho čtečky spolehlivě ohlašovaly.
 * @param {{ toast: null | { id: number, message: string, tone?: 'info'|'error', actionLabel?: string },
 *   onAction: () => void, onClose: () => void }} props
 */
export function ToastRegion({ toast, onAction, onClose }) {
  const t = useT();
  return (
    <div
      className={styles.region}
      role="status"
      aria-label={t('ui.notifications')}
      aria-live="polite"
      aria-atomic="true"
    >
      {toast ? (
        <ToastItem key={toast.id} toast={toast} onAction={onAction} onClose={onClose} />
      ) : null}
    </div>
  );
}

/** @param {{ toast: NonNullable<Parameters<typeof ToastRegion>[0]['toast']>, onAction: () => void, onClose: () => void }} props */
function ToastItem({ toast, onAction, onClose }) {
  const t = useT();
  const [paused, setPaused] = useState(false);
  const remaining = useRef(DURATION_MS);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    if (paused) return undefined;
    const startedAt = Date.now();
    const timer = setTimeout(() => onCloseRef.current(), remaining.current);
    return () => {
      clearTimeout(timer);
      remaining.current = Math.max(1000, remaining.current - (Date.now() - startedAt));
    };
  }, [paused]);

  return (
    <div
      className={cx(styles.toast, toast.tone === 'error' && styles.error)}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      {toast.tone === 'error' ? <Icon name="alert" size="lg" /> : null}
      <span className={styles.message}>{toast.message}</span>
      {toast.actionLabel ? (
        <button type="button" className={styles.action} onClick={onAction}>
          {toast.actionLabel}
        </button>
      ) : null}
      <button
        type="button"
        className={styles.close}
        aria-label={t('ui.closeNotification')}
        onClick={onClose}
      >
        <Icon name="x" />
      </button>
    </div>
  );
}
