import { create } from 'zustand';

let nextToastId = 1;

/**
 * Stav „Zpět“: aktuální toast a id poslední operace (`lastOpId`) pro Ctrl+Z.
 * @typedef {{ id: number, message: string, tone: 'info' | 'error', opId: string | null,
 *   actionLabel?: string }} ToastState
 */
export const useUndoStore = create((set) => ({
  /** @type {ToastState | null} */
  toast: null,
  /** @type {string | null} */
  lastOpId: null,
  /**
   * @param {{ message: string, tone?: 'info' | 'error', opId?: string | null }} toast
   */
  showToast: ({ message, tone = 'info', opId = null }) =>
    set({
      toast: {
        id: nextToastId++,
        message,
        tone,
        opId,
        actionLabel: opId ? 'Zpět' : undefined,
      },
    }),
  dismissToast: () => set({ toast: null }),
  setLastOpId: (lastOpId) => set({ lastOpId }),
}));

/** Zkratka pro kód mimo React (mutace, undo). */
export const showToast = (toast) => useUndoStore.getState().showToast(toast);
