import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { renderRoutes } from '../test/renderRoutes.jsx';
import { Sidebar } from './Sidebar.jsx';

const first = { _id: crypto.randomUUID(), name: 'Byt', status: 'active', rank: 'a0' };
const second = { _id: crypto.randomUUID(), name: 'Zahrada', status: 'active', rank: 'a1' };

afterEach(() => vi.unstubAllGlobals());

it('F3: navigation has the Labels page', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url) => {
      if (url.startsWith('/api/projects?')) return Response.json({ projects: [] });
      if (url === '/api/auth/me') return Response.json({ user: { id: 'a', email: 'a@test.cz' } });
      if (url.startsWith('/api/views/today?')) return Response.json({ tasks: [] });
      if (url === '/api/trash') return Response.json({ items: [] });
      throw new Error(`Unexpected request: ${url}`);
    }),
  );
  renderRoutes([{ path: '*', element: <Sidebar /> }], '/stitky');
  const link = within(screen.getByRole('navigation', { name: 'Projekty' })).getByRole('link', {
    name: 'Štítky',
  });
  expect(link).toHaveAttribute('href', '/stitky');
  expect(link).toHaveAttribute('aria-current', 'page');
});

it('reorders projects with Alt+ArrowDown without leaving the focused project link', async () => {
  const user = userEvent.setup();
  let projects = [first, second];
  const fetch = vi.fn(async (url, options) => {
    if (url.startsWith('/api/projects?')) {
      return Response.json({ projects: url.includes('status=active') ? projects : [] });
    }
    if (url === '/api/auth/me')
      return Response.json({ user: { id: 'alice', email: 'alice@test.cz' } });
    if (url.startsWith('/api/views/today?')) return Response.json({ tasks: [] });
    if (url === '/api/trash') return Response.json({ items: [] });
    if (url === `/api/projects/${first._id}/move` && options?.method === 'POST') {
      const moved = { ...first, rank: 'a2' };
      projects = [second, moved];
      return Response.json({ changes: { projects: { upsert: [moved], remove: [] } } });
    }
    throw new Error(`Unexpected request: ${options?.method} ${url}`);
  });
  vi.stubGlobal('fetch', fetch);
  const router = renderRoutes([{ path: '*', element: <Sidebar /> }], '/');
  const nav = within(screen.getByRole('navigation', { name: 'Projekty' }));
  const link = await nav.findByRole('link', { name: /^Byt/ });
  link.focus();
  await user.keyboard('{Alt>}{ArrowDown}{/Alt}');

  await waitFor(() =>
    expect(fetch).toHaveBeenCalledWith(
      `/api/projects/${first._id}/move`,
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ afterId: second._id }),
      }),
    ),
  );
  await waitFor(() => expect(nav.getAllByRole('listitem')[0]).toHaveTextContent('Zahrada'));
  await waitFor(() => expect(link).toHaveFocus());
  expect(router.state.location.pathname).toBe('/');
});
