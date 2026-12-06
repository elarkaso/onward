import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderRoutes } from '../../test/renderRoutes.jsx';
import { useUndoStore } from '../undo/store.js';
import { ProjectPage } from './ProjectPage.jsx';
import { useViewStore } from './viewStore.js';

const PROJECT = crypto.randomUUID();
const SECTION = crypto.randomUUID();
const FIRST = crypto.randomUUID();
const SECOND = crypto.randomUUID();
const now = '2026-12-01T10:00:00.000Z';
const path = `/p/${PROJECT}`;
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
const projectResponse = () => ({
  project: { _id: PROJECT, name: 'Byt', rank: 'a0', status: 'active', rev: 1, ...dateFields },
  sections: [
    {
      _id: SECTION,
      projectId: PROJECT,
      name: 'Koupelna',
      rank: 'a0',
      collapsed: false,
      ...dateFields,
    },
  ],
  tasks: [task(FIRST, 'a0', 'První úkol'), task(SECOND, 'a1', 'Druhý úkol')],
});

function openProject(initial = path, data = projectResponse()) {
  const fetch = vi.fn(async (url, options) => {
    if (url === `/api/projects/${PROJECT}`) return Response.json(data);
    if (url === '/api/tasks' && options?.method === 'POST') {
      const input = JSON.parse(options.body);
      const created = { ...task(input.id, 'a0', input.title), ...input };
      data.tasks.push(created);
      return Response.json({ changes: { tasks: { upsert: [created], remove: [] } } });
    }
    if (url === `/api/tasks/${FIRST}` && options?.method === 'PATCH') {
      const edited = { ...data.tasks[0], ...JSON.parse(options.body) };
      data.tasks[0] = edited;
      return Response.json({ changes: { tasks: { upsert: [edited], remove: [] } } });
    }
    throw new Error(`Unexpected request: ${options?.method} ${url}`);
  });
  vi.stubGlobal('fetch', fetch);
  const router = renderRoutes(
    [{ path: '/p/:projectId', element: <ProjectPage />, children: [{ path: 'u/:taskId' }] }],
    initial,
  );
  return { router, fetch };
}

beforeEach(() => {
  useViewStore.setState({
    expanded: new Set(),
    doneOpen: new Set(),
    adding: null,
    addingSection: false,
    lastSectionId: null,
  });
  useUndoStore.setState({ toast: null, lastOpId: null });
});
afterEach(() => vi.unstubAllGlobals());

describe('ProjectPage', () => {
  it('moves the tab stop through rows, opens the focused task and restores its focus', async () => {
    const user = userEvent.setup();
    const { router } = openProject();
    const first = await screen.findByRole('treeitem', { name: 'První úkol' });
    const second = screen.getByRole('treeitem', { name: 'Druhý úkol' });
    expect(first).toHaveAttribute('tabindex', '0');
    act(() => first.focus());
    await user.keyboard('{ArrowDown}');
    expect(second).toHaveFocus();
    expect(second).toHaveAttribute('tabindex', '0');
    expect(first).toHaveAttribute('tabindex', '-1');

    await user.keyboard('{Enter}');
    const detail = await screen.findByRole('complementary', { name: 'Detail úkolu' });
    expect(within(detail).getByRole('textbox', { name: 'Název úkolu' })).toHaveValue('Druhý úkol');
    expect(router.state.location.pathname).toBe(`${path}/u/${SECOND}`);
    await user.click(within(detail).getByRole('button', { name: 'Zavřít detail' }));
    await waitFor(() => expect(second).toHaveFocus());
    expect(screen.queryByRole('complementary', { name: 'Detail úkolu' })).not.toBeInTheDocument();
    expect(router.state.location.pathname).toBe(path);
  });
});

describe('N17: opened from the command palette', () => {
  it('focuses the requested section without adding anything', async () => {
    const { router, fetch } = openProject(path);
    await screen.findByRole('treeitem', { name: 'První úkol' });
    await act(() =>
      router.navigate(path, { state: { reveal: { sectionId: SECTION, add: false } } }),
    );
    const heading = screen.getByRole('heading', { name: 'Koupelna', level: 2 });
    await waitFor(() => expect(heading).toHaveFocus());
    expect(router.state.location.state).toBeNull();
    expect(useViewStore.getState().adding).toBeNull();
    expect(fetch.mock.calls.filter(([, options]) => options?.method !== 'GET')).toEqual([]);
  });

  it('opens the new task field in the requested section', async () => {
    const { router } = openProject(path);
    await screen.findByRole('treeitem', { name: 'První úkol' });
    await act(() =>
      router.navigate(path, { state: { reveal: { sectionId: SECTION, add: true } } }),
    );
    const input = await screen.findByRole('textbox', {
      name: 'Název nového úkolu v oddílu Koupelna',
    });
    await waitFor(() => expect(input).toHaveFocus());
  });

  it('says so when the section is gone instead of doing nothing', async () => {
    const { router } = openProject(path);
    await screen.findByRole('treeitem', { name: 'První úkol' });
    await act(() =>
      router.navigate(path, { state: { reveal: { sectionId: 'zmizel', add: true } } }),
    );
    await waitFor(() =>
      expect(useUndoStore.getState().toast?.message).toBe('Tento oddíl už v projektu není.'),
    );
    expect(useViewStore.getState().adding).toBeNull();
  });
});

describe('SectionCard', () => {
  it('nests a quick-add draft under the last visible sibling and keeps the editor open', async () => {
    const user = userEvent.setup();
    const { fetch } = openProject();
    await user.click(await screen.findByRole('button', { name: 'Přidat úkol' }));
    const input = screen.getByRole('textbox', { name: 'Název nového úkolu v oddílu Koupelna' });
    await user.type(input, 'Připravit podklad');
    await user.tab();
    expect(input).toHaveFocus();
    expect(input).toHaveAttribute('placeholder', 'Pod-úkol v: Druhý úkol');
    await user.keyboard('{Enter}');

    const added = await screen.findByRole('treeitem', { name: 'Připravit podklad' });
    expect(added).toHaveAttribute('aria-level', '2');
    await waitFor(() =>
      expect(fetch).toHaveBeenCalledWith(
        '/api/tasks',
        expect.objectContaining({
          method: 'POST',
          body: expect.stringContaining(`"parentId":"${SECOND}"`),
        }),
      ),
    );
    expect(input).toHaveFocus();
    expect(input).toHaveValue('');
  });
});

describe('TaskDetail', () => {
  it('rejects a blank title and commits the corrected title on Enter', async () => {
    const user = userEvent.setup();
    const { fetch } = openProject(`${path}/u/${FIRST}`);
    const input = await screen.findByRole('textbox', { name: 'Název úkolu' });
    await user.clear(input);
    await user.keyboard('{Enter}');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(fetch).not.toHaveBeenCalledWith(`/api/tasks/${FIRST}`, expect.anything());

    await user.type(input, '  Nový název  {Enter}');
    await waitFor(() =>
      expect(fetch).toHaveBeenCalledWith(
        `/api/tasks/${FIRST}`,
        expect.objectContaining({
          method: 'PATCH',
          body: JSON.stringify({ title: 'Nový název' }),
        }),
      ),
    );
    expect(await screen.findByRole('treeitem', { name: 'Nový název' })).toBeVisible();
    await waitFor(() => expect(input).toHaveValue('Nový název'));
    expect(input).not.toHaveAttribute('aria-invalid');
  });

  it('opens a task from an archived section as read-only', async () => {
    const data = projectResponse();
    Object.assign(data.sections[0], { archivedAt: now });
    openProject(`${path}/u/${FIRST}`, data);
    const input = await screen.findByRole('textbox', { name: 'Název úkolu' });
    expect(input).toHaveValue('První úkol');
    expect(input).toHaveAttribute('readonly');
    const detail = within(screen.getByRole('complementary', { name: 'Detail úkolu' }));
    expect(detail.getByRole('textbox', { name: 'Poznámka' })).toHaveAttribute('readonly');
    expect(detail.queryByRole('button', { name: 'Smazat' })).not.toBeInTheDocument();
  });
});
