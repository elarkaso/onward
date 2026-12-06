import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Login } from './Login.jsx';
import { Register } from './Register.jsx';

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

/**
 * Odpovědi API podle cesty; `register` = odpověď na POST /api/auth/register.
 * @param {{ registration?: string, register?: Response }} [options]
 */
function mockApi({ registration = 'open', register } = {}) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
    if (url === '/api/auth/me') return json(401, { code: 'UNAUTHORIZED' });
    if (url === '/api/auth/config') return json(200, { registration });
    if (url === '/api/auth/register') return register;
    throw new Error(`unexpected ${url}`);
  });
}

function renderAt(path) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(
    [
      { path: '/login', element: <Login /> },
      { path: '/registrace', element: <Register /> },
      { path: '/', element: <h1>Projekty</h1> },
    ],
    { initialEntries: [path] },
  );
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { queryClient, router };
}

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

describe('Registrace (N11)', () => {
  it('přihlášení odkazuje na registraci, jen když je otevřená', async () => {
    mockApi();
    renderAt('/login');
    expect(await screen.findByRole('link', { name: 'Vytvořit účet' })).toHaveAttribute(
      'href',
      '/registrace',
    );
  });

  it('při vypnuté registraci odkaz chybí a stránka registrace to vysvětlí', async () => {
    mockApi({ registration: 'closed' });
    const { router } = renderAt('/login');
    await screen.findByRole('heading', { name: 'Přihlášení' });
    await waitFor(() =>
      expect(globalThis.fetch).toHaveBeenCalledWith('/api/auth/config', expect.anything()),
    );
    expect(screen.queryByRole('link', { name: 'Vytvořit účet' })).not.toBeInTheDocument();
    await router.navigate('/registrace');
    expect(await screen.findByText(/Registrace je na tomto serveru vypnutá/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Vytvořit účet' })).not.toBeInTheDocument();
  });

  it('kontroluje pole u klienta: e-mail a délka hesla s nápovědou', async () => {
    const fetchSpy = mockApi();
    renderAt('/registrace');
    const password = await screen.findByLabelText('Heslo');
    expect(password).toHaveAccessibleDescription(/Aspoň 8 znaků/);
    await userEvent.type(screen.getByLabelText('E-mail'), 'nejde');
    await userEvent.type(password, 'kratke{Enter}');
    expect(screen.getByLabelText('E-mail')).toHaveAccessibleDescription(
      'Zadejte e-mail ve tvaru jmeno@domena.cz.',
    );
    expect(password).toHaveAttribute('aria-invalid', 'true');
    expect(fetchSpy).not.toHaveBeenCalledWith('/api/auth/register', expect.anything());
  });

  it('s kódem pozvánky ho pošle; obsazený e-mail vysvětlí', async () => {
    const fetchSpy = mockApi({
      registration: 'code',
      register: json(409, { code: 'EMAIL_TAKEN' }),
    });
    renderAt('/registrace');
    await userEvent.type(await screen.findByLabelText('Kód pozvánky'), 'rodina');
    await userEvent.type(screen.getByLabelText('E-mail'), 'ja@onward.cz');
    await userEvent.type(screen.getByLabelText('Heslo'), 'dlouhe-heslo{Enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent('Účet s tímto e-mailem už existuje');
    const [, init] = fetchSpy.mock.calls.find(([url]) => url === '/api/auth/register');
    expect(JSON.parse(String(init.body))).toEqual({
      email: 'ja@onward.cz',
      password: 'dlouhe-heslo',
      code: 'rodina',
    });
  });

  it('po registraci je uživatel přihlášený a jde na projekty', async () => {
    mockApi({ register: json(200, { user: { id: 'u1', email: 'ja@onward.cz' } }) });
    const { queryClient } = renderAt('/registrace');
    await userEvent.type(await screen.findByLabelText('E-mail'), 'ja@onward.cz');
    await userEvent.type(screen.getByLabelText('Heslo'), 'dlouhe-heslo{Enter}');
    expect(await screen.findByRole('heading', { name: 'Projekty' })).toBeInTheDocument();
    expect(queryClient.getQueryData(['me'])).toEqual({ id: 'u1', email: 'ja@onward.cz' });
    expect(localStorage.getItem('onward.lastUser')).toBe('u1');
  });
});
