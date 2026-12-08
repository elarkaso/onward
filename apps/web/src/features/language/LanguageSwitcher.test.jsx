import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useLocaleStore, useLocaleSync } from '../../i18n/index.js';
import { useUiStore } from '../../app/uiStore.js';
import { Login } from '../auth/Login.jsx';
import { Register } from '../auth/Register.jsx';
import { ShortcutsDialog } from '../shortcuts/ShortcutsDialog.jsx';

function App() {
  useLocaleSync();
  return <ShortcutsDialog />;
}

// jsdom nemá IndexedDB; uložená cache (N7) se tu jen vyprázdní v paměti.
vi.mock('../../app/persist.js', () => ({
  clearPersistedCache: async (queryClient) => {
    queryClient.getMutationCache().clear();
    queryClient.clear();
  },
}));

const json = (status, body) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

beforeEach(() => {
  localStorage.clear();
  useLocaleStore.setState({ preference: 'cs' });
  useUiStore.setState({ shortcutsOpen: true });
});

describe('LanguageSwitcher in D4', () => {
  it('offers the bilingual label and switches the UI and <html lang> to English', async () => {
    render(<App />);
    const dialog = await screen.findByRole('dialog', { name: 'Vzhled a klávesové zkratky' });
    expect(document.documentElement.lang).toBe('cs');

    const group = within(dialog).getByRole('radiogroup', { name: 'Jazyk / Language' });
    expect(within(group).getByRole('radio', { name: 'Podle systému' })).toBeInTheDocument();
    expect(within(group).getByRole('radio', { name: 'Čeština' })).toBeChecked();

    await userEvent.click(within(group).getByRole('radio', { name: 'English' }));

    expect(useLocaleStore.getState().preference).toBe('en');
    expect(document.documentElement.lang).toBe('en');
    expect(
      await screen.findByRole('dialog', { name: 'Appearance and keyboard shortcuts' }),
    ).toBeInTheDocument();
    const english = screen.getByRole('radiogroup', { name: 'Jazyk / Language' });
    expect(within(english).getByRole('radio', { name: 'System' })).toBeInTheDocument();
    expect(within(english).getByRole('radio', { name: 'English' })).toBeChecked();
    expect(screen.getByRole('radiogroup', { name: 'Appearance' })).toBeInTheDocument();
  });
});

describe('LanguageSwitcher on the sign-in and registration pages (N28)', () => {
  function renderAt(path) {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      if (url === '/api/auth/me') return json(401, { code: 'UNAUTHORIZED' });
      if (url === '/api/auth/config') return json(200, { registration: 'open' });
      throw new Error(`unexpected ${url}`);
    });
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const router = createMemoryRouter(
      [
        { path: '/login', element: <Login /> },
        { path: '/registrace', element: <Register /> },
      ],
      { initialEntries: [path] },
    );
    function AuthApp() {
      useLocaleSync();
      return (
        <QueryClientProvider client={queryClient}>
          <RouterProvider router={router} />
        </QueryClientProvider>
      );
    }
    render(<AuthApp />);
  }

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each([
    ['/login', 'Přihlášení', 'Sign in'],
    ['/registrace', 'Nový účet', 'New account'],
  ])('switches %s to English and persists the choice', async (path, czech, english) => {
    renderAt(path);
    expect(await screen.findByRole('heading', { name: czech, level: 1 })).toBeInTheDocument();
    expect(document.documentElement.lang).toBe('cs');

    const group = screen.getByRole('radiogroup', { name: 'Jazyk / Language' });
    await userEvent.click(within(group).getByRole('radio', { name: 'English' }));

    expect(await screen.findByRole('heading', { name: english, level: 1 })).toBeInTheDocument();
    expect(document.documentElement.lang).toBe('en');
    expect(useLocaleStore.getState().preference).toBe('en');
    expect(JSON.parse(localStorage.getItem('onward.locale')).state.preference).toBe('en');
  });
});
