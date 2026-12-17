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

/** TS7: přihlášená zařízení (toto první). */
const SESSIONS = [
  {
    id: 's1',
    current: true,
    browser: 'Firefox',
    os: 'Linux',
    createdAt: '2026-12-01T08:00:00.000Z',
    lastSeenAt: '2026-12-05T08:00:00.000Z',
  },
  {
    id: 's2',
    current: false,
    browser: 'Safari',
    os: 'iOS',
    createdAt: '2026-11-20T08:00:00.000Z',
    lastSeenAt: '2026-12-04T17:30:00.000Z',
  },
];

/** Odeslané změny (bez načtení konfigurace a seznamu zařízení). */
const sent = (fetchSpy) => fetchSpy.mock.calls.filter(([, init]) => init?.method !== 'GET');

/** F1: tarif Free a čerpání; projektů je po přechodu z placeného tarifu víc než limit. */
const PLAN = {
  plan: {
    id: 'free',
    trial: false,
    until: null,
    features: { liveSync: false, upcomingDays: 14 },
  },
  quotas: {
    projects: 5,
    sections: 100,
    tasks: 1000,
    labels: 50,
    tasksPerProject: 300,
    noteBytes: 5 * 1024 * 1024,
    retainedBytes: 32 * 1024 * 1024,
  },
  usage: {
    projects: 7,
    sections: 9,
    tasks: 120,
    labels: 12,
    noteBytes: 1536 * 1024,
    retainedBytes: 0,
  },
};

function renderPage(responses) {
  const all = {
    'GET /api/auth/config': () => json(200, CONFIG),
    'GET /api/auth/sessions': () => json(200, { sessions: SESSIONS }),
    'GET /api/auth/plan': () => json(200, PLAN),
    ...responses,
  };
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

describe('Účet: tarif (F1)', () => {
  it('ukáže tarif, co obsahuje, čerpání limitů a co platí nad limitem', async () => {
    renderPage({});
    const card = (await screen.findByRole('heading', { name: 'Tarif' })).closest('section');
    expect(card).toHaveTextContent('Free');
    expect(card).toHaveTextContent('Bez živé synchronizace');
    expect(card).toHaveTextContent('Nadcházející až na 14 dní dopředu.');
    const usage = await within(card).findByText('Projekty');
    expect(usage.closest('div')).toHaveTextContent('Projekty7 z 5 · nad limitem');
    expect(within(card).getByText('Různé štítky').closest('div')).toHaveTextContent('12 z 50');
    expect(within(card).getByText('Poznámky').closest('div')).toHaveTextContent('1,5 MB z 5 MB');
    expect(card).toHaveTextContent('V jednom projektu může být nejvýš 300 úkolů.');
    expect(card).toHaveTextContent(/zůstane čitelné a jde upravit i smazat/);
  });

  it('zkušební doba ukáže konec a co pak', async () => {
    renderPage({
      'GET /api/auth/plan': () =>
        json(200, {
          ...PLAN,
          plan: {
            id: 'paid',
            trial: true,
            until: '2026-12-20T10:00:00.000Z',
            features: { liveSync: true, upcomingDays: 90 },
          },
        }),
    });
    const card = (await screen.findByRole('heading', { name: 'Tarif' })).closest('section');
    await waitFor(() => expect(card).toHaveTextContent('Placený, zkušební doba do 20. 12. 2026'));
    expect(card).toHaveTextContent('Potom účet přejde na tarif Free.');
    expect(card).toHaveTextContent('živá synchronizace');
  });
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
    const [, init] = sent(fetchSpy).at(-1);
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
      'POST /api/auth/sessions/revoke': () => json(200, { revoked: 1 }),
    });
    await userEvent.click(screen.getByRole('button', { name: 'Odhlásit ostatní zařízení' }));
    expect(fetchSpy).toHaveBeenCalledWith('/api/auth/sessions/revoke', expect.anything());
    await waitFor(() =>
      expect(useUndoStore.getState().toast?.message).toBe('Ostatní zařízení jsou odhlášená.'),
    );
  });

  it('seznam zařízení (TS7): toto zařízení bez tlačítka, jiné jde odhlásit samostatně', async () => {
    let sessions = SESSIONS;
    const { fetchSpy } = renderPage({
      'GET /api/auth/sessions': () => json(200, { sessions }),
      'DELETE /api/auth/sessions/s2': () => {
        sessions = SESSIONS.slice(0, 1);
        return json(204);
      },
    });
    const list = await screen.findByRole('list');
    const [current, phone] = within(list).getAllByRole('listitem');
    expect(current).toHaveTextContent('Firefox, LinuxToto zařízení');
    expect(within(current).queryByRole('button')).toBeNull();
    expect(phone).toHaveTextContent(
      /Safari, iOSNaposledy aktivní 4\. 12\. 2026 .* · přihlášeno 20\. 11\. 2026/,
    );

    await userEvent.click(within(phone).getByRole('button', { name: 'Odhlásit Safari, iOS' }));
    expect(fetchSpy).toHaveBeenCalledWith('/api/auth/sessions/s2', expect.anything());
    await waitFor(() =>
      expect(useUndoStore.getState().toast?.message).toBe('Zařízení Safari, iOS je odhlášené.'),
    );
    await waitFor(() => expect(within(list).getAllByRole('listitem')).toHaveLength(1));
  });
});
