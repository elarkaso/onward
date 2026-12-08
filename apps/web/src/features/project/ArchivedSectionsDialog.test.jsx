import { createState } from '@onward/domain';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { keys } from '../../api/keys.js';
import { useProject } from '../../api/queries.js';
import { registerCommandDefaults } from '../../api/useCommand.js';
import { useUndoStore } from '../undo/store.js';
import { ArchivedSectionsDialog } from './ArchivedSectionsDialog.jsx';

const PROJECT = crypto.randomUUID();
const ARCHIVED = crypto.randomUUID();
const OTHER = crypto.randomUUID();
const PARENT = crypto.randomUUID();
const CHILD = crypto.randomUUID();
const SECOND = crypto.randomUUID();
const now = '2026-12-01T10:00:00.000Z';
const dates = { createdAt: now, updatedAt: now };

const task = (_id, rank, title, fields = {}) => ({
  _id,
  title,
  rank,
  projectId: PROJECT,
  sectionId: ARCHIVED,
  parentId: null,
  priority: 'none',
  done: false,
  doneAt: null,
  due: null,
  note: '',
  ...dates,
  ...fields,
});

// Zkrácené fixtury (bez nepodstatných polí): přetypování přes `unknown`.
const state = () =>
  createState(
    /** @type {Parameters<typeof createState>[0]} */ (
      /** @type {unknown} */ ({
        projects: [{ _id: PROJECT, name: 'Byt', rank: 'a0', status: 'active', rev: 1, ...dates }],
        sections: [
          {
            _id: ARCHIVED,
            projectId: PROJECT,
            name: 'Starý plán',
            rank: 'a0',
            collapsed: false,
            archivedAt: now,
            ...dates,
          },
          {
            _id: OTHER,
            projectId: PROJECT,
            name: 'Aktivní',
            rank: 'a1',
            collapsed: false,
            ...dates,
          },
        ],
        tasks: [
          task(PARENT, 'a0', 'Vymalovat'),
          task(CHILD, 'a0', 'Zakrýt podlahu', { parentId: PARENT }),
          task(SECOND, 'a1', 'Vyměnit okna', { done: true, doneAt: now }),
        ],
      })
    ),
  );

/** Dialog nad stavem z cache, aby smazání oddílu (optimistická změna cache) bylo vidět. */
function Harness({ readOnly }) {
  const { data } = useProject(PROJECT);
  const [open, setOpen] = useState(true);
  return data ? (
    <ArchivedSectionsDialog
      isOpen={open}
      onClose={() => setOpen(false)}
      state={data}
      projectId={PROJECT}
      readOnly={readOnly}
    />
  ) : null;
}

function renderDialog({ readOnly = false } = {}) {
  const fetch = vi.fn(async (url, options) => {
    if (url === `/api/sections/${ARCHIVED}` && options?.method === 'DELETE') {
      return Response.json({ opId: 'op-1' });
    }
    throw new Error(`Unexpected request: ${options?.method} ${url}`);
  });
  vi.stubGlobal('fetch', fetch);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  registerCommandDefaults(queryClient);
  queryClient.setQueryData(keys.project(PROJECT), state());
  const router = createMemoryRouter(
    [{ path: '/p/:projectId/*', element: <Harness readOnly={readOnly} /> }],
    { initialEntries: [`/p/${PROJECT}`] },
  );
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { fetch, router, queryClient };
}

/** Rozbalí úkoly archivovaného oddílu a vrátí strom. */
async function showTree(user) {
  await user.click(await screen.findByRole('button', { name: 'Zobrazit úkoly oddílu Starý plán' }));
  return screen.findByRole('tree', { name: 'Starý plán' });
}

beforeEach(() => useUndoStore.setState({ toast: null, lastOpId: null }));
afterEach(() => vi.unstubAllGlobals());

describe('ArchivedSectionsDialog (N30)', () => {
  it('shows the tasks as a read-only tree named by the section, with levels and one tab stop', async () => {
    const user = userEvent.setup();
    renderDialog();
    const toggle = await screen.findByRole('button', { name: 'Zobrazit úkoly oddílu Starý plán' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');

    const tree = await showTree(user);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(toggle).toHaveAttribute('aria-controls', tree.parentElement.parentElement.id);

    const items = within(tree).getAllByRole('treeitem');
    expect(items.map((item) => item.getAttribute('aria-level'))).toEqual(['1', '1']);
    expect(items[0]).toHaveAttribute('aria-expanded', 'false');
    expect(items[1]).not.toHaveAttribute('aria-expanded');
    expect(items.map((item) => item.tabIndex)).toEqual([0, -1]);

    await user.click(within(items[0]).getByRole('presentation'));
    const expanded = within(tree).getAllByRole('treeitem');
    expect(expanded).toHaveLength(3);
    expect(expanded[1]).toHaveAttribute('aria-level', '2');
    expect(expanded[1]).toHaveAccessibleName(/Zakrýt podlahu/);
    expect(
      within(tree)
        .getAllByRole('checkbox')
        .every((box) => /** @type {HTMLInputElement} */ (box).disabled),
    ).toBe(true);
    // žádná tlačítka pro úpravy v řádcích
    expect(within(tree).queryByRole('button')).toBeNull();
  });

  it('never sends a command from the tree: Space and checkbox clicks do nothing', async () => {
    const user = userEvent.setup();
    const { fetch } = renderDialog();
    const tree = await showTree(user);
    const [first] = within(tree).getAllByRole('treeitem');
    first.focus();
    await user.keyboard(' ');
    await user.click(within(first).getByRole('checkbox'));
    expect(within(first).getByRole('checkbox')).not.toBeChecked();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('moves focus with the arrows, expands and collapses, and opens the detail with Enter', async () => {
    const user = userEvent.setup();
    const { router } = renderDialog();
    const tree = await showTree(user);
    const [first, second] = within(tree).getAllByRole('treeitem');

    first.focus();
    await user.keyboard('{ArrowDown}');
    expect(second).toHaveFocus();
    expect(second.tabIndex).toBe(0);
    await user.keyboard('{ArrowUp}');
    expect(first).toHaveFocus();

    await user.keyboard('{ArrowRight}');
    expect(first).toHaveAttribute('aria-expanded', 'true');
    await user.keyboard('{ArrowRight}');
    const child = within(tree).getByRole('treeitem', { name: /Zakrýt podlahu/ });
    expect(child).toHaveFocus();
    await user.keyboard('{ArrowLeft}');
    expect(first).toHaveFocus();
    await user.keyboard('{ArrowLeft}');
    expect(first).toHaveAttribute('aria-expanded', 'false');
    await user.keyboard('{End}');
    expect(second).toHaveFocus();
    await user.keyboard('{Home}');
    expect(first).toHaveFocus();

    await user.keyboard('{Enter}');
    await waitFor(() => expect(router.state.location.pathname).toBe(`/p/${PROJECT}/u/${PARENT}`));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('opens the detail by clicking a row', async () => {
    const user = userEvent.setup();
    const { router } = renderDialog();
    const tree = await showTree(user);
    await user.click(within(tree).getByText('Vyměnit okna'));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/p/${PROJECT}/u/${SECOND}`));
  });

  it('deletes a section only after confirmation and drops it from the dialog', async () => {
    const user = userEvent.setup();
    const { fetch } = renderDialog();
    await user.click(await screen.findByRole('button', { name: 'Smazat oddíl Starý plán' }));

    const confirm = await screen.findByRole('alertdialog');
    expect(fetch).not.toHaveBeenCalled();
    expect(within(confirm).getByText(/Starý plán/)).toBeInTheDocument();

    await user.click(within(confirm).getByRole('button', { name: 'Zrušit' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(fetch).not.toHaveBeenCalled();
    expect(screen.getByText('Starý plán')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Smazat oddíl Starý plán' }));
    const again = await screen.findByRole('alertdialog');
    await user.click(within(again).getByRole('button', { name: /Smazat oddíl/ }));

    await waitFor(() =>
      expect(fetch).toHaveBeenCalledWith(
        `/api/sections/${ARCHIVED}`,
        expect.objectContaining({ method: 'DELETE' }),
      ),
    );
    await waitFor(() => expect(screen.queryByText('Starý plán')).toBeNull());
    expect(screen.getByText('Žádný oddíl není archivovaný.')).toBeInTheDocument();
    // fokus zůstane v dialogu archivovaných oddílů
    await waitFor(() =>
      expect(screen.getByRole('dialog')).toContainElement(
        /** @type {HTMLElement} */ (document.activeElement),
      ),
    );
  });

  it('offers neither restore nor delete in an archived project, but still lets you browse', async () => {
    const user = userEvent.setup();
    renderDialog({ readOnly: true });
    await showTree(user);
    expect(screen.queryByRole('button', { name: /Obnovit/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Smazat/ })).toBeNull();
  });
});
