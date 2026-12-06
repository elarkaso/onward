import { createState } from '@onward/domain';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { renderRoutes } from '../../test/renderRoutes.jsx';
import { ProjectDnd } from './dnd.jsx';
import { useRowDnd } from './useProjectDnd.js';

const sectionId = crypto.randomUUID();
const now = '2026-12-01T10:00:00.000Z';
/** @type {import('@onward/domain').Task} */
const task = {
  _id: crypto.randomUUID(),
  projectId: crypto.randomUUID(),
  sectionId,
  parentId: null,
  rank: 'a0',
  title: 'Změřit okno',
  done: false,
  doneAt: null,
  priority: 'none',
  due: null,
  note: '',
  createdAt: now,
  updatedAt: now,
};

function SortableTask() {
  const { rowProps, gripProps } = useRowDnd(task, 0, false);
  return (
    <div {...rowProps}>
      <button type="button" {...gripProps}>
        Přesunout úkol
      </button>
    </div>
  );
}

afterEach(() => vi.unstubAllGlobals());

it('announces a keyboard drag and its cancellation without committing a move', async () => {
  const user = userEvent.setup();
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  const state = createState({ tasks: [task] });
  const rows = new Map([[sectionId, { open: [{ task, depth: 0 }], done: [] }]]);
  renderRoutes(
    [
      {
        path: '/',
        element: (
          <ProjectDnd state={state} sectionIds={[sectionId]} rowsBySection={rows} indentable>
            <SortableTask />
          </ProjectDnd>
        ),
      },
    ],
    '/',
  );
  const grip = screen.getByRole('button', { name: 'Přesunout úkol' });
  await user.tab();
  expect(grip).toHaveFocus();
  await user.keyboard('[Space]');
  expect(grip).toHaveAttribute('aria-pressed', 'true');
  await waitFor(() =>
    expect(screen.getByRole('status')).toHaveTextContent(/(?:Zvednuto|Přesouvané): Změřit okno/),
  );
  await user.keyboard('{Escape}');
  expect(await screen.findByText('Přesun zrušen: Změřit okno.')).toBeInTheDocument();
  expect(grip).toHaveFocus();
  expect(fetch).not.toHaveBeenCalled();
});
