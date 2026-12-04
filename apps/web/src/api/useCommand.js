import { applyChanges, createState, DomainError, executeCommand } from '@onward/domain';
import { MutationObserver, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { errorMessage } from '../errors.js';
import { showToast, useUndoStore } from '../features/undo/store.js';
import {
  applyChangesToLists,
  locateProjectId,
  mergeServerChanges,
  patchListStats,
  projectDocsFromLists,
  projectStateOf,
  pruneToProject,
  restoreSnapshot,
  takeSnapshot,
} from './cache.js';
import { request } from './client.js';
import { HTTP } from './http.js';
import { keys } from './keys.js';

/** Rozdělané scope, ve kterých některý příkaz selhal: po dokončení fronty se data načtou znovu. */
const dirtyScopes = new Set();

/**
 * Doménový stav pro příkazy na úrovni projektů: všechny projekty ze seznamů + (je-li načten)
 * oddíly a úkoly daného projektu.
 */
function projectLevelState(queryClient, projectId) {
  const docs = projectDocsFromLists(queryClient);
  const own = projectStateOf(queryClient, projectId);
  const projects = new Map(docs);
  const ownProject = own?.projects.get(projectId);
  if (ownProject) projects.set(projectId, ownProject);
  return { projects, sections: own?.sections ?? new Map(), tasks: own?.tasks ?? new Map() };
}

/** Pro přesun do jiného projektu (D3): zdrojový stav + cílový projekt a jeho oddíly ze seznamu. */
function withTargetProject(queryClient, state, targetProjectId) {
  const lists = queryClient.getQueriesData({ queryKey: keys.allProjects });
  const summary = lists.flatMap(([, list]) => list ?? []).find((p) => p._id === targetProjectId);
  if (!summary) return state;
  const projects = new Map(state.projects);
  projects.set(targetProjectId, { ...summary, stats: undefined, sections: undefined });
  const sections = new Map(state.sections);
  for (const section of summary.sections ?? []) sections.set(section._id, section);
  return { ...state, projects, sections };
}

/**
 * Spustí příkaz: okamžitě ho provede nad cache (optimisticky) a odešle na server.
 * Mutace jednoho projektu odcházejí v pořadí (`scope`). Nikdy nevyhazuje výjimku:
 * vrací `{ ok: true, data, changes, input }` nebo `{ ok: false, error }`; chybu ukáže jako toast ⚠.
 *
 * @param {import('@tanstack/react-query').QueryClient} queryClient
 * @param {string} type klíč z `COMMANDS`
 * @param {any} rawInput vstup příkazu (jako v doméně)
 * @param {{ message?: string | ((ctx: { input: any, changes: any }) => string | null),
 *   targetProjectId?: string }} [options]
 */
export function runCommand(queryClient, type, rawInput, options = {}) {
  const projectId = locateProjectId(queryClient, type, rawInput);
  const projectLevel = type.startsWith('project.');
  const scopeId = projectId ?? 'orphan';
  /** @type {{ input: any, changes: any } | undefined} */
  let prepared;

  const pendingInScope = () =>
    queryClient.isMutating({ predicate: (m) => m.options.scope?.id === scopeId });

  /** Splní se, jakmile je optimistická změna v cache (nebo příkaz selhal před odesláním). */
  let markApplied;
  const applied = new Promise((resolve) => {
    markApplied = resolve;
  });

  const optimistic = async () => {
    if (!projectId) throw new DomainError('NOT_FOUND', 'project not located');
    await Promise.all([
      queryClient.cancelQueries({ queryKey: keys.project(projectId) }),
      queryClient.cancelQueries({ queryKey: keys.allProjects }),
    ]);
    const snapshot = takeSnapshot(queryClient, projectId);
    const now = new Date();

    if (projectLevel) {
      prepared = executeCommand(type, projectLevelState(queryClient, projectId), rawInput, now);
      applyChangesToLists(queryClient, prepared.changes);
      const own = projectStateOf(queryClient, projectId);
      if (type === 'project.create') {
        const empty = createState();
        queryClient.setQueryData(
          keys.project(projectId),
          pruneToProject(applyChanges(empty, prepared.changes), projectId),
        );
      } else if (own) {
        queryClient.setQueryData(
          keys.project(projectId),
          pruneToProject(applyChanges(own, prepared.changes), projectId),
        );
      }
      return { snapshot };
    }

    const state = projectStateOf(queryClient, projectId);
    if (!state) throw new DomainError('NOT_FOUND', `project ${projectId} not loaded`);
    const base = options.targetProjectId
      ? withTargetProject(queryClient, state, options.targetProjectId)
      : state;
    prepared = executeCommand(type, base, rawInput, now);
    const next = pruneToProject(applyChanges(state, prepared.changes), projectId);
    queryClient.setQueryData(keys.project(projectId), next);
    patchListStats(queryClient, projectId, next);
    return { snapshot };
  };

  const observer = new MutationObserver(queryClient, {
    scope: { id: scopeId },

    onMutate: async () => {
      try {
        return await optimistic();
      } finally {
        markApplied();
      }
    },

    mutationFn: async () => {
      const [method, path, body] = HTTP[type](prepared.input);
      return request(method, path, { body });
    },

    onSuccess: (data) => {
      const affected = new Set([
        projectId,
        options.targetProjectId,
        ...Object.keys(data?.rev ?? {}),
      ]);
      affected.delete(undefined);
      const othersPending = pendingInScope() > 1;
      if (!othersPending) {
        mergeServerChanges(queryClient, data.changes, affected);
        for (const id of affected) {
          const state = projectStateOf(queryClient, id);
          if (state && !state.projects.has(id)) {
            queryClient.removeQueries({ queryKey: keys.project(id), exact: true });
          }
        }
        queryClient.invalidateQueries({ queryKey: keys.allProjects });
        if (dirtyScopes.delete(scopeId)) {
          queryClient.invalidateQueries({ queryKey: keys.project(projectId) });
        }
      }
      if (data?.opId && type !== 'section.collapse') {
        useUndoStore.getState().setLastOpId(data.opId);
      }
      const message =
        typeof options.message === 'function' ? options.message(prepared) : options.message;
      if (message) showToast({ message, opId: data?.opId ?? null });
    },

    onError: (error, _vars, context) => {
      if (context?.snapshot) restoreSnapshot(queryClient, context.snapshot);
      showToast({ message: errorMessage(error), tone: 'error' });
      if (error instanceof DomainError) return; // nic se neodeslalo, cache je v pořádku
      dirtyScopes.add(scopeId);
      if (pendingInScope() <= 1) {
        dirtyScopes.delete(scopeId);
        if (projectId) queryClient.invalidateQueries({ queryKey: keys.project(projectId) });
        queryClient.invalidateQueries({ queryKey: keys.allProjects });
      }
    },
  });

  const result = observer.mutate().then(
    (data) => {
      observer.reset();
      return { ok: true, data, changes: prepared?.changes, input: prepared?.input };
    },
    (error) => {
      observer.reset();
      return { ok: false, error };
    },
  );
  return Object.assign(result, { applied });
}

/**
 * Hook s funkcí `run(type, input, options)` (viz `runCommand`).
 */
export function useCommand() {
  const queryClient = useQueryClient();
  return useCallback(
    (type, input, options) => runCommand(queryClient, type, input, options),
    [queryClient],
  );
}
