import { createState } from '@onward/domain';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { errorMessage } from '../errors.js';
import { useUndoStore } from '../features/undo/store.js';
import { keys } from './keys.js';
import { registerCommandDefaults, useCommand } from './useCommand.js';

const PROJECT = crypto.randomUUID();
const SECTION = crypto.randomUUID();
const TASK = crypto.randomUUID();
const now = '2026-12-01T10:00:00.000Z';

const seed = () =>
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
    tasks: [
      {
        _id: TASK,
        projectId: PROJECT,
        sectionId: SECTION,
        parentId: null,
        rank: 'a0',
        title: 'Úkol',
        done: false,
        doneAt: null,
        priority: 'none',
        due: null,
        note: '',
        createdAt: now,
        updatedAt: now,
      },
    ],
  });

const json = (status, body) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': status >= 400 ? 'application/problem+json' : 'application/json' },
  });

function setup() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  // Jako v aplikaci (app/queryClient.js): odeslání a společné zpracování příkazů.
  registerCommandDefaults(queryClient);
  const original = seed();
  queryClient.setQueryData(keys.project(PROJECT), original);
  const wrapper = ({ children }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  const { result } = renderHook(() => useCommand(), { wrapper });
  const task = () => queryClient.getQueryData(keys.project(PROJECT)).tasks.get(TASK);
  return { queryClient, run: result.current, original, task };
}

describe('useCommand', () => {
  beforeEach(() => {
    useUndoStore.setState({ toast: null, lastOpId: null });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('applies the command to the cache BEFORE the server answers, then merges the server result', async () => {
    let answer;
    /** @type {import('vitest').Mock<typeof fetch>} */
    const fetchMock = vi.fn(() => new Promise((resolve) => (answer = resolve)));
    vi.stubGlobal('fetch', fetchMock);
    const { run, task } = setup();

    let pending;
    await act(async () => {
      pending = run('task.complete', { id: TASK });
      await pending.applied;
    });

    expect(task().done).toBe(true); // okamžitá odezva
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`/api/tasks/${TASK}/complete`);
    expect(init.method).toBe('POST');

    const serverTask = {
      ...task(),
      doneAt: '2026-12-04T12:00:00.000Z',
      updatedAt: '2026-12-04T12:00:00.000Z',
    };
    await act(async () => {
      answer(
        json(200, {
          opId: 'op-1',
          rev: { [PROJECT]: 2 },
          changes: { tasks: { upsert: [serverTask], remove: [] } },
        }),
      );
      await pending;
    });

    expect(task().doneAt).toBe('2026-12-04T12:00:00.000Z'); // autorita serveru
    expect(useUndoStore.getState().lastOpId).toBe('op-1');
  });

  it('adds the device date (today) to completing and moving (also in bulk) unless the caller passes one', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 8, 23, 30, 0) });
    try {
      const fetchMock = vi.fn(async (/** @type {string} */ _url, /** @type {any} */ _init) =>
        json(200, { opId: 'op', changes: {} }),
      );
      vi.stubGlobal('fetch', fetchMock);
      const { run } = setup();
      await act(async () => {
        await run('task.complete', { id: TASK });
        await run('task.complete', { id: TASK, today: '2026-12-01' });
        await run('task.move', { id: TASK, sectionId: SECTION, parentId: null, afterId: null });
        await run('task.update', { id: TASK, priority: 'low' });
        // F4: hromadné dokončení a přesun nesou dnešek stejně.
        await run('task.completeMany', { ids: [TASK] });
        await run('task.moveMany', { ids: [TASK], sectionId: SECTION });
      });
      const bodies = fetchMock.mock.calls.map(([, init]) => JSON.parse(init.body));
      expect(bodies[0]).toEqual({ today: '2026-12-08' });
      expect(bodies[1]).toEqual({ today: '2026-12-01' });
      expect(bodies[2]).toMatchObject({ today: '2026-12-08' });
      expect(bodies[3]).toEqual({ priority: 'low' });
      expect(bodies[4]).toEqual({ ids: [TASK], today: '2026-12-08' });
      expect(bodies[5]).toEqual({ ids: [TASK], sectionId: SECTION, today: '2026-12-08' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('rolls the cache back and shows a Czech ⚠ toast with a solution when the server refuses', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        json(404, { type: 'about:blank', title: 'Not found', status: 404, code: 'NOT_FOUND' }),
      ),
    );
    const { run, task, original } = setup();

    let result;
    await act(async () => {
      result = await run('task.complete', { id: TASK });
    });

    expect(result.ok).toBe(false);
    expect(task().done).toBe(false);
    expect(task()).toBe(original.tasks.get(TASK));
    const toast = useUndoStore.getState().toast;
    expect(toast.tone).toBe('error');
    // TS55: toast říká, která změna se neuložila, a proč.
    expect(toast.message).toBe(
      `Změna se neuložila: Dokončení úkolu „Úkol“. ${errorMessage({ code: 'NOT_FOUND' })}`,
    );
    expect(toast.message).toMatch(/Obnovte stránku/);
    expect(useUndoStore.getState().lastOpId).toBeNull();
  });

  it('a domain validation error never reaches the server and leaves the cache alone', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const { run, task, original } = setup();

    let result;
    await act(async () => {
      result = await run('task.create', {
        id: crypto.randomUUID(),
        sectionId: SECTION,
        parentId: null,
        title: '   ',
      });
    });

    expect(result.ok).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(task()).toBe(original.tasks.get(TASK));
    expect(useUndoStore.getState().toast.message).toBe(errorMessage({ code: 'VALIDATION' }));
  });

  it('shows the action toast with "Zpět" bound to the operation only after the server confirmed', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        json(200, {
          opId: 'op-9',
          rev: { [PROJECT]: 2 },
          changes: { tasks: { upsert: [], remove: [TASK] } },
        }),
      ),
    );
    const { run, queryClient } = setup();

    await act(async () => {
      await run('task.delete', { id: TASK }, { message: 'Úkol smazán' });
    });

    expect(queryClient.getQueryData(keys.project(PROJECT)).tasks.has(TASK)).toBe(false);
    expect(useUndoStore.getState().toast).toMatchObject({
      message: 'Úkol smazán',
      opId: 'op-9',
      actionLabel: 'Zpět',
    });
  });
});
