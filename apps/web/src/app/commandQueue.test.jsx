import { createState, projectFromTemplate } from '@onward/domain';
import { persistQueryClientRestore } from '@tanstack/query-persist-client-core';
import { QueryClient, QueryClientProvider, dehydrate, onlineManager } from '@tanstack/react-query';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { clear, createStore, del, entries, get, set } from 'idb-keyval';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { keys } from '../api/keys.js';
import { registerCommandDefaults, runCommand } from '../api/useCommand.js';
import { ConnectionStatus } from './ConnectionStatus.jsx';
import {
  claimCommands,
  discardCommand,
  getCommandStates,
  saveCommand,
  updateCommand,
} from './commandQueue.js';
import { LogoutBoundary } from '../features/auth/LogoutBoundary.jsx';
import { finishSignIn, finishSignOut, signOutOnUnauthorized } from '../features/auth/session.js';
import { accountToken, advanceAccountEpoch } from './logoutIntent.js';
import { clearDeviceData } from './persist.js';

/**
 * TS41: fronta čekajících příkazů nad skutečnou (simulovanou) IndexedDB. „Karta“ je vlastní
 * instance modulů (`vi.resetModules`) se společnou databází, jako dvě stránky jednoho prohlížeče.
 */

const PROJECT = crypto.randomUUID();
const SECTION = crypto.randomUUID();
const now = '2026-12-01T10:00:00.000Z';
const cacheStore = createStore('onward', 'query-cache');
const rejectedStore = createStore('onward-rejected', 'rejected');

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

const taskInput = (title) => ({ id: crypto.randomUUID(), sectionId: SECTION, title });
const tasksOf = (client) => [...(client.getQueryData(keys.project(PROJECT))?.tasks.values() ?? [])];
const titlesOf = (client) => tasksOf(client).map((task) => task.title);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
/** @returns {import('../api/useCommand.js').CommandVariables} */
const command = (title) => ({
  type: 'task.create',
  input: taskInput(title),
  projectId: PROJECT,
  requestId: `${Date.now()}:${crypto.randomUUID()}`,
  accountRevision: '',
});

function accepted() {
  return Response.json({ opId: 'op', rev: {}, changes: {} });
}

/** Obsah databáze fronty bez pomoci aplikačního kódu. */
async function stored() {
  if (!(await indexedDB.databases()).some(({ name }) => name === 'onward-queue')) return [];
  const db = await new Promise((resolve, reject) => {
    const open = indexedDB.open('onward-queue');
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  try {
    return await new Promise((resolve, reject) => {
      const read = db.transaction('commands').objectStore('commands').getAll();
      read.onsuccess = () => resolve(read.result.sort((a, b) => a.seq - b.seq));
      read.onerror = () => reject(read.error);
    });
  } finally {
    db.close();
  }
}
const storedTitles = async () => (await stored()).map((entry) => entry.variables.input.title);

/** Drží zápisy do fronty, dokud se nezavolá vrácená funkce (transakce téhož úložiště čekají). */
async function holdQueue() {
  await claimCommands(); // založí databázi
  const db = await new Promise((resolve, reject) => {
    const open = indexedDB.open('onward-queue');
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  const commands = db.transaction('commands', 'readwrite').objectStore('commands');
  let released = false;
  const spin = () => {
    commands.get('-').onsuccess = () => {
      if (!released) spin();
    };
  };
  spin();
  const release = () => {
    released = true;
    db.close();
  };
  db.onversionchange = release;
  return release;
}

/** Nová „karta“: vlastní moduly aplikace a vlastní QueryClient nad společnou IndexedDB. */
async function openPage() {
  vi.resetModules();
  const [queue, persist, useCommand, rejected, status] = await Promise.all([
    import('./commandQueue.js'),
    import('./persist.js'),
    import('../api/useCommand.js'),
    import('./rejectedCommands.js'),
    import('./ConnectionStatus.jsx'),
  ]);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  useCommand.registerCommandDefaults(client);
  return {
    queue,
    persist,
    client,
    rejected,
    /** Lišta stavu připojení této karty (TS55). */
    renderStatus: () =>
      render(
        <QueryClientProvider client={client}>
          <status.ConnectionStatus />
        </QueryClientProvider>,
      ),
    run: (type, input) => useCommand.runCommand(client, type, input),
    /** Otevření stránky: obnova cache a fronty jako v `PersistQueryClientProvider`. */
    async reload() {
      await persistQueryClientRestore({
        queryClient: client,
        persister: persist.persister,
        maxAge: persist.persistOptions.maxAge,
        buster: persist.persistOptions.buster,
      });
      await persist.startQueuedCommands(client);
    },
  };
}

/** Web Locks, které jsou v jsdom k dispozici jen jako rozhraní. */
function installLocks() {
  const held = new Set();
  /** @type {[string, () => void][]} */
  const waiters = [];
  Object.defineProperty(navigator, 'locks', {
    configurable: true,
    value: {
      held,
      request(name, optionsOrCallback, maybeCallback) {
        const options = typeof optionsOrCallback === 'function' ? {} : optionsOrCallback;
        const callback =
          typeof optionsOrCallback === 'function' ? optionsOrCallback : maybeCallback;
        if (held.has(name)) {
          if (options.ifAvailable) return Promise.resolve(callback(null));
          return new Promise((resolve) => waiters.push([name, () => resolve(callback({ name }))]));
        }
        held.add(name);
        return Promise.resolve(callback({ name })).finally(() => held.delete(name));
      },
    },
  });
  /** Karta zanikla: zámek se uvolní a čekající požadavky na něj dostanou řadu. */
  return {
    release(/** @type {string} */ name) {
      held.delete(name);
      for (const [waiting, grant] of waiters.splice(0)) {
        if (waiting === name) grant();
        else waiters.push([waiting, grant]);
      }
    },
  };
}

/** Cache uložená v zařízení (snímek `PersistedClient`), jaký zapsal `persist.js`. */
const savedCache = (client, overrides = {}) =>
  set(
    'onward-cache',
    {
      buster: 'onward-cache-v1',
      timestamp: Date.now(),
      clientState: dehydrate(client, {
        shouldDehydrateQuery: () => true,
        shouldDehydrateMutation: (mutation) => mutation.state.status === 'pending',
      }),
      ...overrides,
    },
    cacheStore,
  );

beforeEach(() => {
  onlineManager.setOnline(false);
});
afterEach(async () => {
  cleanup(); // Před opětovným připojením už žádný QueryClientProvider nesmí obnovovat mutace.
  await del('onward-cache', cacheStore);
  await clear(rejectedStore);
  await new Promise((resolve, reject) => {
    // Vyčkat i při zablokování: jinak následující test může načíst příkazy z předchozího.
    const request = indexedDB.deleteDatabase('onward-queue');
    request.onsuccess = () => resolve(undefined);
    request.onerror = () => reject(request.error);
  });
  localStorage.clear();
  onlineManager.setOnline(true);
  Reflect.deleteProperty(navigator, 'locks');
  vi.unstubAllGlobals();
});

describe('saving (TS41)', () => {
  it('is saved only after the transaction commits, and the banner follows it', async () => {
    const release = await holdQueue();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    registerCommandDefaults(client);
    client.setQueryData(keys.project(PROJECT), state());
    render(
      <QueryClientProvider client={client}>
        <ConnectionStatus />
      </QueryClientProvider>,
    );
    act(() => onlineManager.setOnline(false));

    await act(async () => {
      await runCommand(client, 'task.create', taskInput('Čeká na zápis')).applied;
    });
    await sleep(30);
    // Změna je vidět, ale zápis do zařízení ještě neskončil: banner ho za uložený nevydává.
    expect(titlesOf(client)).toEqual(['Čeká na zápis']);
    expect([...getCommandStates().values()]).toEqual(['saving']);
    expect(screen.getByRole('status')).toHaveTextContent('Můžete dál pracovat');
    expect(screen.getByRole('status')).not.toHaveTextContent('čeká v tomto zařízení');

    release();
    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent(
        'Jste offline. 1 změna čeká v tomto zařízení',
      ),
    );
    expect([...getCommandStates().values()]).toEqual(['stored']);
    expect(await storedTitles()).toEqual(['Čeká na zápis']);
  });

  it('says so when the device cannot store a change, and never claims it is saved', async () => {
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
      throw new DOMException('quota', 'QuotaExceededError');
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    registerCommandDefaults(client);
    client.setQueryData(keys.project(PROJECT), state());
    render(
      <QueryClientProvider client={client}>
        <ConnectionStatus />
      </QueryClientProvider>,
    );
    act(() => onlineManager.setOnline(false));
    await act(async () => {
      await runCommand(client, 'task.create', taskInput('Nejde uložit')).applied;
    });
    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent(
        'Nepodařilo se uložit v tomto zařízení: 1 změna',
      ),
    );
    expect(screen.getByRole('status')).not.toHaveTextContent('čeká v tomto zařízení');
    expect(await stored()).toEqual([]);
  });

  it('keeps the command in the queue until it is delivered, then removes it', async () => {
    const fetchMock = vi.fn(async (/** @type {any} */ _url, /** @type {any} */ _init) =>
      accepted(),
    );
    vi.stubGlobal('fetch', fetchMock);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    registerCommandDefaults(client);
    client.setQueryData(keys.project(PROJECT), state());
    const pending = runCommand(client, 'task.create', taskInput('Odešlu'));
    await pending.applied;
    await waitFor(async () => expect(await storedTitles()).toEqual(['Odešlu']));
    onlineManager.setOnline(true);
    await act(() => client.resumePausedMutations());
    expect(await pending).toMatchObject({ ok: true });
    await waitFor(async () => expect(await stored()).toEqual([]));
  });

  it('does not let a delete overtake the write of the same command', async () => {
    const release = await holdQueue();
    const saved = command('Rychle hotovo');
    const saving = saveCommand(saved);
    const discarding = discardCommand(saved.requestId);
    release();
    await Promise.all([saving, discarding]);
    expect(await stored()).toEqual([]);
    expect(getCommandStates().size).toBe(0);
  });

  it('stores Retry-After so a reload does not retry early, and never recreates a finished command', async () => {
    const saved = command('Čekání');
    await saveCommand(saved);
    const retryAt = Date.now() + 60_000;
    await updateCommand(saved.requestId, { retryAt });
    expect((await stored())[0].variables.retryAt).toBe(retryAt);
    await discardCommand(saved.requestId);
    await updateCommand(saved.requestId, { retryAt: 1 });
    expect(await stored()).toEqual([]);
  });
});

describe('reload and restore (TS41)', () => {
  it('a change confirmed as saved survives an immediate reload although the cache snapshot never caught up', async () => {
    const before = new QueryClient();
    before.setQueryData(keys.project(PROJECT), state());
    await savedCache(before); // snímek z doby před změnou

    const tab = await openPage();
    await tab.reload();
    expect(titlesOf(tab.client)).toEqual([]);
    const pending = tab.run('task.create', taskInput('Hned po potvrzení'));
    await pending.applied;
    await waitFor(() => expect([...tab.queue.getCommandStates().values()]).toEqual(['stored']));
    // „Zavření karty“ ještě před zápisem cache: v zařízení je jen starý snímek a fronta.
    expect(await storedTitles()).toEqual(['Hned po potvrzení']);

    const reloaded = await openPage();
    await reloaded.reload();
    expect(titlesOf(reloaded.client)).toEqual(['Hned po potvrzení']);
    expect(reloaded.client.getMutationCache().getAll()).toHaveLength(1);
    expect(reloaded.client.getMutationCache().getAll()[0].state.isPaused).toBe(true);
    expect(reloaded.client.getQueryState(keys.project(PROJECT))?.isInvalidated).toBe(false);
  });

  it('does not apply a change twice when the snapshot already contains it', async () => {
    const tab = await openPage();
    tab.client.setQueryData(keys.project(PROJECT), state());
    const pending = tab.run('task.create', taskInput('Jednou'));
    await pending.applied;
    await waitFor(() => expect([...tab.queue.getCommandStates().values()]).toEqual(['stored']));
    await savedCache(tab.client); // snímek už změnu i její mutaci obsahuje

    const reloaded = await openPage();
    await reloaded.reload();
    expect(titlesOf(reloaded.client)).toEqual(['Jednou']);
    expect(reloaded.client.getMutationCache().getAll()).toHaveLength(1);
  });

  it('delivers in order with the original idempotency keys, also after a second reload while the first attempt is lost', async () => {
    const tab = await openPage();
    tab.client.setQueryData(keys.project(PROJECT), state());
    const inputs = ['první', 'druhá', 'třetí'].map(taskInput);
    for (const input of inputs) await tab.run('task.create', input).applied;
    await waitFor(async () => expect(await stored()).toHaveLength(3));
    const keysInStore = (await stored()).map((entry) => entry.key);
    expect(keysInStore.every((key) => /^\d{13}:/.test(key))).toBe(true);

    // První obnova: odpověď nikdy nedorazí (zavření karty za letu).
    const lost = vi.fn(
      (/** @type {any} */ _url, /** @type {any} */ _init) => new Promise(() => {}),
    );
    vi.stubGlobal('fetch', lost);
    onlineManager.setOnline(true);
    const first = await openPage();
    await first.reload();
    await waitFor(() => expect(lost).toHaveBeenCalledTimes(1));
    expect(lost.mock.calls[0][1].headers['idempotency-key']).toBe(keysInStore[0]);
    expect(await stored()).toHaveLength(3); // nic se neztratilo ani za letu

    // Druhá obnova pošle totéž znovu, nic navíc, a po úspěchu fronta zmizí.
    const sent = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url, init) => {
        sent.push([JSON.parse(init.body).title, init.headers['idempotency-key']]);
        return accepted();
      }),
    );
    const second = await openPage();
    await second.reload();
    await waitFor(() => expect(sent).toHaveLength(3));
    expect(sent).toEqual([
      ['první', keysInStore[0]],
      ['druhá', keysInStore[1]],
      ['třetí', keysInStore[2]],
    ]);
    await waitFor(async () => expect(await stored()).toEqual([]));
  });

  it('keeps the queue when the cache is expired or from another version', async () => {
    const stale = new QueryClient();
    stale.setQueryData(keys.project(PROJECT), state());
    const tab = await openPage();
    await saveCommand(command('Přežije cache'));

    for (const overrides of [
      { timestamp: Date.now() - 8 * 24 * 60 * 60 * 1000 },
      { buster: 'onward-cache-v0' },
    ]) {
      await savedCache(stale, overrides);
      const reloaded = await openPage();
      await reloaded.reload();
      expect(await get('onward-cache', cacheStore)).toBeUndefined(); // cache zahozena
      expect(reloaded.client.getQueryData(keys.project(PROJECT))).toBeUndefined();
      expect(reloaded.client.getMutationCache().getAll()).toHaveLength(1);
      expect(await storedTitles()).toEqual(['Přežije cache']); // fronta zůstala
    }
    expect(tab.queue).toBeDefined();
  });

  it('moves commands from the old single snapshot into the queue once', async () => {
    const withKey = { ...command('Starý s klíčem'), accountRevision: undefined };
    const withoutKey = {
      type: 'task.create',
      input: taskInput('Starý bez klíče'),
      projectId: PROJECT,
    };
    const old = (variables) => ({
      mutationKey: ['command', 'task.create'],
      scope: { id: PROJECT },
      state: {
        context: undefined,
        data: undefined,
        error: null,
        failureCount: 0,
        failureReason: null,
        isPaused: true,
        status: 'pending',
        variables,
        submittedAt: 0,
      },
    });
    const before = new QueryClient();
    before.setQueryData(keys.project(PROJECT), state());
    await savedCache(before);
    const snapshot = await get('onward-cache', cacheStore);
    snapshot.clientState.mutations = [old(withKey), old(withoutKey)];
    await set('onward-cache', snapshot, cacheStore);

    const migrated = await openPage();
    await migrated.reload();
    expect(await storedTitles()).toEqual(['Starý s klíčem', 'Starý bez klíče']);
    const [, unkeyed] = await stored();
    expect(unkeyed.key).toMatch(/^legacy:/);
    expect(unkeyed.variables.requestId).toBeUndefined();
    expect(unkeyed.variables.accountRevision).toBe(accountToken());
    expect(titlesOf(migrated.client)).toEqual([]); // změna byla ve snímku; tady jen ve frontě
    expect(migrated.client.getMutationCache().getAll()).toHaveLength(2);

    // Příkazy odešly. Starý snímek zůstal v zařízení, ale už je neoživí.
    const sent = vi.fn(async (/** @type {any} */ _url, /** @type {any} */ _init) => accepted());
    vi.stubGlobal('fetch', sent);
    onlineManager.setOnline(true);
    await act(() => migrated.client.resumePausedMutations());
    await waitFor(async () => expect(await stored()).toEqual([]));
    expect(sent.mock.calls.map(([, init]) => init.headers['idempotency-key'])).toEqual([
      withKey.requestId,
      undefined,
    ]);
    await set('onward-cache', snapshot, cacheStore);
    const again = await openPage();
    await again.reload();
    expect(again.client.getMutationCache().getAll()).toEqual([]);
    expect(await stored()).toEqual([]);
  });
});

describe('two tabs (TS41)', () => {
  it('independent offline changes in two tabs are both kept, and a live tab keeps its own', async () => {
    const locks = installLocks();
    const cache = new QueryClient();
    cache.setQueryData(keys.project(PROJECT), state());
    await savedCache(cache);
    const first = await openPage();
    const second = await openPage();
    await first.reload();
    await second.reload();

    first.run('task.create', taskInput('Z první karty'));
    second.run('task.create', taskInput('Z druhé karty'));
    await waitFor(async () =>
      expect((await storedTitles()).sort()).toEqual(['Z druhé karty', 'Z první karty']),
    );
    // Druhá karta přepsala sdílenou cache vlastním snímkem: fronta o nic nepřišla.
    await savedCache(second.client);
    expect((await storedTitles()).sort()).toEqual(['Z druhé karty', 'Z první karty']);

    // Nově otevřená karta cizí živé příkazy nepřebírá…
    const third = await openPage();
    await third.reload();
    expect(third.client.getMutationCache().getAll()).toEqual([]);

    // …ale ty z karty, která mezitím zmizela, dokončí po připojení (a jen ty).
    const owner = (await stored()).find(
      (entry) => entry.variables.input.title === 'Z první karty',
    ).owner;
    locks.release(`onward.queue.${owner}`);
    const fetchMock = vi.fn(async (/** @type {any} */ _url, /** @type {any} */ _init) =>
      accepted(),
    );
    vi.stubGlobal('fetch', fetchMock);
    onlineManager.setOnline(true);
    await third.persist.adoptQueuedCommands(third.client);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).title).toBe('Z první karty');
    await waitFor(async () => expect(await storedTitles()).toEqual(['Z druhé karty']));
  });

  it('two tabs cannot adopt the same command', async () => {
    const dead = await openPage();
    await dead.queue.saveCommand(command('Osiřelý'));
    const a = await openPage();
    const b = await openPage();
    const [fromA, fromB] = await Promise.all([a.queue.claimCommands(), b.queue.claimCommands()]);
    expect(fromA.commands.length + fromB.commands.length).toBe(1);
  });
});

describe('sign-out (TS41)', () => {
  it('clearing the device removes queued commands and a write already in flight does not bring them back', async () => {
    const release = await holdQueue();
    const saved = command('Zápis za letu');
    const saving = saveCommand(saved);
    await sleep(10); // transakce zápisu už je založená, jen čeká
    const clearing = clearDeviceData();
    release();
    await Promise.all([saving, clearing]);
    expect(await stored()).toEqual([]);
    expect(getCommandStates().size).toBe(0);
  });

  it('a sign-out in another tab before the write starts means nothing is written', async () => {
    await claimCommands();
    const saved = command('Pozdě');
    const saving = saveCommand(saved);
    localStorage.setItem('onward.logout', 'pending:other-tab');
    expect(await saving).toBe(false);
    expect(await stored()).toEqual([]);
    expect(getCommandStates().size).toBe(0);
    // Za probíhajícího odhlášení se nezapisuje vůbec.
    expect(await saveCommand(command('Také ne'))).toBe(false);
    expect(await stored()).toEqual([]);
  });

  it('commands left over from another sign-in are dropped, not sent as the new account', async () => {
    const stale = { ...command('Starý účet'), accountRevision: 'confirmed:old' };
    await saveCommand(stale);
    const dead = await openPage();
    const { commands } = await dead.queue.claimCommands();
    expect(commands).toEqual([]);
    expect(await stored()).toEqual([]);
  });

  it('a restore that races with sign-out returns nothing', async () => {
    const tab = await openPage();
    await tab.queue.saveCommand(command('Nepřežije'));
    const reloaded = await openPage();
    const restoring = reloaded.persist.persister.restoreClient();
    localStorage.setItem('onward.logout', 'pending:now');
    expect(await restoring).toBeUndefined();
  });
});

describe('account boundary across tabs (TS41)', () => {
  /** Karta s příkazem `project.create` čekajícím offline, uloženým v zařízení. */
  async function tabWithQueuedProject() {
    const tab = await openPage();
    const pending = tab.run(
      'project.create',
      projectFromTemplate('empty', {
        id: crypto.randomUUID(),
        name: 'Starý účet',
        locale: 'cs',
        newId: () => crypto.randomUUID(),
      }),
    );
    await pending.applied;
    await waitFor(async () => expect(await stored()).toHaveLength(1));
    return { tab, pending };
  }

  async function expectNeverSent({ tab, pending }) {
    const fetchMock = vi.fn(async (/** @type {any} */ _url, /** @type {any} */ _init) =>
      accepted(),
    );
    vi.stubGlobal('fetch', fetchMock);
    onlineManager.setOnline(true);
    await tab.client.resumePausedMutations();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await Promise.race([pending, sleep(50)])).toMatchObject({ ok: false });
    expect(await stored()).toEqual([]);
  }

  it("another account signing in on the device drops the old tab's queue and its late writes", async () => {
    localStorage.setItem('onward.lastUser', 'u1');
    const old = await tabWithQueuedProject();
    // Starší karta ještě zapisuje další příkaz, když se ve druhé kartě přihlásí jiný účet.
    const late = old.tab.queue.saveCommand(command('Pozdní zápis'));
    await finishSignIn(new QueryClient(), { id: 'u2', email: 'b@test.cz' });
    expect(await late).toBe(false);
    await expectNeverSent(old);
  });

  it('a 401 in one tab invalidates what other tabs still have queued', async () => {
    const old = await tabWithQueuedProject();
    await signOutOnUnauthorized(new QueryClient(), 'UNAUTHORIZED');
    await expectNeverSent(old);
  });

  it('a queued command of an earlier account state is dropped on restore even if the data wipe did not finish', async () => {
    const old = await tabWithQueuedProject();
    advanceAccountEpoch(); // jiná karta smazala data, ale mazání fronty nedoběhlo
    const reloaded = await openPage();
    await reloaded.reload();
    expect(reloaded.client.getMutationCache().getAll()).toEqual([]);
    expect(await stored()).toEqual([]);
    expect(old.tab).toBeDefined();
  });

  it('the old tab drops its in-memory data and queue when another tab wipes the device', async () => {
    const client = new QueryClient();
    registerCommandDefaults(client);
    client.setQueryData(keys.project(PROJECT), state());
    runCommand(client, 'task.create', taskInput('V paměti staré karty'));
    expect(client.getMutationCache().getAll()).toHaveLength(1);
    render(
      <LogoutBoundary client={client}>
        <p>aplikace</p>
      </LogoutBoundary>,
    );
    await act(async () => {
      advanceAccountEpoch();
      window.dispatchEvent(new StorageEvent('storage', { key: 'onward.account' }));
      await sleep(20);
    });
    expect(client.getMutationCache().getAll()).toEqual([]);
    expect(client.getQueryData(keys.project(PROJECT))).toBeUndefined();
    expect(screen.getByText('aplikace')).toBeInTheDocument();
  });
});

describe('rejected commands (TS55)', () => {
  const notFound = () =>
    Response.json(
      { type: 'about:blank', title: 'Not found', status: 404, code: 'NOT_FOUND' },
      { status: 404 },
    );
  const storedRejected = async () => (await entries(rejectedStore)).map(([, value]) => value);
  const statusBar = () => screen.getByText(/se neuložil/).closest('[role="status"]');

  /** Dvě změny čekají v zařízení, po obnově stránky je server odmítne (položka mezitím zmizela). */
  async function rejectTwoAfterReload() {
    localStorage.setItem('onward.lastUser', 'u1');
    const writer = await openPage();
    writer.client.setQueryData(keys.project(PROJECT), state());
    for (const title of ['První úkol', 'Druhý úkol']) {
      await writer.run('task.create', taskInput(title)).applied;
    }
    await waitFor(async () => expect(await stored()).toHaveLength(2));

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => notFound()),
    );
    onlineManager.setOnline(true);
    const tab = await openPage();
    await tab.reload();
    await waitFor(() => expect(tab.rejected.useRejectedStore.getState().entries).toHaveLength(2));
    await waitFor(async () => expect(await storedRejected()).toHaveLength(2));
    expect(await stored()).toEqual([]); // z fronty zmizely, v seznamu zůstaly
    return tab;
  }

  it('two restored commands rejected with 404 stay visible, survive another reload, and dismissing works from the keyboard', async () => {
    const tab = await rejectTwoAfterReload();
    tab.renderStatus();
    const bar = statusBar();
    expect(bar).toHaveTextContent('2 změny se neuložily');
    expect(bar).toHaveAttribute('aria-live', 'polite');
    // Toast neříká jen „něco selhalo“, ale kterou položku.
    expect(
      tab.rejected.describeRejected(tab.rejected.useRejectedStore.getState().entries[0]),
    ).toMatch(/Přidání úkolu „(První|Druhý) úkol“/);
    cleanup();

    // Další obnova stránky: seznam se načte ze zařízení.
    const reloaded = await openPage();
    reloaded.renderStatus();
    await waitFor(() => expect(statusBar()).toHaveTextContent('2 změny se neuložily'));
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Zobrazit seznam' }));
    const dialog = await screen.findByRole('dialog', { name: 'Neuložené změny' });
    const list = within(dialog).getByRole('list', { name: 'Odmítnuté změny' });
    expect(list).toHaveAttribute('aria-live', 'polite');
    const items = within(list).getAllByRole('listitem');
    expect(items.map((item) => item.textContent)).toEqual([
      expect.stringMatching(/Přidání úkolu „Druhý úkol“.*Obnovte stránku/s),
      expect.stringMatching(/Přidání úkolu „První úkol“.*Obnovte stránku/s),
    ]);

    // Klávesnicí: tlačítko „Odstranit“ první položky.
    const dismiss = within(items[0]).getByRole('button', {
      name: /Odstranit ze seznamu: Přidání úkolu „Druhý úkol“/,
    });
    dismiss.focus();
    await user.keyboard('{Enter}');
    await waitFor(() => expect(within(list).getAllByRole('listitem')).toHaveLength(1));
    await waitFor(async () => expect(await storedRejected()).toHaveLength(1));
    await waitFor(() =>
      expect(within(list).getByRole('button', { name: /První úkol/ })).toHaveFocus(),
    );
    cleanup();

    // Odstranění přežije obnovení stránky.
    const third = await openPage();
    third.renderStatus();
    await waitFor(() => expect(statusBar()).toHaveTextContent('1 změna se neuložila'));
    await user.click(screen.getByRole('button', { name: 'Zobrazit seznam' }));
    await user.click(await screen.findByRole('button', { name: 'Vymazat vše' }));
    await waitFor(() => expect(screen.queryByText(/se neuložil/)).not.toBeInTheDocument());
    await waitFor(async () => expect(await storedRejected()).toEqual([]));
  });

  it('F1: an offline change over a Free plan limit is rejected on delivery and explained with the plan', async () => {
    localStorage.setItem('onward.lastUser', 'u1');
    const writer = await openPage();
    writer.client.setQueryData(keys.project(PROJECT), state());
    await writer.run('task.create', taskInput('Šestý projekt navíc')).applied;
    await waitFor(async () => expect(await stored()).toHaveLength(1));

    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json(
          {
            type: 'about:blank',
            title: 'Forbidden',
            status: 403,
            code: 'QUOTA_EXCEEDED',
            issues: [{ quota: 'tasks', limit: 1000, plan: 'free' }],
          },
          { status: 403 },
        ),
      ),
    );
    onlineManager.setOnline(true);
    const tab = await openPage();
    await tab.reload();
    await waitFor(async () => expect(await storedRejected()).toHaveLength(1));
    expect(await stored()).toEqual([]);
    const [entry] = await storedRejected();
    expect(entry).toMatchObject({ code: 'QUOTA_EXCEEDED', quota: 'tasks', plan: 'free' });
    cleanup();

    // Po obnově stránky (seznam ze zařízení) důvod pořád mluví o tarifu Free.
    const reloaded = await openPage();
    reloaded.renderStatus();
    await waitFor(() => expect(statusBar()).toHaveTextContent('1 změna se neuložila'));
    await userEvent.setup().click(screen.getByRole('button', { name: 'Zobrazit seznam' }));
    const dialog = await screen.findByRole('dialog', { name: 'Neuložené změny' });
    expect(dialog).toHaveTextContent(/limit tarifu Free/);
  });

  it('another account on the device never sees the list, and sign-out clears it', async () => {
    const tab = await rejectTwoAfterReload();
    cleanup();

    localStorage.setItem('onward.lastUser', 'u2');
    const other = await openPage();
    other.renderStatus();
    await act(async () => {
      await sleep(50);
    });
    expect(screen.queryByText(/se neuložil/)).not.toBeInTheDocument();
    expect(other.rejected.useRejectedStore.getState().entries).toEqual([]);
    cleanup();

    // Odhlášení původního účtu seznam smaže i ze zařízení.
    localStorage.setItem('onward.lastUser', 'u1');
    await finishSignOut(tab.client);
    expect(await storedRejected()).toEqual([]);
  });

  it('keeps only the newest entries when too many changes are rejected', async () => {
    localStorage.setItem('onward.lastUser', 'u1');
    const tab = await openPage();
    const { MAX_REJECTED } = tab.rejected;
    for (let i = 0; i < MAX_REJECTED + 5; i++) {
      tab.rejected.addRejected({
        id: `r${i}`,
        type: 'task.delete',
        title: `T${i}`,
        code: 'NOT_FOUND',
        at: i,
      });
    }
    await waitFor(async () => expect(await storedRejected()).toHaveLength(MAX_REJECTED));
    const kept = tab.rejected.useRejectedStore.getState().entries;
    expect(kept).toHaveLength(MAX_REJECTED);
    expect(kept[0].title).toBe(`T${MAX_REJECTED + 4}`);
    expect(kept.some((entry) => entry.title === 'T0')).toBe(false);
  });
});
