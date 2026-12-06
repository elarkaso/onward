import { createState } from '@onward/domain';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { keys } from '../../api/keys.js';
import { registerCommandDefaults } from '../../api/useCommand.js';
import { useLocaleStore } from '../../i18n/index.js';
import { ViewOptionsMenu } from './ViewOptionsMenu.jsx';
import { sectionRows } from './model.js';
import { useViewPrefsStore } from './viewPrefs.js';

const task = (id, rank, fields = {}) => ({
  _id: id,
  title: id,
  sectionId: 's',
  parentId: null,
  rank,
  done: false,
  doneAt: null,
  priority: 'none',
  due: null,
  note: '',
  ...fields,
});

// Zkrácené fixtury (bez časových značek): přetypování přes `unknown`.
const state = createState(
  /** @type {Parameters<typeof createState>[0]} */ (
    /** @type {unknown} */ ({
      sections: [{ _id: 's', projectId: 'p', name: 'Backlog', rank: 'a0' }],
      tasks: [
        task('Bez termínu', 'a0', { priority: 'high' }),
        task('Pozdě', 'a1', { due: '2026-12-20' }),
        task('Brzy', 'a2', { due: '2026-12-05', priority: 'low' }),
        task('Hotový', 'a3', { done: true, doneAt: '2026-12-01T10:00:00.000Z' }),
        task('Dítě hotové', 'a0', {
          parentId: 'Pozdě',
          done: true,
          doneAt: '2026-12-01T10:00:00.000Z',
        }),
        task('Dítě otevřené', 'a1', { parentId: 'Pozdě' }),
      ],
    })
  ),
);

const view = (options) =>
  sectionRows(state, 's', {
    expanded: new Set(['Pozdě']),
    lingering: new Set(),
    ...options,
  });
const titles = (rows) => rows.map((row) => row.task.title);

describe('sectionRows: řazení a skrytí dokončených (N9)', () => {
  it('ručně = pořadí podle rank, dokončené ve vlastní skupině', () => {
    const rows = view();
    expect(titles(rows.open)).toEqual([
      'Bez termínu',
      'Pozdě',
      'Dítě hotové',
      'Dítě otevřené',
      'Brzy',
    ]);
    expect(titles(rows.done)).toEqual(['Hotový']);
  });

  it('podle termínu a podle priority řadí sourozence na každé úrovni', () => {
    expect(titles(view({ sort: 'due' }).open)).toEqual([
      'Brzy',
      'Pozdě',
      'Dítě hotové',
      'Dítě otevřené',
      'Bez termínu',
    ]);
    expect(titles(view({ sort: 'priority' }).open)).toEqual([
      'Bez termínu',
      'Brzy',
      'Pozdě',
      'Dítě hotové',
      'Dítě otevřené',
    ]);
  });

  it('skrytí dokončených schová skupinu i hotové pod-úkoly a spočítá je', () => {
    const rows = view({ hideDone: true });
    expect(titles(rows.open)).toEqual(['Bez termínu', 'Pozdě', 'Dítě otevřené', 'Brzy']);
    expect(rows.done).toEqual([]);
    expect(rows.hiddenDoneCount).toBe(2);
    // průběh rodiče dál počítá se všemi dětmi
    expect(rows.open[1].progress).toEqual({ done: 1, total: 2 });
  });

  it('právě dokončený („dohasínající“) úkol zůstane vidět', () => {
    const rows = view({ hideDone: true, lingering: new Set(['Hotový']) });
    expect(titles(rows.open)).toContain('Hotový');
    expect(rows.hiddenDoneCount).toBe(1);
  });
});

describe('sectionRows: nástěnka a oddíl pro dokončené (N14, N16)', () => {
  it('jen nejvyšší úroveň: řádky se nerozbalují, pod-úkoly zůstanou jako n/m', () => {
    const rows = view({ topLevelOnly: true });
    expect(titles(rows.open)).toEqual(['Bez termínu', 'Pozdě', 'Brzy']);
    expect(rows.open[1]).toMatchObject({ hasChildren: false, progress: { done: 1, total: 2 } });
  });

  it('v oddílu pro dokončené jsou hotové úkoly obsahem oddílu, bez skupiny „Dokončené“', () => {
    const rows = view({ topLevelOnly: true, doneSection: true });
    expect(titles(rows.open)).toEqual(['Bez termínu', 'Pozdě', 'Brzy', 'Hotový']);
    expect(rows).toMatchObject({ done: [], doneCount: 0 });
    const hidden = view({ topLevelOnly: true, doneSection: true, hideDone: true });
    expect(titles(hidden.open)).toEqual(['Bez termínu', 'Pozdě', 'Brzy']);
    expect(hidden.hiddenDoneCount).toBe(2);
  });
});

/** Menu nad QueryClientem, který zná projekt ze seznamu projektů (N14: rozvržení je příkaz). */
/**
 * @param {string} projectId
 * @param {'list' | 'board'} [view]
 */
function renderMenu(projectId, view = 'list') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  registerCommandDefaults(queryClient);
  queryClient.setQueryData(keys.projects('active'), [
    { _id: projectId, name: 'P', rank: 'a0', status: 'active', view, stats: {} },
  ]);
  render(
    <QueryClientProvider client={queryClient}>
      <ViewOptionsMenu projectId={projectId} view={view} />
    </QueryClientProvider>,
  );
  return queryClient;
}

describe('ViewOptionsMenu', () => {
  afterEach(() => {
    useViewPrefsStore.setState({ byProject: {} });
    useLocaleStore.setState({ preference: 'cs' });
  });

  it('volba řazení a skrytí se uloží pro projekt a tlačítko ukáže stav textem', async () => {
    renderMenu('p1');
    await userEvent.click(
      screen.getByRole('button', { name: 'Zobrazení projektu: Seznam, Ručně' }),
    );
    const menu = screen.getByRole('menu');
    expect(within(menu).getByRole('menuitemradio', { name: /Ručně/ })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await userEvent.click(within(menu).getByRole('menuitemradio', { name: /Podle termínu/ }));
    expect(useViewPrefsStore.getState().byProject.p1).toEqual({ sort: 'due' });

    await userEvent.click(screen.getByRole('button', { name: /Zobrazení projektu/ }));
    await userEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Skrýt dokončené' }));
    expect(useViewPrefsStore.getState().byProject.p1).toEqual({ sort: 'due', hideDone: true });
    // zaškrtávací položka menu nezavře (jde přepnout víc věcí), Esc ano
    await userEvent.keyboard('{Escape}');
    expect(
      screen.getByRole('button', {
        name: 'Zobrazení projektu: Seznam, Podle termínu, Skrýt dokončené',
      }),
    ).toHaveTextContent('Podle termínu · Skrýt dokončené');
    // jiný projekt má výchozí zobrazení
    renderMenu('p2');
    expect(
      screen.getByRole('button', { name: 'Zobrazení projektu: Seznam, Ručně' }),
    ).toBeInTheDocument();
  });

  it('anglicky', () => {
    useLocaleStore.setState({ preference: 'en' });
    renderMenu('p1');
    expect(screen.getByRole('button', { name: 'Project view: List, Manually' })).toHaveTextContent(
      'View',
    );
  });

  it('rozvržení Nástěnka je atribut projektu: pošle se na server a hned platí v cache (N14)', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ opId: null, rev: {}, changes: {} }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );
    const id = crypto.randomUUID();
    const queryClient = renderMenu(id);
    await userEvent.click(screen.getByRole('button', { name: /Zobrazení projektu/ }));
    await userEvent.click(screen.getByRole('menuitemradio', { name: /Nástěnka/ }));
    await waitFor(() =>
      expect(queryClient.getQueryData(keys.projects('active'))[0].view).toBe('board'),
    );
    await waitFor(() => expect(fetchSpy).toHaveBeenCalled());
    const [url, init] = fetchSpy.mock.calls[0];
    expect([url, init.method, JSON.parse(String(init.body))]).toEqual([
      `/api/projects/${id}`,
      'PATCH',
      { view: 'board' },
    ]);
  });
});
