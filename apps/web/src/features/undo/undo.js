import { applyChanges } from '@onward/domain';
import { onlineManager, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { patchListStats, projectStateOf, pruneToProject } from '../../api/cache.js';
import { api } from '../../api/client.js';
import { invalidateDerived, keys } from '../../api/keys.js';
import { errorMessage } from '../../errors.js';
import { t } from '../../i18n/index.js';
import { showToast, useUndoStore } from './store.js';

/**
 * Počká, až doběhnou všechny rozdělané mutace (Zpět se nesmí předběhnout se zápisem).
 * @param {import('@tanstack/react-query').QueryClient} queryClient
 * @param {number} [timeoutMs]
 * @returns {Promise<void>}
 */
export function whenMutationsIdle(queryClient, timeoutMs = 10_000) {
  return new Promise((resolve) => {
    if (!queryClient.isMutating()) {
      resolve();
      return;
    }
    const cache = queryClient.getMutationCache();
    const done = () => {
      unsubscribe();
      clearTimeout(timer);
      resolve();
    };
    const unsubscribe = cache.subscribe(() => {
      if (!queryClient.isMutating()) done();
    });
    const timer = setTimeout(done, timeoutMs);
  });
}

/**
 * Vrátí operaci (`POST /api/ops/:opId/undo`) a promítne změny do cachí dotčených projektů.
 * @param {import('@tanstack/react-query').QueryClient} queryClient
 * @param {string | null | undefined} opId
 * @returns {Promise<boolean>} podařilo se?
 */
export async function undoOperation(queryClient, opId) {
  if (!opId) {
    showToast({ message: t('undo.nothing') });
    return false;
  }
  // „Zpět“ potřebuje server (I9: jen poslední operace a jen pokud se data nezměnila).
  if (!onlineManager.isOnline()) {
    showToast({
      message: t('undo.offline'),
      tone: 'error',
    });
    return false;
  }
  await whenMutationsIdle(queryClient);
  try {
    const { changes, projectIds } = await api.post(`/api/ops/${opId}/undo`);
    for (const projectId of projectIds) {
      const old = projectStateOf(queryClient, projectId);
      if (!old) continue;
      const next = pruneToProject(applyChanges(old, changes), projectId);
      if (next.projects.has(projectId)) {
        queryClient.setQueryData(keys.project(projectId), next);
        patchListStats(queryClient, projectId, next);
      } else {
        queryClient.removeQueries({ queryKey: keys.project(projectId), exact: true });
      }
    }
    for (const id of changes.projects?.remove ?? []) {
      queryClient.removeQueries({ queryKey: keys.project(id), exact: true });
    }
    invalidateDerived(queryClient);
    if (useUndoStore.getState().lastOpId === opId) useUndoStore.getState().setLastOpId(null);
    showToast({ message: t('undo.done') });
    return true;
  } catch (error) {
    showToast({ message: errorMessage(error), tone: 'error' });
    return false;
  }
}

/**
 * `undo(opId?)`: bez argumentu vrací poslední operaci (`lastOpId`).
 * @returns {(opId?: string | null) => Promise<boolean>}
 */
export function useUndo() {
  const queryClient = useQueryClient();
  return useCallback(
    (opId) => undoOperation(queryClient, opId ?? useUndoStore.getState().lastOpId),
    [queryClient],
  );
}
