import {
  applyChanges,
  COMMAND_HTTP,
  createState,
  DomainError,
  executeCommand,
  localDateString,
  parseInput,
} from '@onward/domain';
import { MutationObserver, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { commandKey, discardCommand, saveCommand, updateCommand } from '../app/commandQueue.js';
import { accountToken, isLogoutPending, isSameAccount } from '../app/logoutIntent.js';
import { describeRejected, recordRejectedCommand } from '../app/rejectedCommands.js';
import { errorMessage } from '../errors.js';
import { t } from '../i18n/index.js';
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
import { ApiError, request } from './client.js';
import { invalidateDerived, keys } from './keys.js';
import { applyChangesToViews } from './viewCache.js';

/** Klíč všech příkazů v cache mutací (`['command', typ]`). */
export const COMMAND_KEY = ['command'];

/** Projekty, jejichž stav je potřeba po dokončení fronty znovu načíst. */
const dirtyScopes = new WeakMap();

function dirtyProjects(queryClient, scopeId) {
  let scopes = dirtyScopes.get(queryClient);
  if (!scopes) dirtyScopes.set(queryClient, (scopes = new Map()));
  let projects = scopes.get(scopeId);
  if (!projects) scopes.set(scopeId, (projects = new Set()));
  return projects;
}

function refreshScope(queryClient, scopeId) {
  const scopes = dirtyScopes.get(queryClient);
  for (const id of scopes?.get(scopeId) ?? []) {
    queryClient.invalidateQueries({ queryKey: keys.project(id) });
  }
  scopes?.delete(scopeId);
  invalidateDerived(queryClient);
}

/** Kolik příkazů daného projektu (scope) ještě neskončilo. */
const pendingInScope = (queryClient, scopeId) =>
  queryClient.isMutating({ predicate: (m) => m.options.scope?.id === scopeId });

/**
 * Proměnné mutace = vše, co je potřeba k odeslání. Jsou to čistá data, aby šla
 * uložit do IndexedDB (fronta, TS41) a odeslat i po zavření a znovuotevření aplikace (N7).
 * @typedef {keyof typeof import('@onward/domain').COMMANDS} CommandType
 * @typedef {{ changes: import('@onward/domain').Changes, opId?: string | null, rev?: Record<string, number>,
 *   replayed?: boolean, projectIds?: string[] }} CommandResult
 * @typedef {{ type: CommandType, input: any, projectId?: string, targetProjectId?: string,
 *   requestId?: string, queueKey?: string, retryAt?: number, accountRevision?: string,
 *   serverErrors?: number }} CommandVariables
 *   `queueKey` má jen příkaz uložený před TS33, který `requestId` nemá. `serverErrors` počítá
 *   chyby serveru (TS56) a s příkazem se ukládá, takže limit platí i přes obnovení stránky.
 */

/**
 * TS56: kolikrát nejvýš poslat příkaz, na který server odpověděl vlastní chybou 5xx (typicky 500
 * z chyby v kódu nebo v datech). Stejná odpověď by se opakovala navždy a zdržela by všechny
 * další změny projektu. 502, 503 a 504 hlásí nedostupný server (nasazení, restart, proxy bez API):
 * ty se opakují bez omezení jako výpadek sítě, stejně jako 408 a 429.
 */
export const MAX_SERVER_ERRORS = 5;
const UNAVAILABLE = new Set([502, 503, 504]);

/** Odeslání příkazu na server podle kontraktu API. */
async function sendCommand(/** @type {CommandVariables} */ variables) {
  const { type, input, requestId, retryAt } = variables;
  const revision = (variables.accountRevision ??= accountToken());
  const remaining = (retryAt ?? 0) - Date.now();
  if (remaining > 0) await new Promise((resolve) => setTimeout(resolve, remaining));
  if (isLogoutPending() || !isSameAccount(revision)) throw new ApiError(401, 'UNAUTHORIZED');
  const [method, path, body] = COMMAND_HTTP[type](input);
  try {
    return await request(method, path, { body, requestId });
  } catch (error) {
    const status = error?.status;
    const server = status >= 500 && status < 600;
    if (requestId && (status === 408 || status === 429 || server)) {
      /** @type {Partial<CommandVariables>} */
      const patch = {};
      const counted = server && !UNAVAILABLE.has(status);
      if (counted) patch.serverErrors = variables.serverErrors = (variables.serverErrors ?? 0) + 1;
      error.retryableCommand = !counted || variables.serverErrors < MAX_SERVER_ERRORS;
      if (error.retryAfterMs) patch.retryAt = variables.retryAt = Date.now() + error.retryAfterMs;
      if (Object.keys(patch).length) void updateCommand(commandKey(variables), patch);
    }
    throw error;
  }
}

/**
 * Starší uložené příkazy bez klíče zachovají původní pravidlo (jen chyba sítě). Po vyčerpání
 * pokusů (TS56) příkaz skončí chybou: `onError` ho zapíše mezi odmítnuté změny a fronta
 * projektu pokračuje dalším příkazem.
 */
export const shouldRetry = (_failureCount, error) =>
  error?.code === 'NETWORK' || error?.retryableCommand === true;
export const retryDelay = (attempt, error = undefined) =>
  Math.max(Math.min(1000 * 2 ** attempt, 30_000), error?.retryAfterMs ?? 0);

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

    /** Příkaz skončil (odeslán, nebo definitivně odmítnut): zmizí i z fronty v zařízení. */
    onSettled: (_data, _error, /** @type {CommandVariables} */ variables) => {
      void discardCommand(commandKey(variables));
    },

    /** Sloučí změny ze serveru (autorita) a zapamatuje si operaci pro „Zpět“. */
    onSuccess: (data, /** @type {CommandVariables} */ variables) => {
      const scopeId = variables.projectId ?? 'orphan';
      const affected = new Set([
        variables.projectId,
        variables.targetProjectId,
        ...Object.keys(data?.rev ?? {}),
        ...(data?.projectIds ?? []),
      ]);
      affected.delete(undefined);
      if (data.replayed) {
        const dirty = dirtyProjects(queryClient, scopeId);
        for (const id of affected) dirty.add(id);
      }
      // Další příkazy téhož projektu ve frontě: sloučit až po posledním, jinak by
      // starší odpověď přepsala jejich optimistické změny.
      if (pendingInScope(queryClient, scopeId) <= 1) {
        if (!data.replayed) mergeServerChanges(queryClient, data.changes, affected);
        for (const id of affected) {
          const state = projectStateOf(queryClient, id);
          if (state && !state.projects.has(id)) {
            queryClient.removeQueries({ queryKey: keys.project(id), exact: true });
          }
        }
        refreshScope(queryClient, scopeId);
      }
      if (data?.opId && variables.type !== 'section.collapse') {
        useUndoStore.getState().setLastOpId(data.opId);
      }
    },

    /**
     * Chyba vždy jako toast ⚠; data se po dokončení fronty načtou ze serveru znovu. Odmítnutý
     * příkaz z fronty zmizí, proto se zapíše do seznamu odmítnutých změn (TS55) a toast řekne,
     * o kterou položku šlo. 401 (konec přihlášení) a chyba před odesláním se nezapisují.
     */
    onError: (error, /** @type {CommandVariables} */ variables) => {
      const rejected =
        !(error instanceof DomainError) &&
        error?.status !== 401 &&
        isSameAccount(variables.accountRevision ?? accountToken());
      const reason = errorMessage(error);
      const message = rejected
        ? t('rejected.toast', {
            item: describeRejected(recordRejectedCommand(queryClient, variables, error)),
            reason,
          })
        : reason;
      showToast({ message, tone: 'error' });
      if (error instanceof DomainError) return; // nic se neodeslalo, cache vrátí volající
      const scopeId = variables.projectId ?? 'orphan';
      const dirty = dirtyProjects(queryClient, scopeId);
      for (const id of [variables.projectId, variables.targetProjectId]) if (id) dirty.add(id);
      if (pendingInScope(queryClient, scopeId) <= 1) refreshScope(queryClient, scopeId);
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
    queryClient.cancelQueries({ queryKey: keys.views }),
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
    applyChangesToViews(queryClient, changes);
    return { snapshot, changes };
  }

  const state = projectStateOf(queryClient, projectId);
  if (!state) throw new DomainError('NOT_FOUND', `project ${projectId} not loaded`);
  const base = targetProjectId ? withTargetProject(queryClient, state, targetProjectId) : state;
  const { changes } = executeCommand(type, base, input, now);
  const applied = applyChanges(base, changes);
  const next = pruneToProject(applyChanges(state, changes), projectId);
  queryClient.setQueryData(keys.project(projectId), next);
  patchListStats(queryClient, projectId, next);
  // Pohledy („Dnes“, „Nadcházející“) a počet „Dnes“ v navigaci: i přesunutý úkol se stavem obou projektů.
  applyChangesToViews(queryClient, changes, applied);
  return { snapshot, changes };
}

/**
 * Po obnově stránky promítne do cache příkazy z fronty, které uložená cache ještě neobsahovala.
 * Příkaz, který nejde nad cache provést, se přesto odešle a rozhodne server.
 * @param {import('@tanstack/react-query').QueryClient} queryClient
 * @param {{ variables: CommandVariables }[]} commands v pořadí vzniku
 */
export async function reapplyCommands(queryClient, commands) {
  for (const { variables } of commands) {
    try {
      const { type, input, projectId, targetProjectId } = variables;
      await applyOptimistic(queryClient, type, input, projectId, targetProjectId);
    } catch {
      // DomainError: stav v cache příkaz nepřijme (např. projekt není uložený v zařízení).
    }
  }
}

/** F2, F4: příkazy, které mohou splnit výskyt opakovaného úkolu (místní dnešek zařízení). */
const WITH_TODAY = new Set(['task.complete', 'task.move', 'task.completeMany', 'task.moveMany']);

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
    // F2: dokončení opakovaného úkolu počítá další termín od „dneška“ zařízení. Datum se doplní
    // tady, v okamžiku akce: optimistický běh i server (i příkaz z fronty offline) počítají totéž.
    if (WITH_TODAY.has(type) && rawInput?.today === undefined) {
      rawInput = { ...rawInput, today: localDateString() };
    }
    input = parseInput(type, rawInput); // neplatný vstup se nikam nezařadí
  } catch (error) {
    showToast({ message: errorMessage(error), tone: 'error' });
    return Object.assign(Promise.resolve({ ok: false, error }), { applied: Promise.resolve() });
  }

  const projectId = locateProjectId(queryClient, type, input);
  /** @type {CommandVariables} */
  const variables = {
    type,
    input,
    projectId,
    targetProjectId: options.targetProjectId,
    requestId: `${Date.now()}:${crypto.randomUUID()}`,
    accountRevision: accountToken(),
  };
  // Zápis do zařízení začíná hned; až potvrzená transakce pustí „čeká v tomto zařízení“ (TS41).
  void saveCommand(variables);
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
      // Uložený snímek cache s touto značkou už změnu obsahuje; po obnově ji nezdvojovat.
      return { applied: true };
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
