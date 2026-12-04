import { createState } from '@onward/domain';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { useLocaleStore } from '../../i18n/index.js';
import { ViewOptionsMenu } from './ViewOptionsMenu.jsx';
import { sectionRows } from './model.js';
import { useViewPrefsStore } from './viewPrefs.js';

const task = (id, rank, fields = {}) => ({
  _id: id,
  title: id,
  sectionId: 's',
  parentId: null,
  rank,
  done: false,
  doneAt: null,
  priority: 'none',
  due: null,
  note: '',
  ...fields,
});

const state = createState({
  sections: [{ _id: 's', projectId: 'p', name: 'Backlog', rank: 'a0' }],
  tasks: [
    task('Bez termínu', 'a0', { priority: 'high' }),
    task('Pozdě', 'a1', { due: '2026-12-20' }),
    task('Brzy', 'a2', { due: '2026-12-05', priority: 'low' }),
    task('Hotový', 'a3', { done: true, doneAt: '2026-12-01T10:00:00.000Z' }),
    task('Dítě hotové', 'a0', {
      parentId: 'Pozdě',
      done: true,
      doneAt: '2026-12-01T10:00:00.000Z',
    }),
    task('Dítě otevřené', 'a1', { parentId: 'Pozdě' }),
  ],
});

const view = (options) =>
  sectionRows(state, 's', {
    expanded: new Set(['Pozdě']),
    lingering: new Set(),
    ...options,
  });
const titles = (rows) => rows.map((row) => row.task.title);

describe('sectionRows: řazení a skrytí dokončených (N9)', () => {
  it('ručně = pořadí podle rank, dokončené ve vlastní skupině', () => {
    const rows = view();
    expect(titles(rows.open)).toEqual([
      'Bez termínu',
      'Pozdě',
      'Dítě hotové',
      'Dítě otevřené',
      'Brzy',
    ]);
    expect(titles(rows.done)).toEqual(['Hotový']);
  });

  it('podle termínu a podle priority řadí sourozence na každé úrovni', () => {
    expect(titles(view({ sort: 'due' }).open)).toEqual([
      'Brzy',
      'Pozdě',
      'Dítě hotové',
      'Dítě otevřené',
      'Bez termínu',
    ]);
    expect(titles(view({ sort: 'priority' }).open)).toEqual([
      'Bez termínu',
      'Brzy',
      'Pozdě',
      'Dítě hotové',
      'Dítě otevřené',
    ]);
  });

  it('skrytí dokončených schová skupinu i hotové pod-úkoly a spočítá je', () => {
    const rows = view({ hideDone: true });
    expect(titles(rows.open)).toEqual(['Bez termínu', 'Pozdě', 'Dítě otevřené', 'Brzy']);
    expect(rows.done).toEqual([]);
    expect(rows.hiddenDoneCount).toBe(2);
    // průběh rodiče dál počítá se všemi dětmi
    expect(rows.open[1].progress).toEqual({ done: 1, total: 2 });
  });

  it('právě dokončený („dohasínající“) úkol zůstane vidět', () => {
    const rows = view({ hideDone: true, lingering: new Set(['Hotový']) });
    expect(titles(rows.open)).toContain('Hotový');
    expect(rows.hiddenDoneCount).toBe(1);
  });
});

describe('ViewOptionsMenu', () => {
  afterEach(() => {
    useViewPrefsStore.setState({ byProject: {} });
    useLocaleStore.setState({ preference: 'cs' });
  });

  it('volba řazení a skrytí se uloží pro projekt a tlačítko ukáže stav textem', async () => {
    render(<ViewOptionsMenu projectId="p1" />);
    await userEvent.click(screen.getByRole('button', { name: 'Zobrazení projektu: Ručně' }));
    const menu = screen.getByRole('menu');
    expect(within(menu).getByRole('menuitemradio', { name: /Ručně/ })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await userEvent.click(within(menu).getByRole('menuitemradio', { name: /Podle termínu/ }));
    expect(useViewPrefsStore.getState().byProject.p1).toEqual({ sort: 'due' });

    await userEvent.click(screen.getByRole('button', { name: /Zobrazení projektu/ }));
    await userEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Skrýt dokončené' }));
    expect(useViewPrefsStore.getState().byProject.p1).toEqual({ sort: 'due', hideDone: true });
    // zaškrtávací položka menu nezavře (jde přepnout víc věcí), Esc ano
    await userEvent.keyboard('{Escape}');
    expect(
      screen.getByRole('button', {
        name: 'Zobrazení projektu: Podle termínu, Skrýt dokončené',
      }),
    ).toHaveTextContent('Podle termínu · Skrýt dokončené');
    // jiný projekt má výchozí zobrazení
    render(<ViewOptionsMenu projectId="p2" />);
    expect(screen.getByRole('button', { name: 'Zobrazení projektu: Ručně' })).toBeInTheDocument();
  });

  it('anglicky', () => {
    useLocaleStore.setState({ preference: 'en' });
    render(<ViewOptionsMenu projectId="p1" />);
    expect(screen.getByRole('button', { name: 'Project view: Manually' })).toHaveTextContent(
      'View',
    );
  });
});
