import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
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
    expect(JSON.parse(init.body)).toMatchObject({ name: 'Byt', sectionName });
  });
});
