import { onlineManager } from '@tanstack/react-query';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderRoutes } from '../../test/renderRoutes.jsx';
import { useShortcutSettings } from '../shortcuts/settings.js';
import { useUndoStore } from '../undo/store.js';
import { ProjectPage } from './ProjectPage.jsx';
import { useViewStore } from './viewStore.js';

/** N25 úprava názvu v řádku, N26 zkratky priority a termínu, N29 duplikace z menu řádku. */
const PROJECT = crypto.randomUUID();
const SECTION = crypto.randomUUID();
const FIRST = crypto.randomUUID();
const SECOND = crypto.randomUUID();
const CHILD = crypto.randomUUID();
const now = '2026-12-01T10:00:00.000Z';
const path = `/p/${PROJECT}`;
const dateFields = { createdAt: now, updatedAt: now };
const task = (_id, rank, title, extra = {}) => ({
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
  ...extra,
});
const projectResponse = ({ status = 'active' } = {}) => ({
  project: { _id: PROJECT, name: 'Byt', rank: 'a0', status, rev: 1, ...dateFields },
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
  tasks: [
    task(FIRST, 'a0', 'První úkol'),
    task(CHILD, 'a0', 'Pod-úkol', { parentId: FIRST, done: true, doneAt: now }),
    task(SECOND, 'a1', 'Druhý úkol'),
  ],
});

/** Odeslané příkazy (kromě načtení projektu) jako `[metoda, url, tělo]`. */
const sent = (fetch) =>
  fetch.mock.calls
    .filter(([, options]) => options?.method && options.method !== 'GET')
    .map(([url, options]) => [options.method, url, JSON.parse(options.body ?? 'null')]);

function openProject(data = projectResponse()) {
  const fetch = vi.fn(async (url, options) => {
    if (url === `/api/projects/${PROJECT}`) return Response.json(data);
    if (options?.method === 'PATCH' || options?.method === 'POST') {
      return Response.json({ opId: crypto.randomUUID(), rev: {}, changes: {} });
    }
    throw new Error(`Unexpected request: ${options?.method} ${url}`);
  });
  vi.stubGlobal('fetch', fetch);
  const router = renderRoutes(
    [{ path: '/p/:projectId', element: <ProjectPage />, children: [{ path: 'u/:taskId' }] }],
    path,
  );
  return { router, fetch };
}

async function focusRow(name) {
  const row = await screen.findByRole('treeitem', { name });
  act(() => row.focus());
  return row;
}

beforeEach(() => {
  useViewStore.setState({
    expanded: new Set(),
    doneOpen: new Set(),
    adding: null,
    addingSection: false,
    lastSectionId: null,
    renaming: null,
  });
  useUndoStore.setState({ toast: null, lastOpId: null });
  useShortcutSettings.setState({ singleKeys: true });
  onlineManager.setOnline(true);
});
afterEach(() => {
  onlineManager.setOnline(true);
  vi.unstubAllGlobals();
});

describe('N25: rename in the row', () => {
  it('F2 edits the title, Enter saves it trimmed and the focus returns to the row', async () => {
    const user = userEvent.setup();
    const { fetch } = openProject();
    await focusRow('Druhý úkol');
    await user.keyboard('{F2}');
    const input = screen.getByRole('textbox', { name: 'Přejmenovat úkol Druhý úkol' });
    expect(input).toHaveFocus();
    expect(input).toHaveValue('Druhý úkol');
    await user.clear(input);
    await user.type(input, '  Objednat obklad  {Enter}');

    const row = await screen.findByRole('treeitem', { name: 'Objednat obklad' });
    await waitFor(() => expect(row).toHaveFocus());
    expect(screen.queryByRole('textbox', { name: /Přejmenovat úkol/ })).toBeNull();
    await waitFor(() =>
      expect(sent(fetch)).toEqual([
        ['PATCH', `/api/tasks/${SECOND}`, { title: 'Objednat obklad' }],
      ]),
    );
  });

  it('Esc cancels, an empty or unchanged title is not saved', async () => {
    const user = userEvent.setup();
    const { fetch } = openProject();
    const row = await focusRow(/^První úkol/);
    await user.keyboard('{F2}');
    await user.type(screen.getByRole('textbox', { name: /Přejmenovat úkol/ }), ' navíc{Escape}');
    await waitFor(() => expect(row).toHaveFocus());

    await user.keyboard('{F2}');
    await user.clear(screen.getByRole('textbox', { name: /Přejmenovat úkol/ }));
    await user.keyboard('{Enter}');
    await waitFor(() => expect(row).toHaveFocus());

    await user.keyboard('{F2}{Enter}');
    await waitFor(() => expect(row).toHaveFocus());
    expect(screen.getByRole('treeitem', { name: /^První úkol/ })).toBe(row);
    expect(sent(fetch)).toEqual([]);
  });

  it('works offline: the new title shows at once and is sent after reconnecting', async () => {
    const user = userEvent.setup();
    const { fetch } = openProject();
    await focusRow(/^První úkol/);
    act(() => onlineManager.setOnline(false));
    await user.keyboard('{F2}');
    const input = screen.getByRole('textbox', { name: /Přejmenovat úkol/ });
    await user.clear(input);
    await user.type(input, 'Bez sítě{Enter}');

    expect(await screen.findByRole('treeitem', { name: /^Bez sítě/ })).toBeVisible();
    expect(sent(fetch)).toEqual([]);
    act(() => onlineManager.setOnline(true));
    await waitFor(() =>
      expect(sent(fetch)).toEqual([['PATCH', `/api/tasks/${FIRST}`, { title: 'Bez sítě' }]]),
    );
  });

  it('the row menu offers rename too', async () => {
    const user = userEvent.setup();
    openProject();
    const row = await screen.findByRole('treeitem', { name: 'Druhý úkol' });
    await user.click(within(row).getByRole('button', { name: 'Další akce' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Přejmenovat' }));
    await waitFor(() => expect(useViewStore.getState().renaming).toBe(SECOND));
    const input = await screen.findByRole('textbox', { name: 'Přejmenovat úkol Druhý úkol' });
    await waitFor(() => expect(input).toHaveFocus());
  });

  it('F2 does nothing in an archived project', async () => {
    const user = userEvent.setup();
    openProject(projectResponse({ status: 'archived' }));
    await focusRow(/^První úkol/);
    await user.keyboard('{F2}');
    expect(screen.queryByRole('textbox', { name: /Přejmenovat úkol/ })).toBeNull();
  });
});

describe('N26: priority and due date shortcuts', () => {
  it('1 / 2 / 3 / 0 send task.update with the priority of the focused row', async () => {
    const user = userEvent.setup();
    const { fetch } = openProject();
    await focusRow('Druhý úkol');
    await user.keyboard('1');
    await waitFor(() => expect(useUndoStore.getState().toast?.message).toBe('Priorita: Vysoká'));
    await user.keyboard('3');
    await user.keyboard('0');
    // Stejná priorita znovu nic neodešle.
    await user.keyboard('0');
    await waitFor(() =>
      expect(sent(fetch)).toEqual([
        ['PATCH', `/api/tasks/${SECOND}`, { priority: 'high' }],
        ['PATCH', `/api/tasks/${SECOND}`, { priority: 'low' }],
        ['PATCH', `/api/tasks/${SECOND}`, { priority: 'none' }],
      ]),
    );
  });

  it('D opens the quick due menu on the focused row', async () => {
    const user = userEvent.setup();
    const { fetch } = openProject();
    await focusRow(/^První úkol/);
    await user.keyboard('d');
    const menu = await screen.findByRole('menu', { name: 'Změnit termín: První úkol' });
    expect(within(menu).getByRole('menuitem', { name: 'Bez termínu' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    await user.click(within(menu).getByRole('menuitem', { name: 'Zítra' }));
    await waitFor(() => expect(sent(fetch)).toHaveLength(1));
    const [[method, url, body]] = sent(fetch);
    expect([method, url]).toEqual(['PATCH', `/api/tasks/${FIRST}`]);
    expect(body.due).toMatch(/^\d{4}-\d\d-\d\d$/);
  });

  it('respects the single-key switch (WCAG 2.1.4) and does nothing in the archive', async () => {
    const user = userEvent.setup();
    const { fetch } = openProject();
    await focusRow(/^První úkol/);
    act(() => useShortcutSettings.setState({ singleKeys: false }));
    await user.keyboard('1d');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(sent(fetch)).toEqual([]);
  });

  it('does nothing in an archived project', async () => {
    const user = userEvent.setup();
    const { fetch } = openProject(projectResponse({ status: 'archived' }));
    await focusRow(/^První úkol/);
    await user.keyboard('2d');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(sent(fetch)).toEqual([]);
  });
});

describe('N29: duplicate from the row menu', () => {
  it('copies the task with its subtasks right after it and sends new ids for the subtree', async () => {
    const user = userEvent.setup();
    const { fetch } = openProject();
    const row = await screen.findByRole('treeitem', { name: /^První úkol/ });
    await user.click(within(row).getByRole('button', { name: 'Další akce' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Duplikovat' }));

    await waitFor(() => expect(useUndoStore.getState().toast?.message).toBe('Úkol zduplikován'));
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    const titles = screen.getAllByRole('treeitem').map((item) => item.textContent);
    expect(titles.filter((text) => text.startsWith('První úkol'))).toHaveLength(2);
    expect(titles.at(-1)).toMatch(/^Druhý úkol/);

    const [[method, url, body]] = sent(fetch);
    expect([method, url]).toEqual(['POST', `/api/tasks/${FIRST}/duplicate`]);
    expect(Object.keys(body.ids).sort()).toEqual([FIRST, CHILD].sort());
    expect(new Set(Object.values(body.ids)).size).toBe(2);
    expect(Object.values(body.ids)).not.toContain(FIRST);
  });
});
