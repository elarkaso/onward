import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useUiStore } from '../../app/uiStore.js';
import { useUndoStore } from '../undo/store.js';
import { localDateString } from '@onward/domain';
import { prepareImport } from './prepare.js';
import { TransferDialog } from './TransferDialog.jsx';

const csvFile = (content, name = 'Japonsko.csv') => new File([content], name, { type: 'text/csv' });

const TODOIST = [
  'TYPE,CONTENT,DESCRIPTION,PRIORITY,INDENT,DATE',
  'section,Cesta,,,,',
  'task,Letenky,,1,1,2026-12-05',
  'task,Sedadlo,,4,2,some day',
  'section,Na místě,,,,',
  'task,Onsen,,4,1,',
].join('\n');

function renderDialog() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(
    [
      { path: '/', element: <TransferDialog /> },
      { path: '/p/:id', element: <p>Projekt otevřen</p> },
    ],
    { initialEntries: ['/'] },
  );
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

beforeEach(() => useUiStore.setState({ transferOpen: true }));
afterEach(() => vi.restoreAllMocks());

describe('prepareImport', () => {
  it('previews a CSV with the same domain parser the server uses', async () => {
    const result = await prepareImport(csvFile(TODOIST));
    if (result.format !== 'csv') throw new Error(`expected a CSV preview, got ${result.format}`);
    expect(result.body.name).toBe('Japonsko');
    expect(result.counts).toEqual({ projects: 1, sections: 2, tasks: 3 });
    expect(result.warnings).toEqual([{ code: 'DATE_IGNORED', line: 4, value: 'some day' }]);
  });

  it('reads a repeat rule from the DATE column and sends the device date for its first occurrence', async () => {
    const csv = 'TYPE,CONTENT,DATE\ntask,Vynést koš,every monday';
    const result = await prepareImport(csvFile(csv));
    expect(result.warnings).toEqual([]);
    if (result.format !== 'csv') throw new Error(`expected a CSV preview, got ${result.format}`);
    expect(result.body).toMatchObject({ format: 'csv', today: localDateString() });
  });

  it.each([
    [new File(['{"hello":1}'], 'zaloha.json'), 'NOT_ONWARD_EXPORT'],
    [new File(['{nope'], 'zaloha.json'), 'INVALID_JSON'],
    [new File(['<xml/>'], 'data.xml'), 'UNSUPPORTED'],
  ])('rejects %s with reason %s', async (file, reason) => {
    await expect(prepareImport(file)).rejects.toMatchObject({
      code: 'IMPORT_INVALID',
      issues: [{ reason }],
    });
  });
});

describe('TransferDialog (D5)', () => {
  it('shows counts and readable warnings before anything is saved', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    renderDialog();
    await userEvent.upload(screen.getByLabelText('Soubor k importu'), csvFile(TODOIST));

    expect(await screen.findByText('Naimportuje se 1 projekt, 2 oddíly a 3 úkoly.')).toBeVisible();
    expect(screen.getByLabelText('Název nového projektu')).toHaveValue('Japonsko');
    expect(screen.getByText(/Řádek 4: Termínu „some day“ nerozumíme/)).toBeVisible();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('explains why a file cannot be imported and keeps the import button disabled', async () => {
    renderDialog();
    await userEvent.upload(screen.getByLabelText('Soubor k importu'), csvFile('foo,bar\n1,2'));
    expect(await screen.findByRole('alert')).toHaveTextContent('CSV nemá sloupec s názvem úkolu');
    expect(screen.getByRole('button', { name: 'Importovat' })).toBeDisabled();
  });

  it('imports with the edited project name, offers undo and opens the new project', async () => {
    const projectId = crypto.randomUUID();
    const opId = crypto.randomUUID();
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ opId, projectIds: [projectId], warnings: [] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );
    const router = renderDialog();
    await userEvent.upload(screen.getByLabelText('Soubor k importu'), csvFile(TODOIST));
    const name = await screen.findByLabelText('Název nového projektu');
    await userEvent.clear(name);
    await userEvent.type(name, 'Cesta do Japonska');
    await userEvent.click(screen.getByRole('button', { name: 'Importovat' }));

    await waitFor(() => expect(router.state.location.pathname).toBe(`/p/${projectId}`));
    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe('/api/import');
    expect(JSON.parse(String(init.body))).toMatchObject({
      format: 'csv',
      name: 'Cesta do Japonska',
      today: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
    });
    expect(useUndoStore.getState().lastOpId).toBe(opId);
    expect(useUndoStore.getState().toast).toMatchObject({
      message: 'Importováno: 1 projekt, 2 oddíly a 3 úkoly',
      opId,
    });
  });
});
