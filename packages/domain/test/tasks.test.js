import { describe, expect, it } from 'vitest';
import {
  DomainError,
  childProgress,
  descendantIds,
  executeCommand,
  siblingsOf,
} from '../src/index.js';
import { LATER, World, id } from './fixtures.js';

/** Názvy úkolů v pořadí sourozenců. */
const titles = (world, sectionKey, parentTitle = null) =>
  siblingsOf(world.state, id(sectionKey), parentTitle ? id(parentTitle) : null).map((t) => t.title);

const expectCode = (fn, code) => {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(DomainError);
    expect(error.code).toBe(code);
    return;
  }
  throw new Error(`expected DomainError ${code}`);
};

describe('task.create (UC-03, UC-04)', () => {
  it('appends to the end by default, `afterId: null` inserts at the start, an id inserts after it', () => {
    const w = new World().project('P');
    w.task('A', 'P/Úkoly').task('B', 'P/Úkoly');
    w.run('task.create', { id: id('Z'), sectionId: id('P/Úkoly'), afterId: null, title: 'Z' });
    w.run('task.create', { id: id('M'), sectionId: id('P/Úkoly'), afterId: id('A'), title: 'M' });
    expect(titles(w, 'P/Úkoly')).toEqual(['Z', 'A', 'M', 'B']);
  });

  it('trims the title and rejects an empty or multi-line one (I6)', () => {
    const w = new World().project('P');
    w.task('  Mléko  ', 'P/Úkoly');
    expect(w.get('  Mléko  ').title).toBe('Mléko');
    expectCode(() => w.task('   ', 'P/Úkoly'), 'VALIDATION');
    expectCode(() => w.task('a\nb', 'P/Úkoly'), 'VALIDATION');
  });

  it('fills defaults: priority none, no due date, empty note, open', () => {
    const w = new World().project('P').task('A', 'P/Úkoly');
    expect(w.get('A')).toMatchObject({
      priority: 'none',
      due: null,
      note: '',
      done: false,
      doneAt: null,
    });
    expect(w.get('A').projectId).toBe(id('P'));
  });

  it('rejects an invalid calendar date', () => {
    const w = new World().project('P');
    expectCode(() => w.task('A', 'P/Úkoly', null, { due: '2026-02-30' }), 'VALIDATION');
  });

  it('reopens done ancestors when a subtask is added under a done parent (I4 up)', () => {
    const w = new World().project('P').task('Root', 'P/Úkoly').task('Mid', 'P/Úkoly', 'Root');
    w.run('task.complete', { id: id('Root') });
    w.task('New', 'P/Úkoly', 'Mid');
    expect(w.get('Root').done).toBe(false);
    expect(w.get('Mid').done).toBe(false);
  });

  it('rejects a parent from a different section (I3)', () => {
    const w = new World().project('P', { sections: ['Later'] }).task('A', 'P/Úkoly');
    expectCode(() => w.task('B', 'Later', 'A'), 'VALIDATION');
  });

  it('refuses writes to an archived project (I5)', () => {
    const w = new World().project('P');
    w.run('project.archive', { id: id('P') });
    expectCode(() => w.task('A', 'P/Úkoly'), 'PROJECT_ARCHIVED');
  });
});

describe('task.complete / task.reopen (UC-05, UC-06, I4)', () => {
  const tree = () =>
    new World()
      .project('P')
      .task('Root', 'P/Úkoly')
      .task('Child 1', 'P/Úkoly', 'Root')
      .task('Child 2', 'P/Úkoly', 'Root')
      .task('Grandchild', 'P/Úkoly', 'Child 1');

  it('completing a parent completes every open descendant and keeps ranks', () => {
    const w = tree();
    const rankBefore = w.get('Root').rank;
    const changes = w.run('task.complete', { id: id('Root') });
    expect(changes.tasks.upsert).toHaveLength(4);
    for (const t of ['Root', 'Child 1', 'Child 2', 'Grandchild']) expect(w.get(t).done).toBe(true);
    expect(w.get('Root').doneAt).toBe('2026-12-04T10:00:00.000Z');
    expect(w.get('Root').rank).toBe(rankBefore);
  });

  it('does not touch descendants that were already done (their doneAt stays)', () => {
    const w = tree();
    w.run('task.complete', { id: id('Child 2') });
    const changes = w.run('task.complete', { id: id('Root') }, LATER);
    expect(changes.tasks.upsert.map((t) => t.title).sort()).toEqual([
      'Child 1',
      'Grandchild',
      'Root',
    ]);
    expect(w.get('Child 2').doneAt).toBe('2026-12-04T10:00:00.000Z');
  });

  it('completing all children leaves the parent open (vision: ✓ 3/3, user closes it)', () => {
    const w = tree();
    w.run('task.complete', { id: id('Child 1') });
    w.run('task.complete', { id: id('Child 2') });
    expect(w.get('Root').done).toBe(false);
    expect(childProgress(w.state, id('Root'))).toEqual({ done: 2, total: 2 });
  });

  it('reopening a subtask reopens all done ancestors, siblings stay done', () => {
    const w = tree();
    w.run('task.complete', { id: id('Root') });
    w.run('task.reopen', { id: id('Grandchild') });
    expect(w.get('Grandchild').done).toBe(false);
    expect(w.get('Child 1').done).toBe(false);
    expect(w.get('Root').done).toBe(false);
    expect(w.get('Child 2').done).toBe(true);
  });

  it('reopening a parent leaves its children done', () => {
    const w = tree();
    w.run('task.complete', { id: id('Root') });
    w.run('task.reopen', { id: id('Root') });
    expect(w.get('Root').done).toBe(false);
    expect(w.get('Child 1').done).toBe(true);
  });
});

describe('task.move (UC-07)', () => {
  const world = () =>
    new World()
      .project('P', { sections: ['Backlog'] })
      .task('A', 'P/Úkoly')
      .task('B', 'P/Úkoly')
      .task('C', 'P/Úkoly')
      .task('A1', 'P/Úkoly', 'A')
      .task('A1x', 'P/Úkoly', 'A1');

  it('reorders among siblings by changing only the moved task', () => {
    const w = world();
    const changes = w.run('task.move', {
      id: id('C'),
      sectionId: id('P/Úkoly'),
      parentId: null,
      afterId: null,
    });
    expect(changes.tasks.upsert).toHaveLength(1);
    expect(titles(w, 'P/Úkoly')).toEqual(['C', 'A', 'B']);
  });

  it('moves the whole subtree to another section and rewrites sectionId of descendants (I2)', () => {
    const w = world();
    w.run('task.move', { id: id('A'), sectionId: id('Backlog'), parentId: null });
    for (const t of ['A', 'A1', 'A1x']) expect(w.get(t).sectionId).toBe(id('Backlog'));
    expect(titles(w, 'Backlog')).toEqual(['A']);
    expect(titles(w, 'P/Úkoly')).toEqual(['B', 'C']);
  });

  it('moves a subtree to another project and rewrites projectId (I2)', () => {
    const w = world().project('Q');
    w.run('task.move', { id: id('A'), sectionId: id('Q/Úkoly'), parentId: null });
    for (const t of ['A', 'A1', 'A1x']) expect(w.get(t).projectId).toBe(id('Q'));
  });

  it('refuses to move a task into itself or its own subtree (I3)', () => {
    const w = world();
    const move = (parent) => () =>
      w.run('task.move', { id: id('A'), sectionId: id('P/Úkoly'), parentId: id(parent) });
    expectCode(move('A'), 'MOVE_INTO_SELF');
    expectCode(move('A1x'), 'MOVE_INTO_SELF');
  });

  it('moving an open task under a done parent reopens the done ancestors (I4)', () => {
    const w = world();
    w.run('task.complete', { id: id('B') });
    w.run('task.move', { id: id('C'), sectionId: id('P/Úkoly'), parentId: id('B') });
    expect(w.get('B').done).toBe(false);
  });

  it('refuses to move into an archived project (I5 for the target)', () => {
    const w = world().project('Q');
    w.run('project.archive', { id: id('Q') });
    expectCode(
      () => w.run('task.move', { id: id('A'), sectionId: id('Q/Úkoly'), parentId: null }),
      'PROJECT_ARCHIVED',
    );
  });
});

describe('task.update / task.delete (UC-08, UC-09)', () => {
  it('changes only the fields that were sent', () => {
    const w = new World()
      .project('P')
      .task('A', 'P/Úkoly', null, { note: 'keep', priority: 'high' });
    w.run('task.update', { id: id('A'), due: '2026-12-24' });
    expect(w.get('A')).toMatchObject({
      due: '2026-12-24',
      note: 'keep',
      priority: 'high',
      title: 'A',
    });
  });

  it('allows clearing the due date with null', () => {
    const w = new World().project('P').task('A', 'P/Úkoly', null, { due: '2026-12-24' });
    w.run('task.update', { id: id('A'), due: null });
    expect(w.get('A').due).toBeNull();
  });

  it('rejects an update without any field', () => {
    const w = new World().project('P').task('A', 'P/Úkoly');
    expectCode(() => w.run('task.update', { id: id('A') }), 'VALIDATION');
  });

  it('deletes the whole subtree', () => {
    const w = new World()
      .project('P')
      .task('A', 'P/Úkoly')
      .task('A1', 'P/Úkoly', 'A')
      .task('B', 'P/Úkoly');
    const changes = w.run('task.delete', { id: id('A') });
    expect(changes.tasks.remove.sort()).toEqual([id('A'), id('A1')].sort());
    expect(w.state.tasks.size).toBe(1);
    expect(descendantIds(w.state, id('A'))).toEqual([]);
  });

  it('returns NOT_FOUND for an unknown task', () => {
    const w = new World().project('P');
    expectCode(
      () => executeCommand('task.complete', w.state, { id: id('nope') }, new Date()),
      'NOT_FOUND',
    );
  });
});
