import { useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { api } from '../../api/client.js';
import { invalidateDerived, keys } from '../../api/keys.js';
import { errorMessage } from '../../errors.js';
import { count } from '../../format.js';
import { t } from '../../i18n/index.js';
import { showToast, useUndoStore } from '../undo/store.js';
import { whenMutationsIdle } from '../undo/undo.js';

/**
 * F3: přejmenování a smazání štítku. Mění úkoly v mnoha projektech najednou (i archivovaných),
 * proto jde jen online a přímo přes API, ne přes frontu příkazů projektu. Server je zapíše jako
 * jednu operaci: toast nabídne „Zpět“ a Ctrl+Z ji vrátí. Po změně se obnoví všechny projekty,
 * pohledy, hledání a štítky.
 *
 * Funkce vrací, zda se změna podařila (chybu ukáže toast).
 * @returns {{ rename: (name: string, newName: string, merge: boolean) => Promise<boolean>,
 *   remove: (name: string) => Promise<boolean> }}
 */
export function useLabelActions() {
  const queryClient = useQueryClient();

  /** @param {() => Promise<any>} send @param {(tasks: string) => string} message */
  const perform = useCallback(
    async (send, message) => {
      // Změna štítku se nesmí předběhnout se zápisy úkolů, které ještě odcházejí.
      await whenMutationsIdle(queryClient);
      try {
        const result = await send();
        queryClient.invalidateQueries({ queryKey: keys.projectStates });
        invalidateDerived(queryClient);
        if (result?.opId) useUndoStore.getState().setLastOpId(result.opId);
        const changed = result?.changes?.tasks?.upsert?.length ?? 0;
        showToast({ message: message(count('tasks', changed)), opId: result?.opId ?? null });
        return true;
      } catch (error) {
        showToast({ message: errorMessage(error), tone: 'error' });
        // Server mohl změnu provést a odpověď se ztratila; štítky se načtou znovu.
        queryClient.invalidateQueries({ queryKey: keys.labels });
        return false;
      }
    },
    [queryClient],
  );

  return {
    rename: (name, newName, merge) =>
      perform(
        () => api.patch(`/api/labels/${encodeURIComponent(name)}`, { newName }),
        (tasks) =>
          t(merge ? 'labels.toast.merged' : 'labels.toast.renamed', { name, newName, tasks }),
      ),
    remove: (name) =>
      perform(
        () => api.delete(`/api/labels/${encodeURIComponent(name)}`),
        (tasks) => t('labels.toast.deleted', { name, tasks }),
      ),
  };
}
