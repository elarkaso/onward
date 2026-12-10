import { createState, executeCommand } from '@onward/domain';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderRoutes } from '../../test/renderRoutes.jsx';
import { ToastHost } from '../undo/ToastHost.jsx';
import { useUndoStore } from '../undo/store.js';
import { ProjectPage } from './ProjectPage.jsx';
import { useSelectionStore } from './selection.js';
import { useViewStore } from './viewStore.js';

const PROJECT = crypto.randomUUID();
const SECTION = crypto.randomUUID();
const BACKLOG = crypto.randomUUID();
const [A, B, C, D] = [1, 2, 3, 4].map(() => crypto.randomUUID());
const now = '2026-12-01T10:00:00.000Z';
const dateFields = { createdAt: now, updatedAt: now };
const task = (_id, rank, title) => ({
  _id,
  title,
  rank,
  projectId: PROJECT,
  sectionId: SECTION,
  parentId: null,
  priority: 'none',
  done: false,
  doneAt: null,
  due: null,
  note: '',
  ...dateFields,
});
const section = (_id, name, rank) => ({
  _id,
  projectId: PROJECT,
  name,
  rank,
  collapsed: false,
  ...dateFields,
});

/** Server: stejné doménové příkazy jako API (`/api/tasks/bulk/…`), zaznamenává požadavky. */
function openProject() {
  const project = {
    _id: PROJECT,
    name: 'Byt',
    rank: 'a0',
    status: /** @type {const} */ ('active'),
    archivedAt: null,
    rev: 1,
    ...dateFields,
  };
  const sections = [section(SECTION, 'Koupelna', 'a0'), section(BACKLOG, 'Backlog', 'a1')];
  /** @type {any[]} */
  let tasks = [
    task(A, 'a0', 'Alfa'),
    task(B, 'a1', 'Beta'),
    task(C, 'a2', 'Gama'),
    task(D, 'a3', 'Delta'),
  ];
  let before = tasks;
  /** @type {{ method: string, url: string, body: any }[]} */
  const requests = [];
  const run = (type, input) => {
    const state = createState({ projects: [project], sections, tasks });
    const { changes } = executeCommand(type, state, input, new Date());
    before = tasks;
    const next = new Map(tasks.map((doc) => [doc._id, doc]));
    for (const id of changes.tasks?.remove ?? []) next.delete(id);
    for (const doc of changes.tasks?.upsert ?? []) next.set(doc._id, doc);
    tasks = [...next.values()];
    return Response.json({ opId: 'op-1', changes });
  };
  const fetch = vi.fn(async (url, options = {}) => {
    const body = options.body ? JSON.parse(options.body) : undefined;
    if (options.method) requests.push({ method: options.method, url, body });
    if (url === `/api/projects/${PROJECT}`) return Response.json({ project, sections, tasks });
    if (url.startsWith('/api/projects?')) {
      return Response.json({ projects: [{ ...project, sections, stats: {} }] });
    }
    const bulk = url.match(/^\/api\/tasks\/bulk\/(complete|update|move|delete)$/);
    if (bulk) return run(`task.${bulk[1]}Many`, body);
    if (url === '/api/ops/op-1/undo') {
      const changes = { tasks: { upsert: before, remove: [] } };
      tasks = before;
      return Response.json({ changes, projectIds: [PROJECT] });
    }
    throw new Error(`Unexpected request: ${options.method} ${url}`);
  });
  vi.stubGlobal('fetch', fetch);
  const router = renderRoutes(
    [
      {
        path: '/p/:projectId',
        element: (
          <>
            <ProjectPage />
            <ToastHost />
          </>
        ),
        children: [{ path: 'u/:taskId' }],
      },
    ],
    `/p/${PROJECT}`,
  );
  const sent = (urlPart) => requests.filter((r) => r.url.includes(urlPart)).map((r) => r.body);
  return { router, sent, current: () => tasks };
}

const row = (title) => screen.getByRole('treeitem', { name: new RegExp(`^${title}`) });
const selectedTitles = () =>
  screen
    .getAllByRole('treeitem')
    .filter((item) => item.getAttribute('aria-selected') === 'true')
    .map((item) => item.textContent);
const bar = () => screen.getByRole('toolbar', { name: 'Hromadné akce' });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 8, 10, 0, 0));
  useViewStore.setState({ expanded: new Set(), doneOpen: new Set(), adding: null });
  useUndoStore.setState({ toast: null, lastOpId: null });
  useSelectionStore.getState().clear();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('F4 výběr více úkolů a hromadné akce', () => {
  it('Ctrl + klik a Shift + klik vybírají bez otevření detailu; čtečka slyší počet', async () => {
    const user = userEvent.setup();
    const { router } = openProject();
    await screen.findByText('Alfa');
    expect(screen.getByRole('tree', { name: 'Koupelna' })).toHaveAttribute(
      'aria-multiselectable',
      'true',
    );

    await user.keyboard('{Control>}');
    await user.click(row('Beta'));
    await user.keyboard('{/Control}');
    await user.keyboard('{Shift>}');
    await user.click(row('Delta'));
    await user.keyboard('{/Shift}');

    expect(selectedTitles()).toEqual(['Beta', 'Gama', 'Delta']);
    expect(router.state.location.pathname).toBe(`/p/${PROJECT}`);
    expect(screen.getAllByText('Vybráno: 3 úkoly')).toHaveLength(2); // lišta + oznámení
    expect(bar()).toBeInTheDocument();

    // Obyčejný klik výběr zruší a otevře detail.
    await user.click(row('Alfa'));
    expect(selectedTitles()).toEqual([]);
    expect(screen.getByText('Výběr zrušen')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(`/p/${PROJECT}/u/${A}`);
  });

  it('jen klávesnice: Shift + ↓ vybírá, X dokončí výběr jedním požadavkem, Zpět vrátí skupinu', async () => {
    const user = userEvent.setup();
    const { sent, current } = openProject();
    await screen.findByText('Alfa');
    row('Alfa').focus();
    await user.keyboard('{Shift>}{ArrowDown}{ArrowDown}{/Shift}');
    expect(selectedTitles()).toEqual(['Alfa', 'Beta', 'Gama']);
    expect(row('Gama')).toHaveFocus();

    await user.keyboard('x');
    await screen.findByText('Dokončeno: 3 úkoly');
    expect(sent('/bulk/complete')).toEqual([{ ids: [A, B, C], today: '2026-12-08' }]);
    expect(current().filter((t) => t.done)).toHaveLength(3);
    expect(selectedTitles()).toEqual([]);

    await user.click(screen.getByRole('button', { name: 'Zpět' }));
    await waitFor(() => expect(current().every((t) => !t.done)).toBe(true));
    expect(sent('/undo')).toHaveLength(1);
  });

  it('Ctrl + A vybere vše, Esc výběr zruší; Shift + mezerník přidá a odebere řádek', async () => {
    const user = userEvent.setup();
    openProject();
    await screen.findByText('Alfa');
    row('Beta').focus();
    await user.keyboard('{Control>}a{/Control}');
    expect(selectedTitles()).toEqual(['Alfa', 'Beta', 'Gama', 'Delta']);
    await user.keyboard('{Escape}');
    expect(selectedTitles()).toEqual([]);
    expect(screen.queryByRole('toolbar', { name: 'Hromadné akce' })).not.toBeInTheDocument();

    await user.keyboard('{Shift>} {/Shift}');
    row('Delta').focus();
    await user.keyboard('{Shift>} {/Shift}');
    expect(selectedTitles()).toEqual(['Beta', 'Delta']);
    await user.keyboard('{Shift>} {/Shift}');
    expect(selectedTitles()).toEqual(['Beta']);
  });

  it('lišta: priorita, termín, přesun a smazání (každá akce jeden požadavek s výběrem v pořadí)', async () => {
    const user = userEvent.setup();
    const { sent, current } = openProject();
    await screen.findByText('Alfa');
    await user.keyboard('{Control>}');
    await user.click(row('Gama'));
    await user.click(row('Alfa'));
    await user.keyboard('{/Control}');

    await user.click(within(bar()).getByRole('button', { name: 'Priorita' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Vysoká' }));
    await screen.findByText('Priorita: Vysoká (2 úkoly)');
    expect(sent('/bulk/update')).toEqual([{ ids: [A, C], priority: 'high' }]);

    await user.click(within(bar()).getByRole('button', { name: 'Termín' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Zítra' }));
    await waitFor(() => expect(sent('/bulk/update')).toHaveLength(2));
    expect(sent('/bulk/update')[1]).toEqual({ ids: [A, C], due: '2026-12-09' });
    // Výběr po změně termínu a priority zůstává.
    expect(selectedTitles()).toHaveLength(2);

    await user.click(within(bar()).getByRole('button', { name: 'Přesunout…' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(await within(dialog).findByRole('option', { name: 'Backlog' }));
    await screen.findByText('Přesunuto do Backlog: 2 úkoly');
    expect(sent('/bulk/move')).toEqual([{ ids: [A, C], sectionId: BACKLOG, today: '2026-12-08' }]);
    expect(
      current()
        .filter((t) => t.sectionId === BACKLOG)
        .map((t) => t.title),
    ).toEqual(['Alfa', 'Gama']);

    await user.keyboard('{Control>}');
    await user.click(row('Beta'));
    await user.click(row('Delta'));
    await user.keyboard('{/Control}');
    await user.click(within(bar()).getByRole('button', { name: 'Smazat' }));
    await screen.findByText('Smazáno: 2 úkoly');
    expect(sent('/bulk/delete')).toEqual([{ ids: [B, D] }]);
    expect(screen.queryByText('Beta')).not.toBeInTheDocument();
  });

  it('dotyk: „Vybrat úkoly“ zapne režim výběru, klepnutí vybírá místo otevření detailu', async () => {
    const user = userEvent.setup();
    const { router } = openProject();
    await screen.findByText('Alfa');
    await user.click(screen.getByRole('button', { name: 'Akce projektu' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Vybrat úkoly' }));
    expect(screen.getByText('Klepnutím na úkoly je vyberete.')).toBeInTheDocument();
    await user.click(row('Beta'));
    await user.click(row('Gama'));
    expect(selectedTitles()).toEqual(['Beta', 'Gama']);
    expect(router.state.location.pathname).toBe(`/p/${PROJECT}`);
    await user.click(within(bar()).getByRole('button', { name: 'Zrušit výběr' }));
    expect(screen.queryByRole('toolbar', { name: 'Hromadné akce' })).not.toBeInTheDocument();
  });
});
