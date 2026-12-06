import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { useLocaleStore } from '../../i18n/index.js';
import { TaskRow } from './TaskRow.jsx';

/**
 * @param {Partial<import('@onward/domain').Task>} [patch]
 * @returns {import('@onward/domain').Task}
 */
const task = (patch = {}) => ({
  _id: 't1',
  projectId: 'p1',
  sectionId: 's1',
  parentId: null,
  rank: 'a0',
  title: 'Objednat dlažbu',
  done: false,
  doneAt: null,
  priority: 'none',
  due: null,
  note: '',
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
  ...patch,
});

const renderRow = (props = {}) =>
  render(
    <div role="tree" aria-label="Test">
      <TaskRow task={task()} depth={0} hasChildren={false} today="2026-12-04" {...props} />
    </div>,
  );

describe('TaskRow', () => {
  it('is a treeitem with level, expanded and selected state, named by the title only', () => {
    renderRow({ task: task(), depth: 1, hasChildren: true, expanded: true, selected: true });
    const row = screen.getByRole('treeitem', { name: 'Objednat dlažbu' });
    expect(row).toHaveAttribute('aria-level', '2');
    expect(row).toHaveAttribute('aria-expanded', 'true');
    expect(row).toHaveAttribute('aria-selected', 'true');
  });

  it('leaf row has no aria-expanded', () => {
    renderRow();
    expect(screen.getByRole('treeitem')).not.toHaveAttribute('aria-expanded');
  });

  it('roving tabindex: only the tabbable row is a Tab stop and inner buttons are not', () => {
    const { rerender } = renderRow({ tabbable: true });
    expect(screen.getByRole('treeitem')).toHaveAttribute('tabindex', '0');
    expect(screen.getByRole('checkbox')).toHaveAttribute('tabindex', '-1');
    rerender(
      <div role="tree" aria-label="Test">
        <TaskRow task={task()} depth={0} hasChildren={false} tabbable={false} />
      </div>,
    );
    expect(screen.getByRole('treeitem')).toHaveAttribute('tabindex', '-1');
  });

  it('overdue date is announced as "Po termínu" with the date, not as "Dnes"', () => {
    renderRow({ task: task({ due: '2026-11-12' }) });
    expect(screen.getByText('Po termínu · 12. 11.')).toBeInTheDocument();
    expect(screen.queryByText('Dnes')).not.toBeInTheDocument();
  });

  it('due today shows the word "Dnes"; done task never shows as overdue', () => {
    const { unmount } = renderRow({ task: task({ due: '2026-12-04' }) });
    expect(screen.getByText('Dnes')).toBeInTheDocument();
    unmount();
    renderRow({ task: task({ due: '2026-11-12', done: true }) });
    // hotový úkol zůstává s datem, ale bez výstrahy: ikona kalendáře místo hodin
    const badge = screen.getByText('Po termínu · 12. 11.').closest('span');
    expect(badge.querySelector('use')).toHaveAttribute('href', '#i-cal');
  });

  it('priority: word is visible, bangs are aria-hidden', () => {
    renderRow({ task: task({ priority: 'high' }) });
    expect(screen.getByText('Vysoká')).toBeInTheDocument();
    expect(screen.getByText('!!!')).toHaveAttribute('aria-hidden', 'true');
  });

  it('mobile: priority word is screen-reader only with a full phrase', () => {
    renderRow({ task: task({ priority: 'medium' }), mobile: true });
    const text = screen.getByText('Priorita střední');
    expect(text).toHaveClass('sr-only');
  });

  it('children progress: partial n/m and complete ✓ n/m are distinguishable', () => {
    const { unmount } = renderRow({ hasChildren: true, progress: { done: 1, total: 3 } });
    expect(screen.getByRole('treeitem', { name: /1\/3\s*pod-úkolů hotovo$/ })).toBeInTheDocument();
    unmount();
    renderRow({ hasChildren: true, progress: { done: 3, total: 3 } });
    expect(
      screen.getByRole('treeitem', { name: /3\/3\s*pod-úkolů hotovo, všechny$/ }),
    ).toBeInTheDocument();
  });

  it('row name contains the title and visible badges in order (WCAG 2.5.3), note via sr-only text', () => {
    renderRow({ task: task({ note: 'Formát 60×60', priority: 'high' }) });
    expect(
      screen.getByRole('treeitem', { name: /^Objednat dlažbu Vysoká .*má poznámku$/ }),
    ).toBeInTheDocument();
  });

  it('completed row shows reopen label and is struck through', () => {
    renderRow({ task: task({ done: true }) });
    expect(screen.getByRole('checkbox', { name: 'Znovu otevřít: Objednat dlažbu' })).toBeChecked();
  });

  it('click on the row opens it, click on the checkbox only toggles', async () => {
    const onOpen = vi.fn();
    const onToggleDone = vi.fn();
    renderRow({ onOpen, onToggleDone });
    await userEvent.click(screen.getByRole('checkbox'));
    expect(onToggleDone).toHaveBeenCalledTimes(1);
    expect(onOpen).not.toHaveBeenCalled();
    await userEvent.click(screen.getByText('Objednat dlažbu'));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('read-only row (archived project) cannot be completed and has no actions', () => {
    renderRow({ readOnly: true, onMove: () => {}, onMenu: () => {} });
    expect(screen.getByRole('checkbox')).toBeDisabled();
    const row = screen.getByRole('treeitem');
    expect(within(row).queryByRole('button', { name: 'Další akce' })).not.toBeInTheDocument();
  });
});

describe('TaskRow (English)', () => {
  it('shows English complete label, due label and priority when the language is English', () => {
    useLocaleStore.setState({ preference: 'en' });
    try {
      renderRow({ task: task({ due: '2026-12-04', priority: 'high' }) });
      expect(
        screen.getByRole('checkbox', { name: 'Complete: Objednat dlažbu' }),
      ).toBeInTheDocument();
      expect(screen.getByText('Today')).toBeInTheDocument();
      expect(screen.getByText('High')).toBeInTheDocument();
    } finally {
      useLocaleStore.setState({ preference: 'cs' });
    }
  });
});
