import { describe, expect, it } from 'vitest';
import {
  applyChanges,
  createState,
  deleteCounts,
  dueKind,
  sortTasks,
  indentTarget,
  outdentTarget,
  projectDrop,
  projectProgress,
  rankAfter,
  sectionOpenCount,
  siblingsOf,
  splitTopLevel,
  stepListTarget,
  stepTarget,
  visibleRows,
} from '../src/index.js';
import { LATER, World, id } from './fixtures.js';

const titles = (w, section, parent = null) =>
  siblingsOf(w.state, id(section), parent ? id(parent) : null).map((t) => t.title);

describe('rankAfter', () => {
  it('produces keys that sort between neighbours', () => {
    const a = rankAfter([], undefined);
    const c = rankAfter([{ _id: '1', rank: a }], undefined);
    const b = rankAfter(
      [
        { _id: '1', rank: a },
        { _id: '2', rank: c },
      ],
      '1',
    );
    expect(a < b && b < c).toBe(true);
  });

  it('survives duplicate keys created by two devices (no exception, lands after the duplicates)', () => {
    const siblings = [
      { _id: '1', rank: 'a0' },
      { _id: '2', rank: 'a0' },
      { _id: '3', rank: 'a1' },
    ];
    const key = rankAfter(siblings, '1');
    expect(key > 'a0' && key < 'a1').toBe(true);
  });

  it('falls back to the end when afterId no longer exists', () => {
    expect(rankAfter([{ _id: '1', rank: 'a0' }], 'gone') > 'a0').toBe(true);
  });
});

describe('counting rules (vision 3.2)', () => {
  const world = () => {
    const w = new World().project('P', { sections: ['Backlog'] });
    w.task('A', 'P/Úkoly')
      .task('A1', 'P/Úkoly', 'A')
      .task('A2', 'P/Úkoly', 'A')
      .task('B', 'P/Úkoly');
    w.task('C', 'Backlog');
    w.run('task.complete', { id: id('B') });
    return w;
  };

  it('section and project counts use open top-level tasks only', () => {
    const w = world();
    expect(sectionOpenCount(w.state, id('P/Úkoly'))).toBe(1);
    expect(projectProgress(w.state, id('P'))).toEqual({ open: 2, done: 1, total: 3 });
  });

  it('done top-level tasks are split off, newest first', () => {
    const w = world();
    w.run('task.complete', { id: id('A') }, LATER);
    expect(splitTopLevel(w.state, id('P/Úkoly')).done.map((t) => t.title)).toEqual(['A', 'B']);
  });

  it('D2 counts tasks and subtasks', () => {
    const w = world();
    expect(deleteCounts(w.state, { sectionId: id('P/Úkoly') })).toEqual({
      sections: 0,
      tasks: 2,
      subtasks: 2,
    });
    expect(deleteCounts(w.state, { projectId: id('P') })).toMatchObject({ sections: 2, tasks: 3 });
    expect(deleteCounts(w.state, { taskId: id('A') })).toMatchObject({ tasks: 1, subtasks: 2 });
  });

  it('visibleRows walks expanded children and appends done tasks only when shown', () => {
    const w = world();
    const rows = (expanded, showDone) =>
      visibleRows(w.state, id('P/Úkoly'), { expanded: new Set(expanded), showDone }).map(
        (r) => `${'-'.repeat(r.depth)}${r.task.title}`,
      );
    expect(rows([], false)).toEqual(['A']);
    expect(rows([id('A')], true)).toEqual(['A', '-A1', '-A2', 'B']);
  });
});

describe('move targets', () => {
  const world = () =>
    new World()
      .project('P', { sections: ['Backlog'] })
      .task('A', 'P/Úkoly')
      .task('B', 'P/Úkoly')
      .task('C', 'P/Úkoly')
      .task('X', 'Backlog');

  const apply = (w, target) => w.run('task.move', target);

  it('Ctrl+] indents under the previous sibling as its last child; first task cannot indent', () => {
    const w = world();
    expect(indentTarget(w.state, id('A'))).toBeNull();
    apply(w, indentTarget(w.state, id('B')));
    expect(titles(w, 'P/Úkoly')).toEqual(['A', 'C']);
    expect(titles(w, 'P/Úkoly', 'A')).toEqual(['B']);
  });

  it('Ctrl+[ outdents right after the former parent', () => {
    const w = world();
    apply(w, indentTarget(w.state, id('B')));
    apply(w, outdentTarget(w.state, id('B')));
    expect(titles(w, 'P/Úkoly')).toEqual(['A', 'B', 'C']);
    expect(outdentTarget(w.state, id('A'))).toBeNull();
  });

  it('Alt+↑/↓ swaps with neighbours and crosses section boundaries for top-level tasks', () => {
    const w = world();
    apply(w, stepTarget(w.state, id('C'), 'up'));
    expect(titles(w, 'P/Úkoly')).toEqual(['A', 'C', 'B']);
    apply(w, stepTarget(w.state, id('A'), 'down'));
    expect(titles(w, 'P/Úkoly')).toEqual(['C', 'A', 'B']);
    apply(w, stepTarget(w.state, id('B'), 'down'));
    expect(titles(w, 'Backlog')).toEqual(['B', 'X']);
    apply(w, stepTarget(w.state, id('B'), 'up'));
    expect(titles(w, 'P/Úkoly')).toEqual(['C', 'A', 'B']);
    expect(stepTarget(w.state, id('C'), 'up')).toBeNull();
  });

  describe('projectDrop (N13: drag with horizontal offset)', () => {
    // A (0) › B (1), C (0); řádky bez taženého úkolu
    const nested = () => {
      const w = world();
      apply(w, indentTarget(w.state, id('B')));
      return w;
    };
    const row = (name, depth) => ({ id: id(name), depth });
    const drop = (w, task, rows, index, depth, section = 'P/Úkoly') =>
      projectDrop(w.state, { taskId: id(task), sectionId: id(section), rows, index, depth });

    it('the offset picks the depth between the neighbours: sibling, child, grandchild', () => {
      const rows = [row('A', 0), row('B', 1)];
      // bez posunu na stejném místě = nic se nemění
      expect(drop(nested(), 'C', rows, 2, 0)).toEqual({ depth: 0, target: null });

      let w = nested();
      const asChild = drop(w, 'C', rows, 2, 1);
      expect(asChild.depth).toBe(1);
      apply(w, asChild.target);
      expect(titles(w, 'P/Úkoly', 'A')).toEqual(['B', 'C']);

      w = nested();
      const asGrandchild = drop(w, 'C', rows, 2, 2);
      apply(w, asGrandchild.target);
      expect(titles(w, 'P/Úkoly', 'B')).toEqual(['C']);
    });

    it('clamps: at most one level below the row above, at least the depth of the row below', () => {
      const w = nested();
      expect(drop(w, 'C', [row('A', 0), row('B', 1)], 2, 7).depth).toBe(2);
      // mezi A a jeho dítětem B: jen jako první dítě A, i když táhne doleva
      const between = drop(w, 'C', [row('A', 0), row('B', 1)], 1, -3);
      expect(between.depth).toBe(1);
      apply(w, between.target);
      expect(titles(w, 'P/Úkoly', 'A')).toEqual(['C', 'B']);
    });

    it('top of the list is always top level; works across sections', () => {
      const w = nested();
      const target = drop(w, 'X', [row('A', 0), row('B', 1), row('C', 0)], 0, 3);
      expect(target.depth).toBe(0);
      apply(w, target.target);
      expect(titles(w, 'P/Úkoly')).toEqual(['X', 'A', 'C']);
      expect(titles(w, 'Backlog')).toEqual([]);
    });

    it('dragging left outdents a subtask behind its former parent', () => {
      const w = nested();
      const rows = [row('A', 0), row('C', 0)];
      expect(drop(w, 'B', rows, 1, 1).target).toBeNull(); // pořád první dítě A
      apply(w, drop(w, 'B', rows, 1, 0).target);
      expect(titles(w, 'P/Úkoly')).toEqual(['A', 'B', 'C']);
    });
  });

  it('stepListTarget moves sections/projects by one place', () => {
    const items = [
      { _id: 'a', rank: 'a0' },
      { _id: 'b', rank: 'a1' },
      { _id: 'c', rank: 'a2' },
    ];
    expect(stepListTarget(items, 'c', 'up')).toEqual({ id: 'c', afterId: 'a' });
    expect(stepListTarget(items, 'b', 'up')).toEqual({ id: 'b', afterId: null });
    expect(stepListTarget(items, 'a', 'down')).toEqual({ id: 'a', afterId: 'b' });
    expect(stepListTarget(items, 'c', 'down')).toBeNull();
  });
});

describe('dueKind', () => {
  const today = '2026-12-04'; // pátek
  it.each([
    ['2026-12-03', 'overdue'],
    ['2025-12-31', 'overdue'],
    ['2026-12-04', 'today'],
    ['2026-12-05', 'tomorrow'],
    ['2026-12-10', 'week'],
    ['2026-12-11', 'later'],
  ])('%s → %s', (due, kind) => {
    expect(dueKind(due, today)).toBe(kind);
  });

  it('is stable across a DST change (dates are calendar days, not timestamps)', () => {
    expect(dueKind('2027-03-29', '2027-03-28')).toBe('tomorrow');
  });
});

describe('sortTasks (N9)', () => {
  /** Úkol jen s poli, podle kterých se řadí (záměrně neúplný). */
  const task = (title, rank, priority, due) =>
    /** @type {import('../src/index.js').Task} */ (
      /** @type {unknown} */ ({ _id: title, title, rank, priority, due })
    );
  const list = [
    task('A', 'a0', 'none', null),
    task('B', 'a1', 'high', '2026-12-20'),
    task('C', 'a2', 'low', '2026-12-05'),
    task('D', 'a3', 'high', null),
    task('E', 'a4', 'none', '2026-12-05'),
  ];
  const titles = (sort) => sortTasks(list, sort).map((t) => t.title);

  it('manual keeps the rank order and returns the same list', () => {
    expect(sortTasks(list, 'manual')).toBe(list);
  });

  it('due: earliest first, without due date last, ties by priority then rank', () => {
    expect(titles('due')).toEqual(['C', 'E', 'B', 'D', 'A']);
  });

  it('priority: high first, ties by due date (none last) then rank', () => {
    expect(titles('priority')).toEqual(['B', 'D', 'C', 'E', 'A']);
  });

  it('does not mutate the input', () => {
    sortTasks(list, 'due');
    expect(list.map((t) => t.title)).toEqual(['A', 'B', 'C', 'D', 'E']);
  });
});

describe('applyChanges', () => {
  it('returns a new state and leaves the previous one untouched', () => {
    const partial = /** @type {import('../src/index.js').Task} */ (
      /** @type {unknown} */ ({ _id: '1', title: 'a' })
    );
    const before = createState({ tasks: [partial] });
    const after = applyChanges(before, {
      tasks: { upsert: [{ _id: '2', title: 'b' }], remove: ['1'] },
    });
    expect([...before.tasks.keys()]).toEqual(['1']);
    expect([...after.tasks.keys()]).toEqual(['2']);
    expect(after.projects).toBe(before.projects);
  });
});
