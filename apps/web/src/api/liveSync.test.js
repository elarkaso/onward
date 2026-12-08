import { createState } from '@onward/domain';
import { onlineManager, QueryClient } from '@tanstack/react-query';
import { waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { advanceAccountEpoch } from '../app/logoutIntent.js';
import { useUiStore } from '../app/uiStore.js';
import { api } from './client.js';
import { keys } from './keys.js';
import { subscribeLiveChanges } from './liveSync.js';

class Stream extends EventTarget {
  static CLOSED = 2;
  static instances = [];
  readyState = 1;

  constructor() {
    super();
    Stream.instances.push(this);
  }

  close() {
    this.readyState = Stream.CLOSED;
  }

  change(projectIds, identity = {}) {
    this.dispatchEvent(
      new MessageEvent('change', { data: JSON.stringify({ projectIds, rev: {}, ...identity }) }),
    );
  }
}

let client;
let stop;
const invalid = (key) => client.getQueryState(key)?.isInvalidated;
const project = (id) => keys.project(id);
const drain = () => Promise.resolve();

beforeEach(() => {
  vi.stubGlobal('EventSource', Stream);
  onlineManager.setOnline(true);
  localStorage.clear();
  useUiStore.setState({ sessionRevoked: false });
  client = new QueryClient();
  for (const id of ['a', 'b', 'c']) client.setQueryData(project(id), createState());
  client.setQueryData(keys.projects('active'), []);
  client.setQueryData(keys.me, { id: 'alice' });
  stop = subscribeLiveChanges(client);
});

afterEach(() => {
  stop();
  client.clear();
  Stream.instances.length = 0;
  vi.unstubAllGlobals();
});

describe('live changes (N18)', () => {
  it('only refreshes the trash for a purge with no affected project', async () => {
    client.setQueryData(keys.trash, { items: [] });
    Stream.instances[0].change([]);
    await drain();
    expect(invalid(keys.trash)).toBe(true);
    expect(invalid(keys.projects('active'))).toBe(false);
    expect(invalid(project('a'))).toBe(false);
  });

  it('coalesces remote changes until the local mutation has finished, then refreshes just the affected projects', async () => {
    const delivery = Promise.withResolvers();
    const mutation = client.getMutationCache().build(client, {
      mutationKey: ['command', 'task.update'],
      mutationFn: () => delivery.promise,
    });
    onlineManager.setOnline(false);
    const result = mutation.execute(undefined);
    await waitFor(() => expect(mutation.state.isPaused).toBe(true));
    onlineManager.setOnline(true);
    const stream = Stream.instances.at(-1);
    stream.change(['a']);
    stream.change(['a', 'b']);
    await drain();
    expect([
      invalid(project('a')),
      invalid(project('b')),
      invalid(keys.projects('active')),
    ]).toEqual([false, false, false]);

    const sent = mutation.continue();
    delivery.resolve(undefined);
    await Promise.all([sent, result]);
    expect([invalid(project('a')), invalid(project('b')), invalid(project('c'))]).toEqual([
      true,
      true,
      false,
    ]);
    expect(invalid(keys.projects('active'))).toBe(true);
  });

  it('ignores a local change both before the HTTP response and by its acknowledged opId', async () => {
    const response = Promise.withResolvers();
    const fetch = vi.fn(
      (/** @type {string} */ _url, /** @type {RequestInit} */ _init) => response.promise,
    );
    vi.stubGlobal('fetch', fetch);
    const posted = api.post('/api/tasks', { title: 'Poznámka' });
    const clientId = new Headers(fetch.mock.calls[0][1].headers).get('x-onward-client-id');
    expect(clientId).toBeTruthy();
    const stream = Stream.instances[0];
    stream.change(['a'], { clientId, opId: 'local-op' });
    await drain();
    expect(invalid(project('a'))).toBe(false);
    response.resolve(Response.json({ opId: 'local-op' }));
    await posted;

    stream.change(['a'], { clientId: null, opId: 'local-op' });
    await drain();
    expect(invalid(project('a'))).toBe(false);
    stream.change(['a'], { clientId: 'other-tab', opId: 'remote-op' });
    await drain();
    expect(invalid(project('a'))).toBe(true);
  });

  it('closes the old stream when another tab discards the device account', async () => {
    const stream = Stream.instances[0];
    stream.change(['a']);
    advanceAccountEpoch();
    window.dispatchEvent(new StorageEvent('storage', { key: 'onward.account' }));
    await drain();
    expect(stream.readyState).toBe(Stream.CLOSED);
    expect(invalid(project('a'))).toBe(false);
  });

  it('catches up all projects when a new connection opens after losing the network', async () => {
    const original = Stream.instances[0];
    onlineManager.setOnline(false);
    expect(original.readyState).toBe(Stream.CLOSED);
    original.change(['a']);
    await drain();
    expect(invalid(project('a'))).toBe(false);

    onlineManager.setOnline(true);
    const reconnected = Stream.instances.at(-1);
    expect(reconnected).not.toBe(original);
    reconnected.dispatchEvent(new Event('open'));
    await drain();
    expect(['a', 'b', 'c'].map((id) => invalid(project(id)))).toEqual([true, true, true]);
    expect(invalid(keys.projects('active'))).toBe(true);
  });

  it.each(['notification', 'during reconnect'])(
    'clears local account data after revocation %s',
    async (mode) => {
      const stream = Stream.instances[0];
      if (mode === 'notification') {
        stream.dispatchEvent(new Event('session-revoked'));
      } else {
        vi.stubGlobal('fetch', async () =>
          Response.json({ code: 'SESSION_REVOKED' }, { status: 401 }),
        );
        stream.close();
        stream.dispatchEvent(new Event('error'));
      }
      await waitFor(() => expect(client.getQueryData(keys.me)).toBeNull());
      expect(client.getQueryData(project('a'))).toBeUndefined();
      expect(useUiStore.getState().sessionRevoked).toBe(true);
      expect(stream.readyState).toBe(Stream.CLOSED);
    },
  );

  describe('plan (F1)', () => {
    const plan = (liveSync) => ({
      id: liveSync ? 'paid' : 'free',
      trial: false,
      until: null,
      features: { liveSync, upcomingDays: liveSync ? 90 : 14 },
    });
    const planInfo = (liveSync) => ({ plan: plan(liveSync), quotas: {}, usage: {} });

    it('a Free account opens no stream; it connects once the cached plan includes live sync', async () => {
      stop();
      Stream.instances.length = 0;
      client.setQueryData(keys.me, { id: 'alice', plan: plan(false) });
      stop = subscribeLiveChanges(client);
      expect(Stream.instances).toHaveLength(0);

      client.setQueryData(keys.plan, planInfo(true));
      expect(Stream.instances).toHaveLength(1);
      client.setQueryData(keys.plan, planInfo(false));
      expect(Stream.instances[0].readyState).toBe(Stream.CLOSED);
    });

    it('plan-required closes the stream without signing out and stays closed while the plan is Free', async () => {
      const fetchSpy = vi.fn(async (_url) => Response.json(planInfo(false)));
      vi.stubGlobal('fetch', fetchSpy);
      const stream = Stream.instances[0];
      stream.dispatchEvent(new Event('plan-required'));
      expect(stream.readyState).toBe(Stream.CLOSED);
      await waitFor(() => expect(client.getQueryData(keys.plan)).toEqual(planInfo(false)));
      expect(fetchSpy.mock.calls[0][0]).toBe('/api/auth/plan');
      expect(client.getQueryData(keys.me)).toEqual({ id: 'alice' });
      onlineManager.setOnline(false);
      onlineManager.setOnline(true);
      expect(Stream.instances).toHaveLength(1);
    });

    it('a refused stream (403) checks the plan and does not retry for a Free account', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout'] });
      try {
        vi.stubGlobal('fetch', async () => Response.json(planInfo(false)));
        const stream = Stream.instances[0];
        stream.close();
        stream.dispatchEvent(new Event('error'));
        await vi.waitFor(() => expect(client.getQueryData(keys.plan)).toEqual(planInfo(false)));
        await vi.advanceTimersByTimeAsync(60_000);
        expect(Stream.instances).toHaveLength(1);
        expect(client.getQueryData(keys.me)).toEqual({ id: 'alice' });
      } finally {
        vi.useRealTimers();
      }
    });
  });
});
