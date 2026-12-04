import { create } from 'zustand';
import { t } from '../../i18n/index.js';

let nextToastId = 1;

/**
 * Stav „Zpět“: aktuální toast a id poslední operace (`lastOpId`) pro Ctrl+Z.
 * @typedef {{ id: number, message: string, tone: 'info' | 'error', opId: string | null,
 *   actionLabel?: string, onAction?: () => void }} ToastState
 */
export const useUndoStore = create((set) => ({
  /** @type {ToastState | null} */
  toast: null,
  /** @type {string | null} */
  lastOpId: null,
  /**
   * Akce toastu je „Zpět“ (s `opId`), nebo vlastní `action` (např. „Načíst“ novou verzi).
   * @param {{ message: string, tone?: 'info' | 'error', opId?: string | null,
   *   action?: { label: string, run: () => void } }} toast
   */
  showToast: ({ message, tone = 'info', opId = null, action }) =>
    set({
      toast: {
        id: nextToastId++,
        message,
        tone,
        opId,
        actionLabel: action?.label ?? (opId ? t('undo.action') : undefined),
        onAction: action?.run,
      },
    }),
  dismissToast: () => set({ toast: null }),
  setLastOpId: (lastOpId) => set({ lastOpId }),
}));

/** Zkratka pro kód mimo React (mutace, undo). */
export const showToast = (toast) => useUndoStore.getState().showToast(toast);
