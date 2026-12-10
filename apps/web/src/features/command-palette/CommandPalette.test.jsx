import { onlineManager } from '@tanstack/react-query';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useUiStore } from '../../app/uiStore.js';
import { renderRoutes } from '../../test/renderRoutes.jsx';
import { useThemeStore } from '../theme/theme.js';
import { CommandPalette } from './CommandPalette.jsx';

const ZAHRADA = { _id: 'zahrada', name: 'Zahrada', status: 'active', rank: 'a0' };
const SECTIONS = {
  zahrada: [
    { _id: 'zahrada-hotovo', name: 'Hotovo', rank: 'a0' },
    { _id: 'zahrada-dlazba', name: 'Dlažba', rank: 'a1' },
  ],
  byt: [{ _id: 'byt-kuchyn', name: 'Kuchyň', rank: 'a0' }],
};
const projects = [
  { ...ZAHRADA, doneSectionId: 'zahrada-hotovo', sections: SECTIONS.zahrada },
  { _id: 'byt', name: 'Byt', status: 'active', rank: 'a1', sections: SECTIONS.byt },
];
const LABELS = [
  { name: 'doma', open: 1, total: 1 },
  { name: 'nákup', open: 2, total: 3 },
];
const found = {
  _id: 'task-1',
  title: 'Roztřídit požadavky',
  projectId: 'byt',
  done: false,
  context: {
    projectName: 'Byt',
    projectStatus: 'active',
    sectionName: 'Kuchyň',
    sectionArchived: false,
    parents: [],
  },
};

function Where() {
  const location = useLocation();
  return (
    <output data-testid="where">
      {location.pathname}
      {location.search}|{JSON.stringify(location.state)}
    </output>
  );
}

/** Paleta nad zadanou cestou; `fetch` odpovídá jen na čtení projektů a hledání. */
function openPalette(path = '/') {
  const fetch = vi.fn(async (url, options) => {
    if (url.startsWith('/api/projects?')) return Response.json({ projects });
    if (url === '/api/labels') return Response.json({ labels: LABELS });
    if (url.startsWith('/api/search?')) {
      const hit = url.includes('roztr');
      return Response.json({ tasks: hit ? [found] : [], total: hit ? 1 : 0 });
    }
    throw new Error(`Unexpected request: ${options?.method ?? 'GET'} ${url}`);
  });
  vi.stubGlobal('fetch', fetch);
  renderRoutes(
    [
      {
        path: '*',
        element: (
          <>
            <CommandPalette />
            <Where />
          </>
        ),
      },
    ],
    path,
  );
  useUiStore.setState({ paletteOpen: true });
  return { fetch };
}

const where = () => screen.getByTestId('where').textContent;
const dialog = () => screen.queryByRole('dialog', { name: 'Paleta příkazů' });
const writes = (fetch) => fetch.mock.calls.filter(([, options]) => options?.method === 'POST');

beforeEach(() => {
  useUiStore.setState({ paletteOpen: false, newProjectOpen: false });
  useThemeStore.setState({ preference: 'system' });
});
afterEach(() => {
  vi.unstubAllGlobals();
  onlineManager.setOnline(true);
});

describe('CommandPalette', () => {
  it('opens with focus in the search field and lists commands and cached projects', async () => {
    openPalette();
    const search = await screen.findByRole('combobox', { name: /Hledat projekt/ });
    expect(search).toHaveFocus();
    const list = screen.getByRole('listbox', { name: 'Výsledky' });
    expect(await screen.findByRole('option', { name: /^Zahrada/ })).toBeInTheDocument();
    for (const name of ['Nový úkol', 'Nový projekt', 'Dnes', 'Nadcházející', 'Koš']) {
      expect(screen.getByRole('option', { name: new RegExp(`^${name}`) })).toBeInTheDocument();
    }
    expect(list).toContainElement(screen.getByRole('option', { name: /^Změnit vzhled/ }));
  });

  it('F3: offers the Labels page and every label as a navigation target', async () => {
    const user = userEvent.setup();
    const { fetch } = openPalette();
    expect(await screen.findByRole('option', { name: /^Štítek: nákup/ })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: /^Štítek: doma/ })).toBeInTheDocument();
    await user.click(screen.getByRole('option', { name: /^Štítky/ }));
    await waitFor(() => expect(where()).toContain('/stitky|'));

    useUiStore.setState({ paletteOpen: true });
    await user.type(await screen.findByRole('combobox'), 'nakup');
    const option = await screen.findByRole('option', { name: /^Štítek: nákup/ });
    expect(screen.queryByRole('option', { name: /^Štítek: doma/ })).not.toBeInTheDocument();
    await user.click(option);
    await waitFor(() => expect(where()).toContain(`/stitky/${encodeURIComponent('nákup')}|`));
    expect(writes(fetch)).toEqual([]);
  });

  it('jumps to a section found without diacritics and never writes', async () => {
    const user = userEvent.setup();
    const { fetch } = openPalette();
    await user.type(await screen.findByRole('combobox'), 'dlaz');
    const option = await screen.findByRole('option', { name: /^Dlažba/ });
    expect(option).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('combobox')).toHaveAttribute('aria-activedescendant', option.id);
    await user.keyboard('{Enter}');
    await waitFor(() => expect(where()).toContain('/p/zahrada|'));
    expect(where()).toContain('"reveal":{"sectionId":"zahrada-dlazba","add":false}');
    expect(dialog()).not.toBeInTheDocument();
    expect(writes(fetch)).toEqual([]);
  });

  it('Shift+Enter on a section adds a task there instead of only showing it', async () => {
    const user = userEvent.setup();
    openPalette();
    await user.type(await screen.findByRole('combobox'), 'kuchyn');
    await screen.findByRole('option', { name: /^Kuchyň/ });
    await user.keyboard('{Shift>}{Enter}{/Shift}');
    await waitFor(() => expect(where()).toContain('"sectionId":"byt-kuchyn","add":true'));
  });

  it('opens a task from the server search, but only once the results match what was typed', async () => {
    const user = userEvent.setup();
    const { fetch } = openPalette();
    const search = await screen.findByRole('combobox');
    await user.type(search, 'roztr');
    expect(screen.queryByRole('option', { name: /Roztřídit/ })).not.toBeInTheDocument();
    const task = await screen.findByRole('option', { name: /Roztřídit požadavky/ });
    expect(task).toHaveTextContent('Byt › Kuchyň');
    expect(fetch).toHaveBeenCalledWith('/api/search?q=roztr', expect.anything());
    await user.click(task);
    await waitFor(() => expect(where()).toContain('/p/byt/u/task-1'));
    expect(dialog()).not.toBeInTheDocument();
  });

  it('offline searches only the cached projects and sections and says so', async () => {
    const user = userEvent.setup();
    const { fetch } = openPalette();
    await screen.findByRole('option', { name: /^Zahrada/ });
    onlineManager.setOnline(false);
    await waitFor(() =>
      expect(screen.queryByRole('option', { name: /^Nový projekt/ })).not.toBeInTheDocument(),
    );
    await user.type(screen.getByRole('combobox'), 'kuchyn');
    expect(await screen.findByRole('option', { name: /^Kuchyň/ })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Jste offline');
    // Offline nejde zakládat úkol: Shift+Enter oddíl jen ukáže, jako Enter.
    await user.keyboard('{Shift>}{Enter}{/Shift}');
    await waitFor(() => expect(where()).toContain('/p/byt'));
    expect(dialog()).not.toBeInTheDocument();
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(fetch.mock.calls.some(([url]) => url.startsWith('/api/search'))).toBe(false);
  });

  it('outside a project “New task” picks a section; Esc steps back before it closes', async () => {
    const user = userEvent.setup();
    openPalette('/dnes');
    const search = await screen.findByRole('combobox');
    await user.click(await screen.findByRole('option', { name: /^Nový úkol/ }));
    // Zůstane otevřená a ukáže oddíly, které přijmou úkol (ne ten pro dokončené).
    expect(dialog()).toBeInTheDocument();
    expect(screen.getByText('Nový úkol: vyberte oddíl')).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Hotovo' })).not.toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Zahrada' })).toBeInTheDocument();
    expect(search).toHaveFocus();

    await user.keyboard('{Escape}');
    expect(dialog()).toBeInTheDocument();
    expect(screen.getByRole('option', { name: /^Nový projekt/ })).toBeInTheDocument();

    await user.keyboard('{Escape}');
    await waitFor(() => expect(dialog()).not.toBeInTheDocument());
    expect(where()).toContain('/dnes');
  });

  it('adds the new task to the chosen section and focuses it after the palette is gone', async () => {
    const user = userEvent.setup();
    openPalette('/');
    await screen.findByRole('combobox');
    await user.click(await screen.findByRole('option', { name: /^Nový úkol/ }));
    await user.type(screen.getByRole('combobox'), 'kuch');
    await user.keyboard('{Enter}');
    await waitFor(() =>
      expect(where()).toContain('/p/byt|{"reveal":{"sectionId":"byt-kuchyn","add":true}}'),
    );
  });

  it('inside a project “New task” goes straight to its first section that takes tasks', async () => {
    const user = userEvent.setup();
    openPalette('/p/zahrada/u/x');
    const first = await screen.findByRole('option', { name: /^Nový úkol\s*Zahrada › Dlažba/ });
    expect(first).toHaveAttribute('aria-selected', 'true');
    await user.keyboard('{Enter}');
    await waitFor(() =>
      expect(where()).toContain('"reveal":{"sectionId":"zahrada-dlazba","add":true}'),
    );
  });

  it('runs a command only after the dialog is closed', async () => {
    const user = userEvent.setup();
    openPalette();
    await user.click(await screen.findByRole('option', { name: /^Nový projekt/ }));
    await waitFor(() => expect(useUiStore.getState().newProjectOpen).toBe(true));
    expect(useUiStore.getState().paletteOpen).toBe(false);
  });

  it('changes the appearance from a sub-list and marks the current choice', async () => {
    const user = userEvent.setup();
    openPalette();
    await user.click(await screen.findByRole('option', { name: /^Změnit vzhled/ }));
    expect(screen.getByRole('option', { name: /^Systém/ })).toHaveTextContent('(aktuální)');
    await user.click(screen.getByRole('option', { name: 'Tmavé' }));
    await waitFor(() => expect(useThemeStore.getState().preference).toBe('dark'));
  });

  it('Ctrl+K inside the field closes it; Esc clears the text first', async () => {
    const user = userEvent.setup();
    openPalette();
    const search = await screen.findByRole('combobox');
    await user.type(search, 'xyz');
    expect(await screen.findByText('Nic nenalezeno. Zkuste jiné slovo.')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(search).toHaveValue('');
    expect(dialog()).toBeInTheDocument();
    await user.keyboard('{Control>}k{/Control}');
    await waitFor(() => expect(dialog()).not.toBeInTheDocument());
  });
});
