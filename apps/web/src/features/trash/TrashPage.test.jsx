import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useLocaleStore } from '../../i18n/index.js';
import { useUndoStore } from '../undo/store.js';
import { TrashPage, deletedWhen, expiresIn } from './TrashPage.jsx';

const now = new Date(2026, 11, 4, 12, 0);
const items = [
  {
    opId: 'op-task',
    kind: 'task',
    title: 'Dlažba',
    counts: { sections: 0, tasks: 1, subtasks: 2 },
    deletedAt: new Date(2026, 11, 4, 10, 14).toISOString(),
    expiresAt: new Date(2027, 0, 3, 10, 14).toISOString(),
    projectName: 'Byt',
    sectionName: 'Backlog',
  },
  {
    opId: 'op-section',
    kind: 'section',
    title: 'Později',
    counts: { sections: 1, tasks: 2, subtasks: 4 },
    deletedAt: new Date(2026, 11, 1, 9, 0).toISOString(),
    expiresAt: new Date(2026, 11, 31, 9, 0).toISOString(),
    projectName: null,
    sectionName: null,
  },
];

const json = (body, status = 200) =>
  new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <TrashPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => useUndoStore.setState({ toast: null, lastOpId: null }));
afterEach(() => {
  vi.restoreAllMocks();
  useLocaleStore.setState({ preference: 'cs' });
});

describe('time texts', () => {
  it('deletedWhen: dnes / včera / date', () => {
    expect(deletedWhen(new Date(2026, 11, 4, 10, 14).toISOString(), now)).toBe('dnes 10:14');
    expect(deletedWhen(new Date(2026, 11, 3, 8, 5).toISOString(), now)).toBe('včera 8:05');
    expect(deletedWhen(new Date(2026, 10, 20, 8, 5).toISOString(), now)).toBe('20. 11. 2026');
  });

  it('expiresIn counts down days with Czech plurals', () => {
    expect(expiresIn(new Date(2026, 11, 7, 12).toISOString(), now)).toBe(
      'trvale se smaže za 3 dny',
    );
    expect(expiresIn(new Date(2027, 0, 3, 12).toISOString(), now)).toBe(
      'trvale se smaže za 30 dní',
    );
    expect(expiresIn(new Date(2026, 11, 4, 20).toISOString(), now)).toBe(
      'trvale se smaže do zítřka',
    );
  });
});

describe('TrashPage', () => {
  it('lists what was deleted and where it belonged', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(json({ items }));
    renderPage();
    const rows = await screen.findAllByRole('listitem');
    expect(rows[0]).toHaveTextContent('Úkol · Byt › Backlog · 2 pod-úkoly');
    expect(rows[1]).toHaveTextContent('Oddíl · projekt je smazaný · 2 úkoly a 4 pod-úkoly');
  });

  it('F4: hromadné smazání je jedna položka s počtem úkolů', async () => {
    const many = {
      ...items[0],
      opId: 'op-many',
      kind: 'tasks',
      title: 'Dlažba',
      counts: { sections: 0, tasks: 3, subtasks: 1 },
      sectionName: null,
    };
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(json({ items: [many] }));
    renderPage();
    const [row] = await screen.findAllByRole('listitem');
    expect(row).toHaveTextContent('Dlažba a 2 další úkoly');
    expect(row).toHaveTextContent('Úkoly · Byt · 3 úkoly a 1 pod-úkol');
    expect(
      within(row).getByRole('button', { name: 'Obnovit: Dlažba a 2 další úkoly' }),
    ).toBeInTheDocument();
  });

  it('restores an item and offers undo of the restore', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (url) =>
        url === '/api/trash/op-task/restore'
          ? json({ opId: 'op-restore', projectIds: ['p1'], changes: {}, rev: {} })
          : json({ items }),
      );
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Obnovit: Dlažba' }));
    await waitFor(() =>
      expect(useUndoStore.getState().toast).toMatchObject({
        message: 'Obnoveno: Dlažba',
        opId: 'op-restore',
      }),
    );
    expect(useUndoStore.getState().lastOpId).toBe('op-restore');
    expect(
      fetchSpy.mock.calls.some(
        ([url, init]) => String(url).endsWith('/restore') && init.method === 'POST',
      ),
    ).toBe(true);
  });

  it('permanent delete asks first (focus on Zrušit) and only then calls the API', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (url, init) =>
        init?.method === 'DELETE' ? json(null, 204) : json({ items }),
      );
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Smazat trvale: Dlažba' }));
    const dialog = screen.getByRole('alertdialog');
    expect(within(dialog).getByRole('button', { name: 'Zrušit' })).toHaveFocus();
    expect(fetchSpy.mock.calls.some(([, init]) => init?.method === 'DELETE')).toBe(false);

    await userEvent.click(within(dialog).getByRole('button', { name: 'Smazat trvale' }));
    await waitFor(() =>
      expect(
        fetchSpy.mock.calls.some(
          ([url, init]) => url === '/api/trash/op-task' && init.method === 'DELETE',
        ),
      ).toBe(true),
    );
  });

  it('explains why a section cannot be restored while its project is deleted', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) =>
      String(url).endsWith('/restore')
        ? json({ status: 409, code: 'TRASH_TARGET_MISSING' }, 409)
        : json({ items }),
    );
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Obnovit: Později' }));
    await waitFor(() =>
      expect(useUndoStore.getState().toast?.message).toMatch(/Obnovte z koše nejdřív projekt/),
    );
  });
});

describe('TrashPage in English', () => {
  beforeEach(() => useLocaleStore.setState({ preference: 'en' }));

  it('describes items and deletion times in English', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(json({ items }));
    renderPage();
    const rows = await screen.findAllByRole('listitem');
    expect(rows[0]).toHaveTextContent('Task · Byt › Backlog · 2 subtasks');
    expect(rows[1]).toHaveTextContent('Section · project is deleted · 2 tasks and 4 subtasks');
    expect(screen.getByRole('heading', { name: 'Trash' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Restore: Dlažba' })).toBeVisible();
  });

  it('time texts use English words and plurals', () => {
    expect(deletedWhen(new Date(2026, 11, 3, 8, 5).toISOString(), now, 'en')).toMatch(
      /^yesterday 8:05/,
    );
    expect(expiresIn(new Date(2026, 11, 7, 12).toISOString(), now)).toBe('gone for good in 3 days');
    expect(expiresIn(new Date(2026, 11, 4, 20).toISOString(), now)).toBe(
      'gone for good by tomorrow',
    );
  });

  it('shows the English empty state', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(json({ items: [] }));
    renderPage();
    expect(await screen.findByText('The trash is empty')).toBeVisible();
  });
});
