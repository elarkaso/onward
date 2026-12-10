import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { localDateString } from '@onward/domain';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { viewQueryOptions } from '../../api/queries.js';
import { dayHeading } from '../../i18n/dates.js';
import { useLocaleStore } from '../../i18n/index.js';
import { useUndoStore } from '../undo/store.js';
import { registerCommandDefaults } from '../../api/useCommand.js';
import { SearchPage, resultSummary } from './SearchPage.jsx';
import { NoDuePage, TodayPage, UpcomingPage, groupByDue } from './ViewPages.jsx';
import { useUpcomingRangeStore } from './upcomingRange.js';
import { TaskGroup } from './ViewTaskRow.jsx';

const PROJECT = crypto.randomUUID();
const SECTION = crypto.randomUUID();
const TASK = crypto.randomUUID();
const now = '2026-12-01T10:00:00.000Z';

const task = {
  _id: TASK,
  projectId: PROJECT,
  sectionId: SECTION,
  parentId: null,
  rank: 'a0',
  title: 'Objednat dlažbu',
  done: false,
  doneAt: null,
  priority: 'high',
  due: '2026-12-01',
  createdAt: now,
  updatedAt: now,
  hasNote: true,
  progress: { done: 1, total: 2 },
  context: {
    projectName: 'Byt',
    projectStatus: 'active',
    sectionName: 'Backlog',
    parents: ['Koupelna'],
  },
};
const projectResponse = {
  project: {
    _id: PROJECT,
    name: 'Byt',
    rank: 'a0',
    status: 'active',
    archivedAt: null,
    rev: 1,
    createdAt: now,
    updatedAt: now,
  },
  sections: [
    {
      _id: SECTION,
      projectId: PROJECT,
      name: 'Backlog',
      rank: 'a0',
      collapsed: false,
      createdAt: now,
      updatedAt: now,
    },
  ],
  tasks: [{ ...task, note: 'x', hasNote: undefined, progress: undefined, context: undefined }],
};

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const TODAY = '2026-12-04';
const viewUrl = (url) => String(url).startsWith('/api/views/today?');
const todayView = (tasks) => json({ today: TODAY, tasks, truncated: false });

/** Řádky v pohledu „Dnes“ ukazují data z cache: příkazy je mění přes optimistickou změnu. */
const renderToday = () => renderWith(<TodayPage />);

/** `me` = přihlášený uživatel v cache (F1: jeho tarif). */
function renderWith(element, path = '/', me = undefined) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  // Jako v aplikaci (app/queryClient.js): odeslání a společné zpracování příkazů.
  registerCommandDefaults(queryClient);
  if (me) queryClient.setQueryData(['me'], me);
  const router = createMemoryRouter(
    [
      { path: '/', element },
      { path: '/hledat', element },
      { path: '/p/:id/u/:taskId', element: <p>Detail otevřen</p> },
    ],
    { initialEntries: [path] },
  );
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

beforeEach(() => {
  useUndoStore.setState({ toast: null, lastOpId: null });
  localStorage.clear();
  useUpcomingRangeStore.setState({ days: 14 });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  useLocaleStore.setState({ preference: 'cs' });
});

describe('helpers', () => {
  it('dayHeading: „Zítra · so 5. 12.“, other days capitalised, year only when different', () => {
    expect(dayHeading('2026-12-05', '2026-12-04', 'cs')).toBe('Zítra · so 5. 12.');
    expect(dayHeading('2026-12-07', '2026-12-04', 'cs')).toBe('Po 7. 12.');
    expect(dayHeading('2027-01-04', '2026-12-30', 'cs')).toBe('Po 4. 1. 2027');
  });

  it('groupByDue keeps the server order and groups by date', () => {
    const groups = groupByDue([{ due: 'a' }, { due: 'a' }, { due: 'b' }]);
    expect(groups.map(([due, list]) => [due, list.length])).toEqual([
      ['a', 2],
      ['b', 1],
    ]);
  });

  it('resultSummary uses Czech plurals and says when results are capped', () => {
    expect(resultSummary(1, 1)).toBe('Nalezen 1 úkol');
    expect(resultSummary(3, 3)).toBe('Nalezeny 3 úkoly');
    expect(resultSummary(50, 120)).toBe('Zobrazeno 50 nejlepších z 120 úkolů');
  });
});

describe('ViewTaskRow', () => {
  const renderGroup = () =>
    renderWith(<TaskGroup id="overdue" title="Po termínu" tasks={[task]} today="2026-12-04" />);

  it('shows where the task lives, its badges and links to the detail', () => {
    renderGroup();
    const group = screen.getByRole('region', { name: /Po termínu/ });
    const item = within(group).getByRole('listitem');
    expect(item).toHaveTextContent('Byt › Backlog › Koupelna');
    expect(item).toHaveTextContent('Po termínu · 1. 12.');
    expect(item).toHaveTextContent('1/2');
    expect(within(item).getByRole('link', { name: 'Objednat dlažbu' })).toHaveAttribute(
      'href',
      `/p/${PROJECT}/u/${TASK}`,
    );
  });

  it('completing loads a missing project, runs the domain command, ticks at once and offers undo', async () => {
    let completed = false;
    let release;
    const gate = new Promise((resolve) => (release = resolve)); // odpověď serveru čeká na kontrolu řádku
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      if (viewUrl(url)) return todayView(completed ? [] : [task]);
      if (url === `/api/projects/${PROJECT}`) return json(projectResponse);
      if (url === `/api/tasks/${TASK}/complete` && init.method === 'POST') {
        await gate;
        completed = true;
        return json({ opId: 'op-1', rev: {}, changes: { tasks: { upsert: [], remove: [] } } });
      }
      throw new Error(`unexpected ${url}`);
    });
    renderToday();
    await userEvent.click(
      await screen.findByRole('checkbox', { name: 'Dokončit: Objednat dlažbu' }),
    );
    expect(
      await screen.findByRole('checkbox', { name: 'Znovu otevřít: Objednat dlažbu' }),
    ).toBeChecked();
    release();
    await waitFor(() => expect(useUndoStore.getState().toast?.message).toBe('Dokončeno'));
    expect(useUndoStore.getState().lastOpId).toBe('op-1');
    const urls = fetchSpy.mock.calls.map(([url]) => String(url));
    expect(urls.filter((url) => !viewUrl(url))).toEqual([
      `/api/projects/${PROJECT}`,
      `/api/tasks/${TASK}/complete`,
    ]);
  });

  it('completing a repeating task moves it to its next date: no tick, the row leaves Today, the toast names the date', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 4, 10, 0, 0));
    const repeating = {
      ...task,
      title: 'Zalít květiny',
      due: TODAY,
      hasNote: false,
      progress: null,
      repeat: { unit: 'day', interval: 1, from: 'due' },
    };
    const doc = {
      ...repeating,
      note: '',
      hasNote: undefined,
      progress: undefined,
      context: undefined,
    };
    let completed = false;
    let body;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      if (viewUrl(url)) return todayView(completed ? [] : [repeating]);
      if (url === `/api/projects/${PROJECT}`) return json({ ...projectResponse, tasks: [doc] });
      if (url === `/api/tasks/${TASK}/complete` && init.method === 'POST') {
        body = JSON.parse(String(init.body));
        completed = true;
        const next = { ...doc, due: '2026-12-05' };
        return json({ opId: 'op-1', rev: {}, changes: { tasks: { upsert: [next], remove: [] } } });
      }
      throw new Error(`unexpected ${url}`);
    });
    renderToday();
    const row = (await screen.findByText('Zalít květiny')).closest('li');
    expect(row).toHaveTextContent('Každý den'); // štítek opakování
    await userEvent.click(within(row).getByRole('checkbox', { name: 'Dokončit: Zalít květiny' }));

    // Hned po kliknutí: není zaškrtnutý a z „Dnes“ zmizel (nový termín je zítra).
    await waitFor(() => expect(screen.queryByText('Zalít květiny')).not.toBeInTheDocument());
    expect(
      screen.queryByRole('checkbox', { name: 'Znovu otevřít: Zalít květiny' }),
    ).not.toBeInTheDocument();
    await waitFor(() =>
      expect(useUndoStore.getState().toast?.message).toBe('Další termín: so 5. 12.'),
    );
    expect(body).toEqual({ today: TODAY });
    expect(useUndoStore.getState().lastOpId).toBe('op-1');
  });

  it('reverts the tick and explains the error when the server refuses', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) =>
      viewUrl(url)
        ? todayView([task])
        : url === `/api/projects/${PROJECT}`
          ? json(projectResponse)
          : json({ status: 409, code: 'PROJECT_ARCHIVED' }, 409),
    );
    renderToday();
    await userEvent.click(
      await screen.findByRole('checkbox', { name: 'Dokončit: Objednat dlažbu' }),
    );
    await waitFor(() => expect(useUndoStore.getState().toast?.tone).toBe('error'));
    expect(
      await screen.findByRole('checkbox', { name: 'Dokončit: Objednat dlažbu' }),
    ).not.toBeChecked();
  });

  it('disables completing in archived projects (read-only)', () => {
    renderWith(
      <TaskGroup
        id="x"
        title="Úkoly"
        tasks={[{ ...task, context: { ...task.context, projectStatus: 'archived' } }]}
      />,
    );
    expect(screen.getByRole('checkbox', { name: 'Dokončit: Objednat dlažbu' })).toBeDisabled();
    expect(screen.getByRole('listitem')).toHaveTextContent('v archivu');
  });
});

describe('due date menu (N20)', () => {
  const group = (props = {}) =>
    renderWith(
      <TaskGroup
        id="overdue"
        title="Po termínu"
        tasks={[task]}
        today="2026-12-04"
        dueMenu
        {...props}
      />,
    );

  it('offers only Today, Tomorrow, In a week and No due date, no custom date', async () => {
    group();
    await userEvent.click(screen.getByRole('button', { name: 'Změnit termín: Objednat dlažbu' }));
    const items = within(screen.getByRole('menu')).getAllByRole('menuitem');
    expect(items.map((item) => item.textContent)).toEqual([
      'Dnes',
      'Zítra',
      'Za týden',
      'Bez termínu',
    ]);
  });

  it('is absent without dueMenu (search)', () => {
    group({ dueMenu: false });
    expect(screen.queryByRole('button', { name: /Změnit termín/ })).toBeNull();
  });

  it('is absent for archived projects', () => {
    group({
      tasks: [{ ...task, context: { ...task.context, projectStatus: 'archived' } }],
    });
    expect(screen.queryByRole('button', { name: /Změnit termín/ })).toBeNull();
  });

  it('postponing loads a missing project, patches only the due date, moves the row at once and offers undo', async () => {
    let patched = false;
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      if (viewUrl(url)) return todayView(patched ? [] : [task]);
      if (url === `/api/projects/${PROJECT}`) return json(projectResponse);
      if (url === `/api/tasks/${TASK}` && init.method === 'PATCH') {
        patched = true;
        return json({ opId: 'op-2', rev: {}, changes: { tasks: { upsert: [], remove: [] } } });
      }
      throw new Error(`unexpected ${url}`);
    });
    renderToday();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Změnit termín: Objednat dlažbu' }),
    );
    await userEvent.click(screen.getByRole('menuitem', { name: 'Zítra' }));

    // Termín zítra už do „Dnes“ nepatří: řádek zmizí z pohledu hned.
    await waitFor(() => expect(screen.queryByRole('link', { name: 'Objednat dlažbu' })).toBeNull());
    await waitFor(() =>
      expect(useUndoStore.getState().toast?.message).toBe('Termín změněn: Zítra'),
    );
    expect(useUndoStore.getState().lastOpId).toBe('op-2');
    const patch = fetchSpy.mock.calls.find(([, init]) => init?.method === 'PATCH');
    expect(JSON.parse(String(patch[1].body))).toEqual({ due: '2026-12-05' });
  });

  it.each([
    ['In a week is today + 7', 'Za týden', { due: '2026-12-11' }, 'Termín změněn: 11. 12.'],
    ['No due date clears the term', 'Bez termínu', { due: null }, 'Termín odebrán'],
  ])('%s', async (_name, item, body, message) => {
    const bodies = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      if (viewUrl(url)) return todayView([task]);
      if (url === `/api/projects/${PROJECT}`) return json(projectResponse);
      bodies.push(JSON.parse(String(init.body)));
      return json({ opId: 'op-3', rev: {}, changes: { tasks: { upsert: [], remove: [] } } });
    });
    renderToday();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Změnit termín: Objednat dlažbu' }),
    );
    await userEvent.click(screen.getByRole('menuitem', { name: item }));
    await waitFor(() => expect(bodies).toEqual([body]));
    await waitFor(() => expect(useUndoStore.getState().toast?.message).toBe(message));
  });

  it('reverts the shown date and explains the error when the server refuses', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) =>
      viewUrl(url)
        ? todayView([task])
        : url === `/api/projects/${PROJECT}`
          ? json(projectResponse)
          : json({ status: 409, code: 'PROJECT_ARCHIVED' }, 409),
    );
    renderToday();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Změnit termín: Objednat dlažbu' }),
    );
    await userEvent.click(screen.getByRole('menuitem', { name: 'Zítra' }));
    await waitFor(() => expect(useUndoStore.getState().toast?.tone).toBe('error'));
    expect(await screen.findByRole('listitem')).toHaveTextContent('Po termínu · 1. 12.');
  });
});

describe('UpcomingPage range (N23)', () => {
  const upcomingTask = { ...task, due: '2026-12-10' };
  const respond = (days, tasks) =>
    json({ today: '2026-12-04', until: '2026-12-18', tasks, truncated: false, days });
  const daysInUrl = (url) => Number(new URL(String(url), 'http://x').searchParams.get('days'));

  it('keeps a separate cache entry per range (offline variants)', () => {
    const key = (days) => viewQueryOptions('upcoming', { today: '2026-12-04', days }).queryKey;
    expect(key(7)).not.toEqual(key(14));
    expect(key(14)).not.toEqual(key(30));
    expect(viewQueryOptions('today', { today: '2026-12-04', days: 30 }).queryKey).toEqual([
      'views',
      'today',
      '2026-12-04',
    ]);
  });

  it('requests 14 days by default and puts days into the URL for each range', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (url) => respond(daysInUrl(url), [upcomingTask]));
    renderWith(<UpcomingPage />);
    expect(await screen.findByText('1 úkol v příštích 14 dnech')).toBeVisible();
    expect(fetchSpy.mock.calls[0][0]).toMatch(
      /^\/api\/views\/upcoming\?today=\d{4}-\d\d-\d\d&days=14$/,
    );

    const range = screen.getByRole('radiogroup', { name: 'Rozsah nadcházejících úkolů' });
    expect(within(range).getByRole('radio', { name: '14 dní' })).toBeChecked();
    await userEvent.click(within(range).getByRole('radio', { name: '30 dní' }));
    expect(await screen.findByText('1 úkol v příštích 30 dnech')).toBeVisible();
    expect(fetchSpy.mock.calls.at(-1)[0]).toMatch(/&days=30$/);

    await userEvent.click(within(range).getByRole('radio', { name: '7 dní' }));
    expect(await screen.findByText('1 úkol v příštích 7 dnech')).toBeVisible();
    expect(fetchSpy.mock.calls.at(-1)[0]).toMatch(/&days=7$/);
  });

  it('shows results and empty text for the selected range only, never those of the previous one', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      const days = daysInUrl(url);
      return respond(days, days === 30 ? [upcomingTask] : []);
    });
    renderWith(<UpcomingPage />);
    expect(
      await screen.findByText('V příštích 14 dnech nemá žádný otevřený úkol termín.'),
    ).toBeVisible();
    await userEvent.click(screen.getByRole('radio', { name: '30 dní' }));
    expect(await screen.findByRole('link', { name: 'Objednat dlažbu' })).toBeVisible();
    await userEvent.click(screen.getByRole('radio', { name: '7 dní' }));
    expect(
      await screen.findByText('V příštích 7 dnech nemá žádný otevřený úkol termín.'),
    ).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Objednat dlažbu' })).toBeNull();
  });

  it('remembers the choice in the device and ignores a stored value the server would not get', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => respond(30, []));
    localStorage.setItem(
      'onward.upcomingRange',
      JSON.stringify({ state: { days: 30 }, version: 0 }),
    );
    await useUpcomingRangeStore.persist.rehydrate();
    renderWith(<UpcomingPage />);
    expect(await screen.findByText('0 úkolů v příštích 30 dnech')).toBeVisible();
    expect(fetchSpy.mock.calls[0][0]).toMatch(/&days=30$/);
    expect(screen.getByRole('radio', { name: '30 dní' })).toBeChecked();

    localStorage.setItem(
      'onward.upcomingRange',
      JSON.stringify({ state: { days: 999 }, version: 0 }),
    );
    await useUpcomingRangeStore.persist.rehydrate();
    expect(useUpcomingRangeStore.getState().days).toBe(14);
  });

  it('persists a new choice so a reload restores it', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => respond(7, []));
    renderWith(<UpcomingPage />);
    await userEvent.click(await screen.findByRole('radio', { name: '7 dní' }));
    expect(JSON.parse(localStorage.getItem('onward.upcomingRange')).state.days).toBe(7);
  });

  it('F1: Free plan disables ranges over its limit, explains why and uses the longest allowed one', async () => {
    const free = {
      id: 'free',
      trial: false,
      until: null,
      features: { liveSync: false, upcomingDays: 14 },
    };
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (url) =>
        String(url).startsWith('/api/auth/plan')
          ? json({ plan: free, quotas: {}, usage: {} })
          : respond(daysInUrl(url), []),
      );
    // Uložená volba z doby placeného tarifu zůstává, jen se nepoužije.
    useUpcomingRangeStore.setState({ days: 30 });
    renderWith(<UpcomingPage />, '/', { id: 'u1', email: 'ja@onward.cz', plan: free });
    expect(await screen.findByText('0 úkolů v příštích 14 dnech')).toBeVisible();
    const viewCalls = fetchSpy.mock.calls.filter(([url]) => String(url).startsWith('/api/views/'));
    expect(viewCalls.map(([url]) => daysInUrl(url))).toEqual([14]);

    const range = screen.getByRole('radiogroup', { name: 'Rozsah nadcházejících úkolů' });
    expect(within(range).getByRole('radio', { name: '14 dní' })).toBeChecked();
    expect(within(range).getByRole('radio', { name: '30 dní' })).toBeDisabled();
    expect(range).toHaveAccessibleDescription(/Tarif Free ukazuje nejvýš 14 dní dopředu/);
    expect(screen.getByRole('link', { name: 'Tarif a limity účtu' })).toHaveAttribute(
      'href',
      '/ucet',
    );
    expect(useUpcomingRangeStore.getState().days).toBe(30);
  });

  it('English: range options, subtitle and empty text per range', async () => {
    useLocaleStore.setState({ preference: 'en' });
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => respond(14, []));
    renderWith(<UpcomingPage />);
    expect(await screen.findByText('0 tasks in the next 14 days')).toBeVisible();
    await userEvent.click(screen.getByRole('radio', { name: '30 days' }));
    expect(await screen.findByText('No open task is due in the next 30 days.')).toBeVisible();
  });
});

/** Požadavky hledání (stránka hledání si kromě nich načítá i štítky pro filtr). */
const searchCalls = (spy) =>
  spy.mock.calls.filter(([url]) => String(url).startsWith('/api/search'));

describe('SearchPage', () => {
  it('searches after a short pause, keeps the query in the URL and highlights matches', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      json({
        terms: ['dlaz'],
        tasks: [{ ...task, noteSnippet: '…pokládka dlažby…' }],
        total: 1,
      }),
    );
    const router = renderWith(<SearchPage />, '/hledat');
    await userEvent.type(screen.getByLabelText('Hledat v úkolech'), 'dlaz');

    expect(await screen.findByText('Nalezen 1 úkol')).toBeVisible();
    expect(router.state.location.search).toBe('?q=dlaz');
    expect(searchCalls(fetchSpy)).toHaveLength(1);
    expect(searchCalls(fetchSpy)[0][0]).toBe('/api/search?q=dlaz');
    const marks = screen.getAllByText((_, el) => el?.tagName === 'MARK').map((m) => m.textContent);
    expect(marks).toEqual(['dlaž', 'dlaž']);
  });

  it('does not query the server for a single letter, Enter opens the first result', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => json({ terms: ['dl'], tasks: [task], total: 1 }));
    const router = renderWith(<SearchPage />, '/hledat');
    const input = screen.getByLabelText('Hledat v úkolech');
    await userEvent.type(input, 'd');
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(searchCalls(fetchSpy)).toHaveLength(0);

    await userEvent.type(input, 'l');
    await screen.findByText('Nalezen 1 úkol');
    await userEvent.type(input, '{Enter}');
    await waitFor(() => expect(router.state.location.pathname).toBe(`/p/${PROJECT}/u/${TASK}`));
  });
});

describe('SearchPage: open only (N24)', () => {
  const doneTask = { ...task, _id: crypto.randomUUID(), title: 'Dlažba hotová', done: true };
  const searchUrl = (url) => new URL(String(url), 'http://x');

  it('the filter goes to the URL and the server, keeps the open task, drops the done one and survives the detail', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      const open = searchUrl(url).searchParams.get('open') === '1';
      const tasks = open ? [task] : [task, doneTask];
      return json({ terms: ['dlaz'], tasks, total: tasks.length });
    });
    const router = renderWith(<SearchPage />, '/hledat');
    await userEvent.type(screen.getByLabelText('Hledat v úkolech'), 'dlaz');
    expect(await screen.findByText('Nalezeny 2 úkoly')).toBeVisible();

    await userEvent.click(screen.getByRole('checkbox', { name: 'Jen otevřené' }));
    expect(await screen.findByText('Nalezen 1 úkol')).toBeVisible();
    expect(screen.getByRole('link', { name: /^Objednat/ })).toBeVisible();
    expect(screen.queryByRole('link', { name: /hotová/ })).toBeNull();
    expect(router.state.location.search).toBe('?q=dlaz&open=1');
    expect(searchCalls(fetchSpy).at(-1)[0]).toBe('/api/search?q=dlaz&open=1');

    // Detail a zpět: filtr i výsledky zůstanou (URL a klíč dotazu), bez dalšího požadavku.
    await userEvent.click(screen.getByRole('link', { name: /^Objednat/ }));
    expect(await screen.findByText('Detail otevřen')).toBeVisible();
    const calls = searchCalls(fetchSpy).length;
    await router.navigate(-1);
    expect(await screen.findByRole('checkbox', { name: 'Jen otevřené' })).toBeChecked();
    expect(screen.getByLabelText('Hledat v úkolech')).toHaveValue('dlaz');
    expect(screen.getByText('Nalezen 1 úkol')).toBeVisible();
    expect(screen.queryByRole('link', { name: /hotová/ })).toBeNull();
    expect(
      searchCalls(fetchSpy)
        .slice(calls)
        .every(([url]) => String(url).endsWith('&open=1')),
    ).toBe(true);
  });

  it('typing keeps the filter in the URL', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      json({ terms: ['dlaz'], tasks: [task], total: 1 }),
    );
    const router = renderWith(<SearchPage />, '/hledat?open=1');
    expect(screen.getByRole('checkbox', { name: 'Jen otevřené' })).toBeChecked();
    await userEvent.type(screen.getByLabelText('Hledat v úkolech'), 'dlaz');
    await screen.findByText('Nalezen 1 úkol');
    expect(router.state.location.search).toBe('?q=dlaz&open=1');
  });
});

describe('SearchPage: filtry (F3)', () => {
  const LABELS = [
    { name: 'doma', open: 1, total: 1 },
    { name: 'nákup', open: 2, total: 3 },
  ];
  /** Odpovídá na štítky pro nabídku filtru a na hledání; hledání zaznamenává. */
  const server = (tasks = [task]) =>
    vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (url) =>
        String(url) === '/api/labels'
          ? json({ labels: LABELS })
          : json({ terms: [], tasks, total: tasks.length }),
      );

  it('filters from the URL go to the server and an empty query lists the matching tasks', async () => {
    const fetchSpy = server();
    renderWith(
      <SearchPage />,
      `/hledat?label=${encodeURIComponent('nákup')}&priority=high&due=week`,
    );
    expect(await screen.findByText('Nalezen 1 úkol')).toBeVisible();
    const calls = searchCalls(fetchSpy);
    expect(calls).toHaveLength(1);
    expect(calls[0][0]).toBe(
      `/api/search?q=&label=${encodeURIComponent('nákup')}&priority=high&due=week&today=${localDateString()}`,
    );
    expect(screen.getByLabelText('Hledat v úkolech')).toHaveValue('');
    expect(screen.getByRole('combobox', { name: 'Priorita' })).toHaveValue('high');
    expect(screen.getByRole('combobox', { name: 'Termín' })).toHaveValue('week');
    await waitFor(() =>
      expect(screen.getByRole('combobox', { name: 'Štítek' })).toHaveValue('nákup'),
    );
  });

  it('without a query and a filter nothing is searched', async () => {
    const fetchSpy = server();
    renderWith(<SearchPage />, '/hledat');
    await screen.findByRole('option', { name: 'nákup' });
    expect(searchCalls(fetchSpy)).toHaveLength(0);
    expect(screen.getByRole('status')).toHaveTextContent(/Bez textu vypíše úkoly podle filtrů/);
  });

  it('choosing filters writes them to the URL next to the query and the open-only flag', async () => {
    const fetchSpy = server();
    const router = renderWith(<SearchPage />, '/hledat?q=dlaz&open=1');
    await screen.findByText('Nalezen 1 úkol');
    await screen.findByRole('option', { name: 'doma' });

    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Štítek' }), 'doma');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Priorita' }), 'none');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Termín' }), 'overdue');
    expect(router.state.location.search).toBe(
      `?q=dlaz&open=1&label=doma&priority=none&due=overdue`,
    );
    await waitFor(() =>
      expect(searchCalls(fetchSpy).at(-1)[0]).toBe(
        `/api/search?q=dlaz&open=1&label=doma&priority=none&due=overdue&today=${localDateString()}`,
      ),
    );

    // Zrušení filtru ho z URL i požadavku odstraní.
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Termín' }), '');
    expect(router.state.location.search).toBe('?q=dlaz&open=1&label=doma&priority=none');
    // Psaní nezahodí filtry.
    await userEvent.type(screen.getByLabelText('Hledat v úkolech'), 'b');
    await waitFor(() =>
      expect(router.state.location.search).toBe('?q=dlazb&open=1&label=doma&priority=none'),
    );
  });

  it('a filter with no result gets its own empty text; an unknown label from the URL stays selectable', async () => {
    server([]);
    renderWith(<SearchPage />, '/hledat?label=smazany');
    expect(await screen.findByText('Nic nenalezeno')).toBeVisible();
    expect(screen.getByText(/Žádný úkol neodpovídá zadaným filtrům/)).toBeVisible();
    expect(screen.getByRole('combobox', { name: 'Štítek' })).toHaveValue('smazany');
  });

  it('ignores an unknown priority or due value in the URL', async () => {
    const fetchSpy = server();
    renderWith(<SearchPage />, '/hledat?q=dlaz&priority=urgent&due=never');
    await screen.findByText('Nalezen 1 úkol');
    expect(searchCalls(fetchSpy)[0][0]).toBe('/api/search?q=dlaz');
  });
});

describe('NoDuePage (N27)', () => {
  const noDue = (title, projectId, projectName) => ({
    ...task,
    _id: crypto.randomUUID(),
    title,
    due: null,
    projectId,
    context: { ...task.context, projectName },
  });

  it('groups open tasks without a due date by project and offers the quick due menu', async () => {
    const other = crypto.randomUUID();
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      json({
        tasks: [noDue('Okapy', PROJECT, 'Byt'), noDue('Dřevo', other, 'Chata')],
        truncated: false,
      }),
    );
    renderWith(<NoDuePage />);
    expect(await screen.findByRole('heading', { name: 'Bez termínu', level: 1 })).toBeVisible();
    expect(await screen.findByText('2 úkoly bez termínu')).toBeVisible();
    expect(fetchSpy.mock.calls[0][0]).toBe('/api/views/no-due');
    const byt = screen.getByRole('region', { name: /^Byt/ });
    expect(within(byt).getByRole('link', { name: 'Okapy' })).toBeVisible();
    expect(screen.getByRole('region', { name: /^Chata/ })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Změnit termín: Okapy' })).toBeVisible();
  });

  it('says when every open task has a due date', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(json({ tasks: [], truncated: false }));
    renderWith(<NoDuePage />);
    expect(await screen.findByText('Všechno má termín')).toBeVisible();
  });
});

describe('English', () => {
  beforeEach(() => useLocaleStore.setState({ preference: 'en' }));

  it('Today renders the English heading, subtitle and empty state', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      json({ today: '2026-12-04', tasks: [], truncated: false }),
    );
    renderWith(<TodayPage />);
    expect(await screen.findByText('Nothing due today')).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Today' })).toBeVisible();
    expect(screen.getByText('0 tasks due today')).toBeVisible();
    expect(screen.getByText('No open task is due today or overdue.')).toBeVisible();
  });

  it('formats the search summary with English plurals and due labels in the row', () => {
    expect(resultSummary(1, 1)).toBe('Found 1 task');
    expect(resultSummary(3, 3)).toBe('Found 3 tasks');
    expect(resultSummary(50, 120)).toBe('Showing the top 50 of 120 tasks');
    renderWith(<TaskGroup id="overdue" title="Overdue" tasks={[task]} today="2026-12-04" />);
    expect(screen.getByRole('listitem')).toHaveTextContent('Overdue · Dec 1');
  });

  it('dayHeading follows the locale', () => {
    expect(dayHeading('2026-12-05', '2026-12-04', 'en')).toBe('Tomorrow · Sat Dec 5');
    expect(dayHeading('2026-12-07', '2026-12-04', 'en')).toBe('Mon Dec 7');
  });
});
