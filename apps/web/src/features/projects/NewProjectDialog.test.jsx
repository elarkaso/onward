import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerCommandDefaults } from '../../api/useCommand.js';
import { useUiStore } from '../../app/uiStore.js';
import { useLocaleStore } from '../../i18n/index.js';
import { NewProjectDialog } from './NewProjectDialog.jsx';

function renderDialog() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  registerCommandDefaults(queryClient);
  const router = createMemoryRouter([{ path: '*', element: <NewProjectDialog /> }]);
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

beforeEach(() => useUiStore.setState({ newProjectOpen: true }));
afterEach(() => {
  vi.restoreAllMocks();
  useUiStore.setState({ newProjectOpen: false });
  useLocaleStore.setState({ preference: 'cs' });
});

describe.each([
  ['cs', 'Název projektu', 'Úkoly'],
  ['en', 'Project name', 'Tasks'],
])('NewProjectDialog (%s)', (preference, label, sectionName) => {
  it(`creates the project with the default section "${sectionName}"`, async () => {
    useLocaleStore.setState({ preference });
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ opId: 'op-1', rev: {}, changes: {} }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );
    renderDialog();
    await userEvent.type(await screen.findByLabelText(label), 'Byt{Enter}');
    await waitFor(() => expect(fetchSpy).toHaveBeenCalled());
    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe('/api/projects');
    expect(JSON.parse(String(init.body))).toMatchObject({
      name: 'Byt',
      sections: [{ name: sectionName }],
      view: 'list',
      doneSectionId: null,
    });
  });
});

describe('NewProjectDialog: šablona oddílů (N15)', () => {
  it('Kanban založí tři oddíly, nástěnku a oddíl pro dokončené', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ opId: 'op-1', rev: {}, changes: {} }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );
    renderDialog();
    await userEvent.type(await screen.findByLabelText('Název projektu'), 'Web');
    expect(screen.getByRole('radio', { name: /Prázdný/ })).toBeChecked();
    await userEvent.click(screen.getByRole('radio', { name: /Kanban/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Vytvořit projekt' }));
    await waitFor(() => expect(fetchSpy).toHaveBeenCalled());
    const body = JSON.parse(String(fetchSpy.mock.calls[0][1].body));
    expect(body.sections.map((s) => s.name)).toEqual(['Backlog', 'Tento týden', 'Hotovo']);
    expect(body.view).toBe('board');
    expect(body.doneSectionId).toBe(body.sections[2].id);
  });
});

describe('NewProjectDialog: podle existujícího projektu (N22)', () => {
  const json = (body) =>
    new Response(JSON.stringify(body), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  const section = (_id, name, rank, extra = {}) => ({
    _id,
    name,
    rank,
    archivedAt: null,
    ...extra,
  });

  /** Odpovídá na seznam projektů (`projects`, nebo nikdy) a na zápis příkazu. */
  function mockApi(projects) {
    return vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      if (init?.body) return json({ opId: 'op-1', rev: {}, changes: {} });
      if (String(url).startsWith('/api/projects?')) {
        return projects ? json({ projects }) : new Promise(() => {});
      }
      throw new Error(`unexpected ${url}`);
    });
  }
  const writes = (spy) => spy.mock.calls.filter(([, init]) => init?.body);
  const pickSource = () =>
    userEvent.click(screen.getByRole('radio', { name: /Podle existujícího/ }));

  const web = {
    _id: 'p-web',
    name: 'Web',
    view: 'board',
    doneSectionId: 's-done',
    stats: {},
    // Záměrně v jiném pořadí, než je rank; archivovaný oddíl se nepřevezme.
    sections: [
      section('s-done', 'Hotovo', 'c'),
      section('s-old', 'Stará', 'b', { archivedAt: '2026-12-01T10:00:00.000Z' }),
      section('s-back', 'Backlog', 'a'),
      section('s-week', 'Týden', 'b2'),
    ],
  };
  const other = {
    _id: 'p-other',
    name: 'Domácnost',
    stats: {},
    sections: [section('o-1', 'Nákupy', 'a')],
  };

  it('převezme názvy a pořadí nearchivovaných oddílů, rozvržení a oddíl pro dokončené s novými ID', async () => {
    const spy = mockApi([other, web]);
    renderDialog();
    await userEvent.type(await screen.findByLabelText('Název projektu'), 'Web 2');
    await pickSource();
    await userEvent.selectOptions(await screen.findByLabelText('Zdrojový projekt'), 'Web');

    // Náhled: pořadí podle rank, bez archivované „Stará“, oddíl pro dokončené označený.
    const list = screen.getByRole('list', { name: /Převezmou se 3 oddíly/ });
    expect(
      within(list)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['Backlog', 'Týden', 'Hotovo (pro dokončené)']);
    expect(screen.getByText(/Rozvržení: nástěnka/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Vytvořit projekt' }));
    await waitFor(() => expect(writes(spy)).toHaveLength(1));
    const [url, init] = writes(spy)[0];
    expect(url).toBe('/api/projects');
    const body = JSON.parse(String(init.body));
    expect(body.name).toBe('Web 2');
    expect(body.sections.map((s) => s.name)).toEqual(['Backlog', 'Týden', 'Hotovo']);
    expect(body.view).toBe('board');
    expect(body.doneSectionId).toBe(body.sections[2].id);
    const sourceIds = web.sections.map((s) => s._id);
    expect(body.sections.some((s) => sourceIds.includes(s.id))).toBe(false);
    expect(body.id).not.toBe('p-web');
    expect(body).not.toHaveProperty('tasks');
  });

  it('zdroj bez rozvržení a oddílu pro dokončené dá seznam bez cíle dokončení', async () => {
    const spy = mockApi([other]);
    renderDialog();
    await userEvent.type(await screen.findByLabelText('Název projektu'), 'Kopie');
    await pickSource();
    await userEvent.click(await screen.findByRole('button', { name: 'Vytvořit projekt' }));
    await waitFor(() => expect(writes(spy)).toHaveLength(1));
    const body = JSON.parse(String(writes(spy)[0][1].body));
    expect(body).toMatchObject({
      name: 'Kopie',
      sections: [{ name: 'Nákupy' }],
      view: 'list',
      doneSectionId: null,
    });
  });

  it('při víc než 20 oddílech vysvětlí limit a nic nezaloží ani klávesou Enter', async () => {
    const many = {
      _id: 'p-many',
      name: 'Obří',
      stats: {},
      sections: Array.from({ length: 21 }, (_, i) =>
        section(`m-${i}`, `Oddíl ${i + 1}`, String(i).padStart(3, '0')),
      ),
    };
    const spy = mockApi([many]);
    renderDialog();
    await userEvent.type(await screen.findByLabelText('Název projektu'), 'Kopie');
    await pickSource();
    const problem = await screen.findByRole('alert');
    expect(problem).toHaveTextContent('21 nearchivovaných oddílů');
    expect(problem).toHaveTextContent('nejvýše 20');
    expect(screen.queryByRole('list', { name: /Převez/ })).not.toBeInTheDocument();
    const submit = screen.getByRole('button', { name: 'Vytvořit projekt' });
    expect(submit).toBeDisabled();
    expect(submit).toHaveAccessibleDescription(/nejvýše 20/);

    await userEvent.type(screen.getByLabelText('Název projektu'), '{Enter}');
    expect(writes(spy)).toHaveLength(0);
  });

  it('přesně 20 oddílů projde všechny, bez ořezu', async () => {
    const twenty = {
      _id: 'p-20',
      name: 'Dvacet',
      stats: {},
      sections: Array.from({ length: 20 }, (_, i) =>
        section(`t-${i}`, `Oddíl ${i + 1}`, String(i).padStart(3, '0')),
      ),
    };
    const spy = mockApi([twenty]);
    renderDialog();
    await userEvent.type(await screen.findByLabelText('Název projektu'), 'Kopie');
    await pickSource();
    await userEvent.click(await screen.findByRole('button', { name: 'Vytvořit projekt' }));
    await waitFor(() => expect(writes(spy)).toHaveLength(1));
    expect(JSON.parse(String(writes(spy)[0][1].body)).sections).toHaveLength(20);
  });

  it('během načítání nejde potvrdit; bez projektů je volba nedostupná', async () => {
    mockApi(null);
    renderDialog();
    await userEvent.type(await screen.findByLabelText('Název projektu'), 'Kopie');
    await pickSource();
    expect(await screen.findByText('Načítání projektů…')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Vytvořit projekt' })).toBeDisabled();
  });

  it('bez aktivních projektů vysvětlí, že není z čeho vycházet, a nezaloží nic', async () => {
    const spy = mockApi([]);
    renderDialog();
    await userEvent.type(await screen.findByLabelText('Název projektu'), 'Kopie');
    await pickSource();
    expect((await screen.findAllByText(/Zatím není žádný projekt/)).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'Vytvořit projekt' })).toBeDisabled();
    await userEvent.type(screen.getByLabelText('Název projektu'), '{Enter}');
    expect(writes(spy)).toHaveLength(0);
  });

  it('projekt bez nearchivovaného oddílu nejde použít', async () => {
    mockApi([
      {
        _id: 'p-empty',
        name: 'Prázdný zdroj',
        stats: {},
        sections: [section('e-1', 'Stará', 'a', { archivedAt: '2026-12-01T10:00:00.000Z' })],
      },
    ]);
    renderDialog();
    await userEvent.type(await screen.findByLabelText('Název projektu'), 'Kopie');
    await pickSource();
    expect(await screen.findByRole('alert')).toHaveTextContent('nemá žádný nearchivovaný oddíl');
    expect(screen.getByRole('button', { name: 'Vytvořit projekt' })).toBeDisabled();
  });
});
