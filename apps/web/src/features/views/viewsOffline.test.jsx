import { createState } from '@onward/domain';
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { keys } from '../../api/keys.js';
import { registerCommandDefaults } from '../../api/useCommand.js';
import { getCommandStates } from '../../app/commandQueue.js';
import { Sidebar } from '../../app/Sidebar.jsx';
import { useUndoStore } from '../undo/store.js';
import { TodayPage, UpcomingPage } from './ViewPages.jsx';
import { useUpcomingRangeStore } from './upcomingRange.js';

// Pohledy „Dnes“ a „Nadcházející“ bez sítě (TS53, TS54): data jsou jen v cache a ve frontě v zařízení.

const PROJECT = crypto.randomUUID();
const SECTION = crypto.randomUUID();
const OVERDUE = crypto.randomUUID();
const DUE_TODAY = crypto.randomUUID();
const stamp = '2026-12-01T10:00:00.000Z';
const TODAY = '2026-12-04';

/** @type {any} */
const projectDoc = {
  _id: PROJECT,
  name: 'Byt',
  rank: 'a0',
  status: 'active',
  archivedAt: null,
  rev: 1,
  createdAt: stamp,
  updatedAt: stamp,
};
/** @type {any} */
const sectionDoc = {
  _id: SECTION,
  projectId: PROJECT,
  name: 'Backlog',
  rank: 'a0',
  collapsed: false,
  createdAt: stamp,
  updatedAt: stamp,
};
/** @returns {any} */
const taskDoc = (id, title, due, rank) => ({
  _id: id,
  projectId: PROJECT,
  sectionId: SECTION,
  parentId: null,
  rank,
  title,
  done: false,
  doneAt: null,
  priority: 'none',
  due,
  note: '',
  createdAt: stamp,
  updatedAt: stamp,
});
const viewRow = (doc) => {
  const { note: _note, ...rest } = doc;
  return {
    ...rest,
    hasNote: false,
    progress: null,
    context: {
      projectName: 'Byt',
      projectStatus: 'active',
      projectRank: 'a0',
      sectionName: 'Backlog',
      sectionRank: 'a0',
      sectionArchived: false,
      parents: [],
    },
  };
};
const overdueDoc = taskDoc(OVERDUE, 'Objednat dlažbu', '2026-12-03', 'a0');
const todayDoc = taskDoc(DUE_TODAY, 'Zavolat instalatéra', TODAY, 'a1');

const todayData = (tasks, day = TODAY) => ({ today: day, tasks, truncated: false });
const upcomingData = (tasks, day = TODAY, days = 14) => ({
  today: day,
  until: '2026-12-18',
  days,
  tasks,
  truncated: false,
});

/** @param {{ project?: boolean, today?: any[], upcoming?: any[] }} [options] */
function makeClient({ project = true, today = [overdueDoc, todayDoc], upcoming } = {}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  registerCommandDefaults(queryClient);
  if (project) {
    queryClient.setQueryData(
      keys.project(PROJECT),
      createState({
        projects: [projectDoc],
        sections: [sectionDoc],
        tasks: [overdueDoc, todayDoc],
      }),
    );
  }
  queryClient.setQueryData(keys.view('today', TODAY), todayData(today.map(viewRow)));
  if (upcoming) {
    queryClient.setQueryData(keys.view('upcoming', TODAY, 14), upcomingData(upcoming.map(viewRow)));
  }
  queryClient.setQueryData(keys.me, { id: 'u1', email: 'a@test.cz' });
  queryClient.setQueryData(keys.projects('active'), []);
  queryClient.setQueryData(keys.projects('archived'), []);
  queryClient.setQueryData(keys.trash, { items: [] });
  return queryClient;
}

function mount(queryClient, element) {
  const router = createMemoryRouter([{ path: '*', element }], { initialEntries: ['/'] });
  return render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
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

const read = (queryClient, key) => /** @type {any} */ (queryClient.getQueryData(key));
const checkbox = (name) => screen.getByRole('checkbox', { name });

let fetchSpy;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 4, 10, 0, 0) });
  fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'));
  onlineManager.setOnline(false);
  useUndoStore.setState({ toast: null, lastOpId: null });
  useUpcomingRangeStore.setState({ days: 14 });
});
afterEach(() => {
  vi.useRealTimers();
  onlineManager.setOnline(true);
});

describe('actions from Today without network (TS54)', () => {
  it('completing creates a persisted queue entry and the row stays completed after remount', async () => {
    const queryClient = makeClient();
    mount(queryClient, <TodayPage />);
    await userEvent.click(checkbox('Dokončit: Objednat dlažbu'));

    await waitFor(() => expect(checkbox('Znovu otevřít: Objednat dlažbu')).toBeChecked());
    await waitFor(() => expect([...getCommandStates().values()]).toEqual(['stored']));
    const queue = await stored();
    expect(queue).toHaveLength(1);
    expect(queue[0].variables).toMatchObject({
      type: 'task.complete',
      input: { id: OVERDUE },
      projectId: PROJECT,
    });

    // Znovu otevřená stránka (stejná cache, nová komponenta): změna přežila a nic neodešlo.
    cleanup();
    mount(queryClient, <TodayPage />);
    expect(checkbox('Znovu otevřít: Objednat dlažbu')).toBeChecked();
    expect(checkbox('Dokončit: Zavolat instalatéra')).not.toBeChecked();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(useUndoStore.getState().toast?.tone).not.toBe('error');
  });

  it('completing a repeating task queues the date of the action; the next due date is computed from it', async () => {
    const REPEATING = crypto.randomUUID();
    const repeatDoc = {
      ...taskDoc(REPEATING, 'Zalít květiny', TODAY, 'a2'),
      repeat: { unit: 'day', interval: 1, from: 'due' },
    };
    const queryClient = makeClient({ today: [repeatDoc] });
    queryClient.setQueryData(
      keys.project(PROJECT),
      createState({ projects: [projectDoc], sections: [sectionDoc], tasks: [repeatDoc] }),
    );
    mount(queryClient, <TodayPage />);
    await userEvent.click(checkbox('Dokončit: Zalít květiny'));

    // Úkol zůstal otevřený a odešel z „Dnes“ na nový termín.
    await waitFor(() => expect(screen.queryByText('Zalít květiny')).not.toBeInTheDocument());
    expect(read(queryClient, keys.project(PROJECT)).tasks.get(REPEATING)).toMatchObject({
      done: false,
      due: '2026-12-05',
    });
    await waitFor(() => expect([...getCommandStates().values()]).toEqual(['stored']));

    // Příkaz ve frontě nese datum akce, ne datum pozdějšího odeslání.
    vi.setSystemTime(new Date(2026, 11, 9, 8, 0, 0));
    const queue = await stored();
    expect(queue[0].variables).toMatchObject({
      type: 'task.complete',
      input: { id: REPEATING, today: TODAY },
    });
  });

  it('reopening a completed row queues the change as well', async () => {
    const queryClient = makeClient();
    mount(queryClient, <TodayPage />);
    await userEvent.click(checkbox('Dokončit: Objednat dlažbu'));
    await waitFor(() => expect(checkbox('Znovu otevřít: Objednat dlažbu')).toBeChecked());
    await userEvent.click(checkbox('Znovu otevřít: Objednat dlažbu'));
    await waitFor(() => expect(checkbox('Dokončit: Objednat dlažbu')).not.toBeChecked());
    await waitFor(async () =>
      expect((await stored()).map((entry) => entry.variables.type)).toEqual([
        'task.complete',
        'task.reopen',
      ]),
    );
  });

  it('the Today count in the navigation follows the queued change', async () => {
    const queryClient = makeClient();
    mount(
      queryClient,
      <>
        <Sidebar />
        <TodayPage />
      </>,
    );
    const badge = () => screen.getByLabelText(/úkol/, { selector: '[class*="count"]' });
    expect(badge()).toHaveTextContent('2');
    await userEvent.click(checkbox('Dokončit: Objednat dlažbu'));
    await waitFor(() => expect(badge()).toHaveTextContent('1'));
    await userEvent.click(checkbox('Dokončit: Zavolat instalatéra'));
    await waitFor(() =>
      expect(screen.queryByLabelText(/úkol/, { selector: '[class*="count"]' })).toBeNull(),
    );
  });

  it('postponing offline moves the row from Today to the cached Upcoming and shows it there', async () => {
    const queryClient = makeClient({ upcoming: [] });
    mount(queryClient, <TodayPage />);
    await userEvent.click(
      await screen.findByRole('button', { name: 'Změnit termín: Zavolat instalatéra' }),
    );
    await userEvent.click(screen.getByRole('menuitem', { name: 'Zítra' }));

    await waitFor(() => expect(screen.queryByText('Zavolat instalatéra')).toBeNull());
    const upcoming = read(queryClient, keys.view('upcoming', TODAY, 14));
    expect(upcoming.tasks.map((task) => [task.title, task.due])).toEqual([
      ['Zavolat instalatéra', '2026-12-05'],
    ]);
    expect(upcoming.tasks[0].context.projectName).toBe('Byt');
    expect(read(queryClient, keys.view('today', TODAY)).tasks.map((t) => t.title)).toEqual([
      'Objednat dlažbu',
    ]);

    cleanup();
    mount(queryClient, <UpcomingPage />);
    expect(screen.getByRole('link', { name: 'Zavolat instalatéra' })).toBeVisible();
    expect(await stored()).toHaveLength(1);
  });

  it('moving a row from Upcoming to today by an earlier due date adds it to Today', async () => {
    const future = taskDoc(crypto.randomUUID(), 'Naplánovat revizi', '2026-12-09', 'a2');
    const queryClient = makeClient({ upcoming: [future] });
    queryClient.setQueryData(
      keys.project(PROJECT),
      createState({
        projects: [projectDoc],
        sections: [sectionDoc],
        tasks: [overdueDoc, todayDoc, future],
      }),
    );
    mount(queryClient, <UpcomingPage />);
    await userEvent.click(
      await screen.findByRole('button', { name: 'Změnit termín: Naplánovat revizi' }),
    );
    await userEvent.click(screen.getByRole('menuitem', { name: 'Dnes' }));
    await waitFor(() => expect(screen.queryByText('Naplánovat revizi')).toBeNull());
    const titles = read(queryClient, keys.view('today', TODAY)).tasks.map((t) => t.title);
    expect(titles).toEqual(['Objednat dlažbu', 'Zavolat instalatéra', 'Naplánovat revizi']);
  });

  it('deleting a task removes its row from the cached views', async () => {
    const { runCommand } = await import('../../api/useCommand.js');
    const queryClient = makeClient({ upcoming: [] });
    const result = runCommand(queryClient, 'task.delete', { id: OVERDUE });
    await result.applied;
    expect(read(queryClient, keys.view('today', TODAY)).tasks.map((t) => t.title)).toEqual([
      'Zavolat instalatéra',
    ]);
  });

  it('a refused command restores the cached view', async () => {
    onlineManager.setOnline(true);
    fetchSpy.mockResolvedValue(
      Response.json({ status: 409, code: 'PROJECT_ARCHIVED' }, { status: 409 }),
    );
    const queryClient = makeClient();
    mount(queryClient, <TodayPage />);
    await userEvent.click(checkbox('Dokončit: Objednat dlažbu'));
    await waitFor(() => expect(useUndoStore.getState().toast?.tone).toBe('error'));
    await waitFor(() => expect(checkbox('Dokončit: Objednat dlažbu')).not.toBeChecked());
    expect(
      read(queryClient, keys.view('today', TODAY)).tasks.find((t) => t._id === OVERDUE).done,
    ).toBe(false);
  });

  it('a project that is not saved on the device fails visibly instead of hanging, and nothing changes', async () => {
    const queryClient = makeClient({ project: false });
    mount(queryClient, <TodayPage />);
    await userEvent.click(checkbox('Dokončit: Objednat dlažbu'));

    await waitFor(() => expect(useUndoStore.getState().toast?.tone).toBe('error'));
    expect(useUndoStore.getState().toast?.message).toContain('Byt');
    expect(checkbox('Dokončit: Objednat dlažbu')).not.toBeChecked();
    expect(getCommandStates().size).toBe(0);
    expect(await stored()).toEqual([]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe('day change (TS53)', () => {
  beforeEach(() => {
    vi.useRealTimers();
    vi.useFakeTimers({
      toFake: ['Date', 'setTimeout', 'clearTimeout'],
      now: new Date(2026, 11, 4, 23, 59, 30),
    });
  });

  it('switches Today to the new date at local midnight and shows saved tasks adjusted for it', async () => {
    const tomorrowDoc = taskDoc(crypto.randomUUID(), 'Odvézt suť', '2026-12-05', 'a2');
    const doneDoc = { ...taskDoc(crypto.randomUUID(), 'Hotovo včera', TODAY, 'a3'), done: true };
    const queryClient = makeClient({ upcoming: [tomorrowDoc] });
    // „Nadcházející“ stažené po „Dnes“ patří do odvozeného pohledu; dokončený úkol ne.
    queryClient.setQueryData(
      keys.view('today', TODAY),
      todayData([overdueDoc, todayDoc, doneDoc].map(viewRow)),
      { updatedAt: 1000 },
    );
    queryClient.setQueryData(
      keys.view('upcoming', TODAY, 14),
      upcomingData([tomorrowDoc].map(viewRow)),
      { updatedAt: 2000 },
    );
    mount(queryClient, <TodayPage />);
    expect(screen.getByText('1 úkol po termínu · 1 úkol na dnes')).toBeVisible();
    expect(screen.queryByRole('status')).toBeNull();

    await act(async () => {
      vi.advanceTimersByTime(31_000);
    });

    expect(read(queryClient, keys.view('today', '2026-12-05'))).toMatchObject({
      today: '2026-12-05',
      derivedFrom: TODAY,
    });
    const overdue = screen.getByRole('region', { name: /Po termínu/ });
    expect(
      within(overdue)
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toEqual(['Objednat dlažbu', 'Zavolat instalatéra']);
    const todayGroup = screen.getByRole('region', { name: /^Dnes/ });
    expect(within(todayGroup).getByRole('link', { name: 'Odvézt suť' })).toBeVisible();
    expect(screen.queryByText('Hotovo včera')).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent('uložené v tomto zařízení (4. 12.)');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('shows the saved Upcoming window moved to the new date and not the tasks that are now due', async () => {
    const tomorrowDoc = taskDoc(crypto.randomUUID(), 'Odvézt suť', '2026-12-05', 'a2');
    const laterDoc = taskDoc(crypto.randomUUID(), 'Koupit okna', '2026-12-10', 'a3');
    const queryClient = makeClient({ upcoming: [tomorrowDoc, laterDoc] });
    mount(queryClient, <UpcomingPage />);
    expect(screen.getAllByRole('link').map((link) => link.textContent)).toEqual([
      'Odvézt suť',
      'Koupit okna',
    ]);
    await act(async () => {
      vi.advanceTimersByTime(31_000);
    });
    // 5. 12. je teď dnešek, takže už není v „Nadcházejících“.
    expect(screen.getAllByRole('link').map((link) => link.textContent)).toEqual(['Koupit okna']);
    expect(read(queryClient, keys.view('upcoming', '2026-12-05', 14))).toMatchObject({
      until: '2026-12-19',
      derivedFrom: TODAY,
    });
  });

  it('shows nothing derived when no earlier data of the view is stored', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    registerCommandDefaults(queryClient);
    mount(queryClient, <TodayPage />);
    expect(screen.getByRole('status')).toHaveTextContent('zatím nejsou uložená v zařízení');
    expect(read(queryClient, keys.view('today', TODAY))).toBeUndefined();
  });
});
