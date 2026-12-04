import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { describeDeletion, plural } from '../format.js';
import { DeleteDialog } from './DeleteDialog.jsx';

describe('Czech plurals in D2 counts', () => {
  it('uses one / few / many forms', () => {
    expect(plural(1, 'oddíl', 'oddíly', 'oddílů')).toBe('oddíl');
    expect(plural(3, 'oddíl', 'oddíly', 'oddílů')).toBe('oddíly');
    expect(plural(5, 'oddíl', 'oddíly', 'oddílů')).toBe('oddílů');
    expect(plural(0, 'oddíl', 'oddíly', 'oddílů')).toBe('oddílů');
  });

  it('project: sections and ALL tasks including subtasks', () => {
    expect(describeDeletion({ sections: 3, tasks: 12, subtasks: 4 }, 'project')).toBe(
      '3 oddíly a 16 úkolů',
    );
    expect(describeDeletion({ sections: 1, tasks: 1, subtasks: 0 }, 'project')).toBe(
      '1 oddíl a 1 úkol',
    );
  });

  it('section: top-level tasks and subtasks, subtasks omitted when there are none', () => {
    expect(describeDeletion({ tasks: 2, subtasks: 4 }, 'section')).toBe('2 úkoly a 4 pod-úkoly');
    expect(describeDeletion({ tasks: 5, subtasks: 0 }, 'section')).toBe('5 úkolů');
  });
});

describe('DeleteDialog (D2)', () => {
  it('section: states counts and irreversibility, focus starts on "Zrušit"', async () => {
    render(
      <DeleteDialog
        isOpen
        kind="section"
        name="Backlog"
        counts={{ tasks: 2, subtasks: 4 }}
        onClose={() => {}}
        onConfirm={() => {}}
      />,
    );
    const dialog = await screen.findByRole('alertdialog', { name: 'Smazat oddíl „Backlog“?' });
    expect(dialog).toHaveTextContent(
      'Smažou se i 2 úkoly a 4 pod-úkoly. Smazané položky najdete 30 dní v koši.',
    );
    expect(screen.getByRole('button', { name: 'Zrušit' })).toHaveFocus();
  });

  it('project: offers "Archivovat" as the safer choice and states section + task counts', async () => {
    const onArchive = vi.fn();
    const onConfirm = vi.fn();
    render(
      <DeleteDialog
        isOpen
        kind="project"
        name="Rekonstrukce bytu"
        counts={{ sections: 3, tasks: 12, subtasks: 4 }}
        onClose={() => {}}
        onArchive={onArchive}
        onConfirm={onConfirm}
      />,
    );
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent(
      'Smažou se 3 oddíly a 16 úkolů. Smazané položky najdete 30 dní v koši.',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Archivovat' }));
    expect(onArchive).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('confirm deletes; archived project (permanent delete) has no archive offer', async () => {
    const onConfirm = vi.fn();
    render(
      <DeleteDialog
        isOpen
        kind="project"
        name="Smoke"
        counts={{ sections: 1, tasks: 1, subtasks: 0 }}
        onClose={() => {}}
        onConfirm={onConfirm}
      />,
    );
    expect(screen.queryByRole('button', { name: 'Archivovat' })).not.toBeInTheDocument();
    await userEvent.click(await screen.findByRole('button', { name: 'Smazat projekt' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
});
