import { createState } from '@onward/domain';
import {
  QueryClient,
  QueryClientProvider,
  dehydrate,
  hydrate,
  onlineManager,
} from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConnectionStatus } from '../app/ConnectionStatus.jsx';
import { persistOptions, persister } from '../app/persist.js';
import { useUiStore } from '../app/uiStore.js';
import { signOutOnUnauthorized } from '../features/auth/session.js';
import { useUndoStore } from '../features/undo/store.js';
import { setUnauthorizedHandler } from './client.js';
import { keys } from './keys.js';
import {
  MAX_SERVER_ERRORS,
  registerCommandDefaults,
  retryDelay,
  runCommand,
  shouldRetry,
} from './useCommand.js';
import { useRejectedStore } from '../app/rejectedCommands.js';

const PROJECT = crypto.randomUUID();
const SECTION = crypto.randomUUID();
const now = '2026-12-01T10:00:00.000Z';

const state = () =>
  createState({
    projects: [
      {
        _id: PROJECT,
        name: 'P',
        rank: 'a0',
        status: 'active',
        archivedAt: null,
        rev: 1,
        createdAt: now,
        updatedAt: now,
      },
    ],
    sections: [
      {
        _id: SECTION,
        projectId: PROJECT,
        name: 'Úkoly',
        rank: 'a0',
        collapsed: false,
        createdAt: now,
        updatedAt: now,
      },
    ],
  });

function client() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  registerCommandDefaults(queryClient);
  return queryClient;
}

const tasksOf = (queryClient) => [
  ...queryClient.getQueryData(keys.project(PROJECT)).tasks.values(),
];

beforeEach(() => {
  useUndoStore.setState({ toast: null, lastOpId: null });
  onlineManager.setOnline(true);
});
afterEach(() => {
  onlineManager.setOnline(true);
  vi.unstubAllGlobals();
});

describe('offline queue (N7)', () => {
  it('a change made offline shows at once, survives a reload in storage and is sent after reconnecting', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    onlineManager.setOnline(false);

    // 1) Offline: přidat úkol. Cache se změní hned, na server nic neodejde.
    const before = client();
    before.setQueryData(keys.project(PROJECT), state());
    const taskId = crypto.randomUUID();
    const pending = runCommand(before, 'task.create', {
      id: taskId,
      sectionId: SECTION,
      title: 'Offline',
    });
    await pending.applied;
    expect(tasksOf(before).map((t) => t.title)).toEqual(['Offline']);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(fetchMock).not.toHaveBeenCalled();

    // 2) „Zavření a znovuotevření“: uložený stav (jako v IndexedDB) do nového klienta.
    const saved = structuredClone(dehydrate(before, persistOptions.dehydrateOptions));
    expect(saved.mutations).toHaveLength(1);
    expect(saved.mutations[0].state.variables).toMatchObject({
      type: 'task.create',
      projectId: PROJECT,
    });

    const after = client();
    hydrate(after, saved);
    expect(tasksOf(after).map((t) => t.title)).toEqual(['Offline']); // optimistická změna přežila

    // 3) Připojení: fronta se odešle a odpověď serveru se sloučí.
    const serverTask = { ...tasksOf(after)[0], updatedAt: '2026-12-04T12:00:00.000Z' };
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          opId: 'op-1',
          rev: {},
          changes: { tasks: { upsert: [serverTask], remove: [] } },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );
    onlineManager.setOnline(true);
    await act(() => after.resumePausedMutations());

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/tasks');
    expect(JSON.parse(init.body)).toMatchObject({
      id: taskId,
      title: 'Offline',
      sectionId: SECTION,
    });
    await waitFor(() => expect(tasksOf(after)[0].updatedAt).toBe('2026-12-04T12:00:00.000Z'));
    expect(useUndoStore.getState().lastOpId).toBe('op-1');
  });

  it('backs off for transient failures, not domain failures', () => {
    expect(shouldRetry(5, { code: 'NETWORK' })).toBe(true);
    expect(shouldRetry(0, { code: 'PROJECT_ARCHIVED' })).toBe(false);
    expect(shouldRetry(2, { retryableCommand: true })).toBe(true);
    expect(retryDelay(0, { retryAfterMs: 2000 })).toBe(2000);
    expect([0, 1, 2, 10].map(retryDelay)).toEqual([1000, 2000, 4000, 30_000]);
  });

  it('keeps the same command queued through a gateway error and a lost JSON response', async () => {
    vi.useFakeTimers();
    try {
      const queryClient = client();
      queryClient.setQueryData(keys.project(PROJECT), state());
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(new Response(null, { status: 503, headers: { 'Retry-After': '2' } }))
        .mockResolvedValueOnce(new Response('{"changes":', { status: 200 }))
        .mockResolvedValueOnce(Response.json({ opId: 'original', changes: {}, replayed: true }));
      vi.stubGlobal('fetch', fetchMock);
      const pending = runCommand(queryClient, 'project.rename', { id: PROJECT, name: 'Upravený' });
      await pending.applied;
      await vi.advanceTimersByTimeAsync(1999);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [saved] = dehydrate(queryClient, persistOptions.dehydrateOptions).mutations;
      const { requestId: key } = /** @type {{ requestId: string }} */ (saved.state.variables);
      expect(key).toMatch(/^\d{13}:/);
      expect(queryClient.getQueryData(keys.project(PROJECT)).projects.get(PROJECT).name).toBe(
        'Upravený',
      );
      await vi.advanceTimersByTimeAsync(2001);
      expect(await pending).toMatchObject({ ok: true });
      expect(fetchMock.mock.calls.map(([, options]) => options.headers['idempotency-key'])).toEqual(
        [key, key, key],
      );
      expect(useUndoStore.getState().lastOpId).toBe('original');
      expect(queryClient.getQueryState(keys.project(PROJECT)).isInvalidated).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a permanent 500 gives up after a few attempts, is listed as rejected and the next change goes through (TS56)', async () => {
    vi.useFakeTimers();
    try {
      useRejectedStore.setState({ entries: [] });
      const queryClient = client();
      queryClient.setQueryData(keys.project(PROJECT), state());
      const fetchMock = vi.fn(async (_url, init) =>
        JSON.parse(init.body).name === 'Rozbitý'
          ? Response.json({ code: 'INTERNAL', title: 'Internal Server Error' }, { status: 500 })
          : Response.json({ opId: 'next', changes: {} }),
      );
      vi.stubGlobal('fetch', fetchMock);
      const broken = runCommand(queryClient, 'project.rename', { id: PROJECT, name: 'Rozbitý' });
      const next = runCommand(queryClient, 'project.rename', { id: PROJECT, name: 'Další' });
      await vi.advanceTimersByTimeAsync(120_000);

      expect(await broken).toMatchObject({ ok: false });
      expect(await next).toMatchObject({ ok: true });
      const names = fetchMock.mock.calls.map(([, init]) => JSON.parse(init.body).name);
      expect(names).toEqual([...Array(MAX_SERVER_ERRORS).fill('Rozbitý'), 'Další']);
      expect(useRejectedStore.getState().entries).toMatchObject([
        { type: 'project.rename', code: 'INTERNAL' },
      ]);

      // Nedostupný server (503 při nasazení) se nepočítá: příkaz čeká, dokud server nenaběhne.
      let outage = MAX_SERVER_ERRORS + 1;
      fetchMock.mockImplementation(async () =>
        outage-- > 0
          ? new Response(null, { status: 503 })
          : Response.json({ opId: 'after-outage', changes: {} }),
      );
      const waiting = runCommand(queryClient, 'project.rename', {
        id: PROJECT,
        name: 'Po výpadku',
      });
      await vi.advanceTimersByTimeAsync(300_000);
      expect(await waiting).toMatchObject({ ok: true });
      expect(fetchMock).toHaveBeenCalledTimes(MAX_SERVER_ERRORS + 1 + MAX_SERVER_ERRORS + 2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('stores data but not search results', () => {
    const queryClient = client();
    queryClient.setQueryData(keys.project(PROJECT), state());
    queryClient.setQueryData(keys.search('dlaz'), { tasks: [] });
    const saved = dehydrate(queryClient, persistOptions.dehydrateOptions);
    expect(saved.queries.map((q) => q.queryKey[0])).toEqual(['project']);
  });
});

describe('revoked sign-in (TS3)', () => {
  afterEach(() => {
    setUnauthorizedHandler(() => {});
    useUiStore.setState({ sessionRevoked: false });
  });

  it('a 401 deletes data and waiting changes from memory and the device; the failed change does not bring them back', async () => {
    const removeClient = vi.spyOn(persister, 'removeClient').mockResolvedValue(undefined);
    const queryClient = client();
    setUnauthorizedHandler((code) => signOutOnUnauthorized(queryClient, code));
    queryClient.setQueryData(keys.me, { id: 'u1', email: 'u@test.cz' });
    queryClient.setQueryData(keys.project(PROJECT), state());

    // Změna z doby bez sítě čeká ve frontě; po připojení server odpoví 401 (odvolané přihlášení).
    onlineManager.setOnline(false);
    const queued = runCommand(queryClient, 'task.create', {
      id: crypto.randomUUID(),
      sectionId: SECTION,
      title: 'Ve frontě',
    });
    await queued.applied;
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({ status: 401, code: 'SESSION_REVOKED' }), {
            status: 401,
            headers: { 'content-type': 'application/problem+json' },
          }),
      ),
    );
    onlineManager.setOnline(true);
    await act(() => queryClient.resumePausedMutations());
    expect(await queued).toMatchObject({ ok: false, error: { code: 'SESSION_REVOKED' } });

    expect(queryClient.getQueryData(keys.me)).toBeNull(); // AuthGate → /login
    expect(queryClient.getQueryData(keys.project(PROJECT))).toBeUndefined(); // snímek se nevrátil
    expect(queryClient.getMutationCache().getAll()).toEqual([]);
    expect(removeClient).toHaveBeenCalled();
    // Co by se uložilo do zařízení při dalším zápisu: jen „nepřihlášen“.
    const saved = dehydrate(queryClient, persistOptions.dehydrateOptions);
    expect(saved.queries.map((q) => q.queryKey)).toEqual([keys.me]);
    expect(saved.mutations).toEqual([]);
    expect(useUiStore.getState().sessionRevoked).toBe(true);
  });
});

describe('ConnectionStatus', () => {
  it('tells the user they are offline and how many changes wait on this device', async () => {
    vi.stubGlobal('fetch', vi.fn());
    const queryClient = client();
    queryClient.setQueryData(keys.project(PROJECT), state());
    render(
      <QueryClientProvider client={queryClient}>
        <ConnectionStatus />
      </QueryClientProvider>,
    );
    expect(screen.getByRole('status')).toBeEmptyDOMElement();

    act(() => onlineManager.setOnline(false));
    expect(screen.getByRole('status')).toHaveTextContent(
      'Jste offline. Můžete dál pracovat, změny se odešlou po připojení.',
    );

    await act(async () => {
      await runCommand(queryClient, 'task.create', {
        id: crypto.randomUUID(),
        sectionId: SECTION,
        title: 'A',
      }).applied;
      await runCommand(queryClient, 'task.create', {
        id: crypto.randomUUID(),
        sectionId: SECTION,
        title: 'B',
      }).applied;
    });
    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent(
        'Jste offline. 2 změny čekají v tomto zařízení a odešlou se po připojení.',
      ),
    );
  });
});
