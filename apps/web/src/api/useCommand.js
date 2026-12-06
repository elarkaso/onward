import {
  applyChanges,
  COMMAND_HTTP,
  createState,
  DomainError,
  executeCommand,
  parseInput,
} from '@onward/domain';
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
import { invalidateDerived, keys } from './keys.js';

/** Klíč všech příkazů v cache mutací (`['command', typ]`). */
export const COMMAND_KEY = ['command'];

/** Rozdělané scope, ve kterých některý příkaz selhal: po dokončení fronty se data načtou znovu. */
const dirtyScopes = new Set();

/** Kolik příkazů daného projektu (scope) ještě neskončilo. */
const pendingInScope = (queryClient, scopeId) =>
  queryClient.isMutating({ predicate: (m) => m.options.scope?.id === scopeId });

/**
 * Proměnné mutace = vše, co je potřeba k odeslání. Jsou to čistá data, aby šla
 * uložit do IndexedDB a odeslat i po zavření a znovuotevření aplikace (N7).
 * @typedef {keyof typeof import('@onward/domain').COMMANDS} CommandType
 * @typedef {{ changes: import('@onward/domain').Changes, opId?: string | null, rev?: Record<string, number> }} CommandResult odpověď serveru
 * @typedef {{ type: CommandType, input: any, projectId?: string, targetProjectId?: string }} CommandVariables
 */

/** Odeslání příkazu na server podle kontraktu API. */
function sendCommand(/** @type {CommandVariables} */ { type, input }) {
  const [method, path, body] = COMMAND_HTTP[type](input);
  return request(method, path, { body });
}

/**
 * Opakovat jen při chybě sítě (offline, server nedostupný). Chyby API (409, 400…)
 * opakovat nemá smysl. Mutace se opakuje, dokud se neodešle; bez sítě TanStack
 * Query čekání pozastaví a po připojení pokračuje.
 */
export const shouldRetry = (_failureCount, error) => error?.code === 'NETWORK';
export const retryDelay = (attempt) => Math.min(1000 * 2 ** attempt, 30_000);

/**
 * Společné chování všech příkazů. Je registrované v QueryClient (ne v komponentě),
 * protože příkaz čekající ve frontě může doběhnout až po obnovení stránky, kdy
 * už žádná komponenta, která ho spustila, neexistuje.
 * @param {import('@tanstack/react-query').QueryClient} queryClient
 */
export function registerCommandDefaults(queryClient) {
  queryClient.setMutationDefaults(COMMAND_KEY, {
    mutationFn: sendCommand,
    retry: shouldRetry,
    retryDelay,

    /** Sloučí změny ze serveru (autorita) a zapamatuje si operaci pro „Zpět“. */
    onSuccess: (data, /** @type {CommandVariables} */ variables) => {
      const scopeId = variables.projectId ?? 'orphan';
      const affected = new Set([
        variables.projectId,
        variables.targetProjectId,
        ...Object.keys(data?.rev ?? {}),
      ]);
      affected.delete(undefined);
      // Další příkazy téhož projektu ve frontě: sloučit až po posledním, jinak by
      // starší odpověď přepsala jejich optimistické změny.
      if (pendingInScope(queryClient, scopeId) <= 1) {
        mergeServerChanges(queryClient, data.changes, affected);
        for (const id of affected) {
          const state = projectStateOf(queryClient, id);
          if (state && !state.projects.has(id)) {
            queryClient.removeQueries({ queryKey: keys.project(id), exact: true });
          }
        }
        invalidateDerived(queryClient);
        if (dirtyScopes.delete(scopeId) && variables.projectId) {
          queryClient.invalidateQueries({ queryKey: keys.project(variables.projectId) });
        }
      }
      if (data?.opId && variables.type !== 'section.collapse') {
        useUndoStore.getState().setLastOpId(data.opId);
      }
    },

    /** Chyba vždy jako toast ⚠; data se po dokončení fronty načtou ze serveru znovu. */
    onError: (error, /** @type {CommandVariables} */ variables) => {
      showToast({ message: errorMessage(error), tone: 'error' });
      if (error instanceof DomainError) return; // nic se neodeslalo, cache vrátí volající
      const scopeId = variables.projectId ?? 'orphan';
      dirtyScopes.add(scopeId);
      if (pendingInScope(queryClient, scopeId) <= 1) {
        dirtyScopes.delete(scopeId);
        if (variables.projectId) {
          queryClient.invalidateQueries({ queryKey: keys.project(variables.projectId) });
        }
        invalidateDerived(queryClient);
      }
    },
  });
}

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
 * Optimistická změna: stejný doménový příkaz jako na serveru, nad stavem v cache.
 * @returns {Promise<{ snapshot: any, changes: any }>}
 */
async function applyOptimistic(queryClient, type, input, projectId, targetProjectId) {
  if (!projectId) throw new DomainError('NOT_FOUND', 'project not located');
  await Promise.all([
    queryClient.cancelQueries({ queryKey: keys.project(projectId) }),
    queryClient.cancelQueries({ queryKey: keys.allProjects }),
  ]);
  const snapshot = takeSnapshot(queryClient, projectId);
  const now = new Date();

  if (type.startsWith('project.')) {
    const { changes } = executeCommand(type, projectLevelState(queryClient, projectId), input, now);
    applyChangesToLists(queryClient, changes);
    const own = type === 'project.create' ? createState() : projectStateOf(queryClient, projectId);
    if (own) {
      queryClient.setQueryData(
        keys.project(projectId),
        pruneToProject(applyChanges(own, changes), projectId),
      );
    }
    return { snapshot, changes };
  }

  const state = projectStateOf(queryClient, projectId);
  if (!state) throw new DomainError('NOT_FOUND', `project ${projectId} not loaded`);
  const base = targetProjectId ? withTargetProject(queryClient, state, targetProjectId) : state;
  const { changes } = executeCommand(type, base, input, now);
  const next = pruneToProject(applyChanges(state, changes), projectId);
  queryClient.setQueryData(keys.project(projectId), next);
  patchListStats(queryClient, projectId, next);
  return { snapshot, changes };
}

/**
 * Spustí příkaz: okamžitě ho provede nad cache (optimisticky) a zařadí k odeslání.
 * Mutace jednoho projektu odcházejí v pořadí (`scope`). Bez sítě čekají ve frontě
 * (uložené v zařízení) a odešlou se po připojení.
 *
 * Nikdy nevyhazuje výjimku: vrací `{ ok: true, data, changes, input }` nebo
 * `{ ok: false, error }` (chybu ukáže toast). Bez sítě se výsledek splní až po
 * odeslání; `applied` se splní hned, jakmile je změna v cache.
 *
 * @param {import('@tanstack/react-query').QueryClient} queryClient
 * @param {CommandType} type klíč z `COMMANDS`
 * @param {any} rawInput vstup příkazu (jako v doméně)
 * @param {{ message?: string | ((ctx: { input: any, changes: any }) => string | null),
 *   targetProjectId?: string }} [options]
 */
export function runCommand(queryClient, type, rawInput, options = {}) {
  let input;
  try {
    input = parseInput(type, rawInput); // neplatný vstup se nikam nezařadí
  } catch (error) {
    showToast({ message: errorMessage(error), tone: 'error' });
    return Object.assign(Promise.resolve({ ok: false, error }), { applied: Promise.resolve() });
  }

  const projectId = locateProjectId(queryClient, type, input);
  /** @type {CommandVariables} */
  const variables = { type, input, projectId, targetProjectId: options.targetProjectId };
  /** @type {{ snapshot: any, changes: any } | undefined} */
  let prepared;
  let markApplied;
  const applied = new Promise((resolve) => {
    markApplied = resolve;
  });

  /** @type {MutationObserver<CommandResult, Error, CommandVariables>} */
  const observer = new MutationObserver(queryClient, {
    mutationKey: [...COMMAND_KEY, type],
    scope: { id: projectId ?? 'orphan' },
    // onMutate běží jen při spuštění, ne při dokončení mutace obnovené z fronty.
    onMutate: async () => {
      try {
        prepared = await applyOptimistic(
          queryClient,
          type,
          input,
          projectId,
          options.targetProjectId,
        );
      } finally {
        markApplied();
      }
    },
  });

  const result = observer.mutate(variables).then(
    (data) => {
      observer.reset();
      const message =
        typeof options.message === 'function'
          ? options.message({ input, changes: prepared?.changes })
          : options.message;
      if (message) showToast({ message, opId: data?.opId ?? null });
      return { ok: true, data, changes: prepared?.changes, input };
    },
    (error) => {
      observer.reset();
      // TS3: po 401 jsou data z paměti i zařízení smazaná (signOutOnUnauthorized); snímek by je vrátil.
      if (prepared && error?.status !== 401) restoreSnapshot(queryClient, prepared.snapshot);
      return { ok: false, error };
    },
  );
  return Object.assign(result, { applied });
}

/**
 * Hook s funkcí `run(type, input, options)` (viz `runCommand`).
 * @returns {(type: CommandType, input: unknown, options?: Parameters<typeof runCommand>[3]) => ReturnType<typeof runCommand>}
 */
export function useCommand() {
  const queryClient = useQueryClient();
  return useCallback(
    (type, input, options) => runCommand(queryClient, type, input, options),
    [queryClient],
  );
}
