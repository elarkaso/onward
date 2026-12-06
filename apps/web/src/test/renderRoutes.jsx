import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { registerCommandDefaults } from '../api/useCommand.js';

/** @param {import('react-router').RouteObject[]} routes @param {string} path */
export function renderRoutes(routes, path) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  registerCommandDefaults(client);
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}
