import { createState } from '@onward/domain';
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { keys } from '../../api/keys.js';
import { registerCommandDefaults } from '../../api/useCommand.js';
import { useLocaleStore } from '../../i18n/index.js';
import { ToastHost } from '../undo/ToastHost.jsx';
import { useUndoStore } from '../undo/store.js';
import { LabelPage } from '../views/ViewPages.jsx';
import { LabelsPage } from './LabelsPage.jsx';

const PROJECT = crypto.randomUUID();
const OTHER = crypto.randomUUID();
const now = '2026-12-01T10:00:00.000Z';

const row = (title, projectId, projectName, extra = {}) => ({
  _id: crypto.randomUUID(),
  projectId,
  sectionId: crypto.randomUUID(),
  parentId: null,
  rank: 'a0',
  title,
  done: false,
  doneAt: null,
  priority: 'none',
  due: null,
  labels: ['nákup'],
  createdAt: now,
  updatedAt: now,
  hasNote: false,
  progress: null,
  context: {
    projectName,
    projectStatus: 'active',
    sectionName: 'Backlog',
    parents: [],
  },
  ...extra,
});

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

/** @param {import('react').ReactNode} element @param {string} path @param {string} route */
function renderWith(element, path, route) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  registerCommandDefaults(queryClient);
  const router = createMemoryRouter(
    [
      {
        path: route,
        element: (
          <>
            {element}
            <ToastHost />
          </>
        ),
      },
      { path: '/p/:id/u/:taskId', element: <p>Detail otevřen</p> },
    ],
    { initialEntries: [path] },
  );
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { router, queryClient };
}

beforeEach(() => {
  useUndoStore.setState({ toast: null, lastOpId: null });
});
afterEach(() => {
  vi.restoreAllMocks();
  onlineManager.setOnline(true);
  useLocaleStore.setState({ preference: 'cs' });
});

describe('LabelPage (F3)', () => {
  const open = (name = 'nákup') =>
    renderWith(<LabelPage />, `/stitky/${encodeURIComponent(name)}`, '/stitky/:name');

  it('lists the open tasks with the label grouped by project and asks the server for that label', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      json({
        label: 'nákup',
        tasks: [
          row('Koupit mléko', PROJECT, 'Byt', { labels: ['doma', 'nákup'] }),
          row('Koupit hřebíky', OTHER, 'Chata'),
        ],
        truncated: false,
      }),
    );
    open();
    expect(await screen.findByRole('heading', { name: 'Štítek: nákup', level: 1 })).toBeVisible();
    expect(await screen.findByText('2 otevřené úkoly napříč projekty')).toBeVisible();
    expect(fetchSpy.mock.calls[0][0]).toBe(`/api/views/label?name=${encodeURIComponent('nákup')}`);
    const byt = screen.getByRole('region', { name: /^Byt/ });
    expect(within(byt).getByRole('link', { name: 'Koupit mléko' })).toBeVisible();
    // Řádek ukazuje všechny štítky úkolu.
    expect(within(byt).getByRole('link', { name: /doma/ })).toHaveAttribute('href', '/stitky/doma');
    expect(screen.getByRole('region', { name: /^Chata/ })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Štítky' })).toHaveAttribute('href', '/stitky');
  });

  it('opens a task from the view', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      json({ label: 'nákup', tasks: [row('Koupit mléko', PROJECT, 'Byt')], truncated: false }),
    );
    const { router } = open();
    await userEvent.click(await screen.findByRole('link', { name: 'Koupit mléko' }));
    expect(router.state.location.pathname).toMatch(/^\/p\/.+\/u\/.+/);
  });

  it('says when no open task has the label', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      json({ label: 'nákup', tasks: [], truncated: false }),
    );
    open();
    expect(await screen.findByText('Žádný otevřený úkol')).toBeVisible();
    expect(screen.getByText(/Štítek „nákup“ nemá žádný otevřený úkol/)).toBeVisible();
  });

  it('notes a truncated list', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      json({ label: 'nákup', tasks: [row('Koupit mléko', PROJECT, 'Byt')], truncated: true }),
    );
    open();
    expect(await screen.findByText(/Zobrazeno prvních 500 úkolů/)).toBeVisible();
  });

  it('English heading and empty text', async () => {
    useLocaleStore.setState({ preference: 'en' });
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      json({ label: 'shop', tasks: [], truncated: false }),
    );
    open('shop');
    expect(await screen.findByRole('heading', { name: 'Label: shop', level: 1 })).toBeVisible();
    expect(await screen.findByText('No open tasks')).toBeVisible();
  });
});

describe('LabelsPage (F3)', () => {
  const NAMES = [
    { name: 'doma', open: 1, total: 1 },
    { name: 'nákup', open: 2, total: 3 },
  ];

  /**
   * Server: seznam štítků a přejmenování / mazání; zaznamenává požadavky.
   * @param {{ failWith?: { status: number, body: any } }} [options]
   */
  function setup({ failWith } = {}) {
    let labels = NAMES;
    /** @type {{ method: string, url: string, body: any }[]} */
    const writes = [];
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, options = {}) => {
      const method = options.method ?? 'GET';
      if (method === 'GET' && url === '/api/labels') return json({ labels });
      const body = options.body ? JSON.parse(String(options.body)) : undefined;
      writes.push({ method, url: String(url), body });
      if (failWith && url !== '/api/ops/op-9/undo') return json(failWith.body, failWith.status);
      const changes = { tasks: { upsert: [{ _id: 't1' }, { _id: 't2' }], remove: [] } };
      if (method === 'PATCH') {
        const merged = labels.filter((label) => label.name !== 'nákup');
        labels = labels.some((label) => label.name === body.newName)
          ? merged
          : [...merged, { name: body.newName, open: 2, total: 3 }];
        return json({ opId: 'op-9', rev: {}, changes });
      }
      if (method === 'DELETE') {
        labels = labels.filter((label) => label.name !== 'nákup');
        return json({ opId: 'op-9', rev: {}, changes });
      }
      if (url === '/api/ops/op-9/undo') {
        labels = NAMES;
        return json({ changes, projectIds: [] });
      }
      throw new Error(`Unexpected request: ${method} ${url}`);
    });
    const page = renderWith(<LabelsPage />, '/stitky', '/stitky');
    // Načtený projekt v cache: po změně štítku musí být označený jako zastaralý.
    page.queryClient.setQueryData(keys.project(PROJECT), createState());
    page.queryClient.setQueryData(keys.projects('active'), []);
    return { ...page, writes, fetchSpy };
  }

  const labelGets = (fetchSpy) => fetchSpy.mock.calls.filter(([url]) => url === '/api/labels');

  it('lists the labels with their counts and links to the label view', async () => {
    setup();
    const nakup = (await screen.findByRole('link', { name: 'nákup' })).closest('li');
    expect(nakup).toHaveTextContent('2 otevřené úkoly · celkem 3 úkoly');
    expect(within(nakup).getByRole('link', { name: 'nákup' })).toHaveAttribute(
      'href',
      `/stitky/${encodeURIComponent('nákup')}`,
    );
    expect(await screen.findByText('2 štítky na úkolech')).toBeVisible();
  });

  it('shows an empty state without labels', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(json({ labels: [] }));
    renderWith(<LabelsPage />, '/stitky', '/stitky');
    expect(await screen.findByText('Zatím žádné štítky')).toBeVisible();
  });

  it('renames a label: PATCH with the new name, refreshed lists, Undo toast', async () => {
    const user = userEvent.setup();
    const { writes, queryClient, fetchSpy } = setup();
    await user.click(await screen.findByRole('button', { name: 'Přejmenovat štítek nákup' }));
    const dialog = await screen.findByRole('dialog', { name: 'Přejmenovat štítek „nákup“' });
    const field = within(dialog).getByRole('textbox', { name: 'Nový název štítku' });
    await user.clear(field);
    await user.type(field, '@Obchod');
    await user.click(within(dialog).getByRole('button', { name: 'Přejmenovat' }));

    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]).toEqual({
      method: 'PATCH',
      url: `/api/labels/${encodeURIComponent('nákup')}`,
      body: { newName: 'obchod' },
    });
    await waitFor(() =>
      expect(useUndoStore.getState().toast?.message).toBe(
        'Štítek „nákup“ přejmenován na „obchod“ (2 úkoly)',
      ),
    );
    expect(useUndoStore.getState().lastOpId).toBe('op-9');
    // Projekty a štítky se načtou znovu.
    expect(queryClient.getQueryState(keys.project(PROJECT))?.isInvalidated).toBe(true);
    expect(await screen.findByRole('link', { name: 'obchod' })).toBeVisible();
    expect(screen.queryByRole('link', { name: 'nákup' })).toBeNull();
    expect(labelGets(fetchSpy).length).toBeGreaterThan(1);

    // Zpět vrátí operaci a stránka ukáže původní štítek.
    await user.click(await screen.findByRole('button', { name: 'Zpět' }));
    await waitFor(() => expect(writes.at(-1)?.url).toBe('/api/ops/op-9/undo'));
    expect(await screen.findByRole('link', { name: 'nákup' })).toBeVisible();
  });

  it('renaming to an existing label is a merge and the dialog says so', async () => {
    const user = userEvent.setup();
    const { writes } = setup();
    await user.click(await screen.findByRole('button', { name: 'Přejmenovat štítek nákup' }));
    const dialog = await screen.findByRole('dialog');
    const field = within(dialog).getByRole('textbox', { name: 'Nový název štítku' });
    expect(within(dialog).getByRole('button', { name: 'Přejmenovat' })).toBeDisabled(); // beze změny
    await user.clear(field);
    await user.type(field, 'Doma');
    expect(within(dialog).getByRole('status')).toHaveTextContent(
      'Štítek „doma“ už existuje. Úkoly obou štítků se sloučí pod ním',
    );
    await user.click(within(dialog).getByRole('button', { name: 'Sloučit' }));

    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0].body).toEqual({ newName: 'doma' });
    await waitFor(() =>
      expect(useUndoStore.getState().toast?.message).toBe(
        'Štítek „nákup“ sloučen do „doma“ (2 úkoly)',
      ),
    );
  });

  it('does not send a name that is not a single word', async () => {
    const user = userEvent.setup();
    const { writes } = setup();
    await user.click(await screen.findByRole('button', { name: 'Přejmenovat štítek nákup' }));
    const dialog = await screen.findByRole('dialog');
    const field = within(dialog).getByRole('textbox', { name: 'Nový název štítku' });
    await user.clear(field);
    await user.type(field, 'dvě slova{Enter}');
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(/jedno slovo/);
    expect(writes).toHaveLength(0);
  });

  it('deletes a label only after confirmation', async () => {
    const user = userEvent.setup();
    const { writes, queryClient } = setup();
    await user.click(await screen.findByRole('button', { name: 'Smazat štítek nákup' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent('Štítek se odebere všem úkolům, které ho mají (3 úkoly)');
    await user.click(within(dialog).getByRole('button', { name: 'Zrušit' }));
    expect(writes).toHaveLength(0);

    await user.click(screen.getByRole('button', { name: 'Smazat štítek nákup' }));
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Smazat' }),
    );
    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]).toEqual({
      method: 'DELETE',
      url: `/api/labels/${encodeURIComponent('nákup')}`,
      body: undefined,
    });
    await waitFor(() =>
      expect(useUndoStore.getState().toast?.message).toBe('Štítek „nákup“ smazán (2 úkoly)'),
    );
    expect(useUndoStore.getState().toast?.opId).toBe('op-9');
    expect(queryClient.getQueryState(keys.project(PROJECT))?.isInvalidated).toBe(true);
    await waitFor(() => expect(screen.queryByRole('link', { name: 'nákup' })).toBeNull());
  });

  it('shows the server limit when a change would touch too many tasks', async () => {
    const user = userEvent.setup();
    const { writes } = setup({
      failWith: {
        status: 409,
        body: {
          code: 'QUOTA_EXCEEDED',
          title: 'Quota',
          issues: [{ quota: 'labelTasks', limit: 5000 }],
        },
      },
    });
    await user.click(await screen.findByRole('button', { name: 'Smazat štítek nákup' }));
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Smazat' }),
    );
    await waitFor(() => expect(writes).toHaveLength(1));
    await waitFor(() => expect(useUndoStore.getState().toast?.tone).toBe('error'));
    expect(useUndoStore.getState().toast?.message).toMatch(/víc než 5000 úkolů/);
    // Seznam zůstal: nic se nezměnilo.
    expect(screen.getByRole('link', { name: 'nákup' })).toBeVisible();
  });

  it('offline: the actions are disabled and the page explains why', async () => {
    setup();
    await screen.findByRole('link', { name: 'nákup' });
    onlineManager.setOnline(false);
    expect(await screen.findByText(/funguje jen online/)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Přejmenovat štítek nákup' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Smazat štítek nákup' })).toBeDisabled();
  });
});
