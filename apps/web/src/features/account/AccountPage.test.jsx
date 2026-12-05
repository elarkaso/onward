import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useUndoStore } from '../undo/store.js';
import { AccountPage } from './AccountPage.jsx';

// jsdom nemá IndexedDB; uložená cache (N7) se tu jen vyprázdní v paměti.
vi.mock('../../app/persist.js', () => ({
  clearPersistedCache: async (queryClient) => {
    queryClient.getMutationCache().clear();
    queryClient.clear();
  },
}));

const json = (status, body) =>
  new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

const USER = { id: 'u1', email: 'ja@onward.cz' };

function LoginStub() {
  const { state } = useLocation();
  return (
    <>
      <h1>Přihlášení</h1>
      <p>{state?.notice}</p>
    </>
  );
}

/** TS5: stránka si načte i `/api/auth/config` (lhůta záloh u smazání účtu). */
const CONFIG = { registration: 'closed', backupRetentionDays: 14 };

/** Odeslané požadavky bez načtení konfigurace. */
const sent = (fetchSpy) => fetchSpy.mock.calls.filter(([url]) => url !== '/api/auth/config');

function renderPage(responses) {
  const all = { 'GET /api/auth/config': () => json(200, CONFIG), ...responses };
  const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
    const respond = all[`${init?.method ?? 'GET'} ${url}`];
    if (!respond) throw new Error(`unexpected ${init?.method} ${url}`);
    return respond(init);
  });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queryClient.setQueryData(['me'], USER);
  const router = createMemoryRouter(
    [
      { path: '/ucet', element: <AccountPage /> },
      { path: '/login', element: <LoginStub /> },
    ],
    { initialEntries: ['/ucet'] },
  );
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { fetchSpy, queryClient };
}

afterEach(() => {
  vi.restoreAllMocks();
  useUndoStore.setState({ toast: null });
});

describe('Účet (N11)', () => {
  it('změna hesla: špatné současné heslo u pole, úspěch toastem a vyprázdněním formuláře', async () => {
    let attempt = 0;
    const { fetchSpy } = renderPage({
      'POST /api/auth/password': () =>
        ++attempt === 1 ? json(403, { code: 'WRONG_PASSWORD' }) : json(200, { user: USER }),
    });
    expect(screen.getByText('Přihlášeni jako ja@onward.cz')).toBeInTheDocument();
    const current = screen.getByLabelText('Současné heslo');
    await userEvent.type(current, 'spatne');
    await userEvent.type(screen.getByLabelText('Nové heslo'), 'nove-heslo-123{Enter}');
    expect(current).toHaveAccessibleDescription(/Současné heslo nesouhlasí/);

    await userEvent.clear(current);
    await userEvent.type(current, 'spravne{Enter}');
    await waitFor(() =>
      expect(useUndoStore.getState().toast?.message).toBe(
        'Heslo změněno. Ostatní zařízení jsou odhlášená.',
      ),
    );
    expect(current).toHaveValue('');
    const [, init] = fetchSpy.mock.calls.at(-1);
    expect(JSON.parse(init.body)).toEqual({
      currentPassword: 'spravne',
      newPassword: 'nove-heslo-123',
    });
  });

  it('krátké nové heslo neodešle', async () => {
    const { fetchSpy } = renderPage({});
    await userEvent.type(screen.getByLabelText('Současné heslo'), 'cokoli');
    await userEvent.type(screen.getByLabelText('Nové heslo'), 'kratke{Enter}');
    expect(screen.getByLabelText('Nové heslo')).toHaveAttribute('aria-invalid', 'true');
    expect(sent(fetchSpy)).toEqual([]);
  });

  it('smazání účtu: potvrzení heslem, pak odhlášení a cache pryč', async () => {
    const { fetchSpy, queryClient } = renderPage({
      'DELETE /api/auth/account': (init) =>
        JSON.parse(init.body).password === 'heslo-123'
          ? json(204)
          : json(403, { code: 'WRONG_PASSWORD' }),
    });
    await userEvent.click(screen.getByRole('button', { name: 'Smazat účet…' }));
    const dialog = screen.getByRole('alertdialog', { name: 'Smazat účet ja@onward.cz?' });
    const password = within(dialog).getByLabelText('Heslo');
    expect(
      await within(dialog).findByText(/Ze záloh serveru data zmizí nejpozději za 14 dní\./),
    ).toBeInTheDocument();
    expect(password).toHaveFocus();
    await userEvent.type(password, 'spatne{Enter}');
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Současné heslo nesouhlasí');

    await userEvent.clear(password);
    await userEvent.type(password, 'heslo-123{Enter}');
    expect(await screen.findByRole('heading', { name: 'Přihlášení' })).toBeInTheDocument();
    expect(queryClient.getQueryData(['me'])).toBeNull();
    expect(screen.getByText('Účet byl smazán.')).toBeInTheDocument();
    expect(sent(fetchSpy)).toHaveLength(2);
  });

  it('odhlášení ostatních zařízení', async () => {
    const { fetchSpy } = renderPage({
      'POST /api/auth/sessions/revoke': () => json(200, { user: USER }),
    });
    await userEvent.click(screen.getByRole('button', { name: 'Odhlásit ostatní zařízení' }));
    expect(fetchSpy).toHaveBeenCalledWith('/api/auth/sessions/revoke', expect.anything());
    await waitFor(() =>
      expect(useUndoStore.getState().toast?.message).toBe('Ostatní zařízení jsou odhlášená.'),
    );
  });
});
