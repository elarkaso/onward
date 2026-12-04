import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dayHeading } from '../../i18n/dates.js';
import { useLocaleStore } from '../../i18n/index.js';
import { useUndoStore } from '../undo/store.js';
import { registerCommandDefaults } from '../../api/useCommand.js';
import { SearchPage, resultSummary } from './SearchPage.jsx';
import { TodayPage, groupByDue } from './ViewPages.jsx';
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

function renderWith(element, path = '/') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  // Jako v aplikaci (app/queryClient.js): odeslání a společné zpracování příkazů.
  registerCommandDefaults(queryClient);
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

beforeEach(() => useUndoStore.setState({ toast: null, lastOpId: null }));
afterEach(() => {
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

  it('completing loads the project, runs the domain command, ticks at once and offers undo', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      if (url === `/api/projects/${PROJECT}`) return json(projectResponse);
      if (url === `/api/tasks/${TASK}/complete` && init.method === 'POST') {
        return json({ opId: 'op-1', rev: {}, changes: { tasks: { upsert: [], remove: [] } } });
      }
      throw new Error(`unexpected ${url}`);
    });
    renderGroup();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Dokončit: Objednat dlažbu' }));
    expect(screen.getByRole('checkbox', { name: 'Znovu otevřít: Objednat dlažbu' })).toBeChecked();
    await waitFor(() => expect(useUndoStore.getState().toast?.message).toBe('Dokončeno'));
    expect(useUndoStore.getState().lastOpId).toBe('op-1');
    expect(fetchSpy.mock.calls.map(([url]) => url)).toEqual([
      `/api/projects/${PROJECT}`,
      `/api/tasks/${TASK}/complete`,
    ]);
  });

  it('reverts the tick and explains the error when the server refuses', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) =>
      url === `/api/projects/${PROJECT}`
        ? json(projectResponse)
        : json({ status: 409, code: 'PROJECT_ARCHIVED' }, 409),
    );
    renderGroup();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Dokončit: Objednat dlažbu' }));
    await waitFor(() => expect(useUndoStore.getState().toast?.tone).toBe('error'));
    expect(screen.getByRole('checkbox', { name: 'Dokončit: Objednat dlažbu' })).not.toBeChecked();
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
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy.mock.calls[0][0]).toBe('/api/search?q=dlaz');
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
    expect(fetchSpy).not.toHaveBeenCalled();

    await userEvent.type(input, 'l');
    await screen.findByText('Nalezen 1 úkol');
    await userEvent.type(input, '{Enter}');
    await waitFor(() => expect(router.state.location.pathname).toBe(`/p/${PROJECT}/u/${TASK}`));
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
