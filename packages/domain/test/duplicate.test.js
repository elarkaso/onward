import { describe, expect, it } from 'vitest';
import {
  DomainError,
  applyChanges,
  childrenOf,
  duplicateInput,
  executeCommand,
  parseInput,
  siblingsOf,
} from '../src/index.js';
import { LATER, World, id } from './fixtures.js';

/** Nová id kopií: „kopie 0“, „kopie 1“… (deterministicky, aby šla porovnat). */
const counter = (prefix = 'kopie') => {
  let n = 0;
  return () => id(`${prefix} ${n++}`);
};

const titles = (state, sectionId, parentId = null) =>
  siblingsOf(state, sectionId, parentId).map((t) => t.title);

/**
 * Úkoly: A › (A1 ✓, A2 › A2a), B. Termín, priorita a poznámka na A a A2a.
 * Projekt má i oddíl Hotovo (oddíl pro dokončené) a archivovaný oddíl Staré.
 */
function world() {
  const w = new World().project('P', { sections: ['Staré'] });
  w.task('A', 'P/Úkoly', null, { priority: 'high', due: '2026-12-24', note: 'Pozor' });
  w.task('A1', 'P/Úkoly', 'A').task('A2', 'P/Úkoly', 'A');
  w.task('A2a', 'P/Úkoly', 'A2', { priority: 'low', note: 'Detail' });
  w.task('B', 'P/Úkoly').task('S1', 'Staré');
  w.run('task.complete', { id: id('A1') });
  w.run('section.archive', { id: id('Staré') });
  return w;
}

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

describe('task.duplicate (N29)', () => {
  it('copies the whole subtree right after the original with new ids, attributes and order', () => {
    const w = world();
    const input = duplicateInput(w.state, id('A'), counter());
    expect(Object.keys(input.ids).sort()).toEqual([id('A'), id('A1'), id('A2'), id('A2a')].sort());
    const changes = w.run('task.duplicate', input, LATER);

    // Jen nové dokumenty: originály zůstanou beze změny.
    expect(changes.tasks.remove).toEqual([]);
    expect(changes.tasks.upsert.map((t) => t._id).sort()).toEqual(Object.values(input.ids).sort());
    expect(Object.values(input.ids)).not.toContain(id('A'));

    const section = id('P/Úkoly');
    expect(titles(w.state, section)).toEqual(['A', 'A', 'B']);
    const copy = w.state.tasks.get(input.ids[id('A')]);
    expect(copy).toMatchObject({
      title: 'A',
      priority: 'high',
      due: '2026-12-24',
      note: 'Pozor',
      parentId: null,
      sectionId: section,
      projectId: id('P'),
      done: false,
      doneAt: null,
      createdAt: LATER.toISOString(),
    });
    expect(childrenOf(w.state, copy._id).map((t) => t.title)).toEqual(['A1', 'A2']);
    const copyA2 = w.state.tasks.get(input.ids[id('A2')]);
    expect(childrenOf(w.state, copyA2._id).map((t) => [t.title, t.priority, t.note])).toEqual([
      ['A2a', 'low', 'Detail'],
    ]);
  });

  it('every copy is open even when the original or its subtasks are done', () => {
    const w = world();
    w.run('task.complete', { id: id('A') });
    const input = duplicateInput(w.state, id('A'), counter());
    const changes = w.run('task.duplicate', input, LATER);
    for (const task of changes.tasks.upsert) {
      expect(task).toMatchObject({ done: false, doneAt: null });
      expect(task).not.toHaveProperty('doneFromSectionId');
    }
    expect(w.get('A').done).toBe(true);
  });

  it('a subtask is copied under the same parent, right after itself; a done parent reopens (I4)', () => {
    const w = world();
    const input = duplicateInput(w.state, id('A2'), counter());
    w.run('task.duplicate', input, LATER);
    expect(childrenOf(w.state, id('A')).map((t) => t.title)).toEqual(['A1', 'A2', 'A2']);

    w.run('task.complete', { id: id('A') });
    w.run('task.duplicate', duplicateInput(w.state, id('A1'), counter('druhá')), LATER);
    expect(w.get('A').done).toBe(false);
  });

  it('undo = delete the copies and restore what the command changed (before-image)', () => {
    const w = world();
    w.run('task.complete', { id: id('A') });
    const before = w.state;
    const { changes } = executeCommand(
      'task.duplicate',
      before,
      duplicateInput(before, id('A1'), counter()),
      LATER,
    );
    // Před-obraz jako na serveru (`beforeImage`): nový dokument → smazat, změněný → vrátit.
    const undo = {
      tasks: {
        upsert: changes.tasks.upsert
          .filter((t) => before.tasks.has(t._id))
          .map((t) => before.tasks.get(t._id)),
        remove: changes.tasks.upsert.filter((t) => !before.tasks.has(t._id)).map((t) => t._id),
      },
    };
    expect(undo.tasks.upsert.map((t) => t.title)).toEqual(['A']);
    expect(applyChanges(applyChanges(before, changes), undo).tasks).toEqual(before.tasks);
  });

  it('skips a subtask the client did not know about (added on another device)', () => {
    const w = world();
    const input = duplicateInput(w.state, id('A'), counter());
    w.task('A3', 'P/Úkoly', 'A');
    const changes = w.run('task.duplicate', input, LATER);
    expect(changes.tasks.upsert).toHaveLength(4);
    expect(childrenOf(w.state, input.ids[id('A')]).map((t) => t.title)).toEqual(['A1', 'A2']);
  });

  it('is rejected in an archived project, an archived section and for an existing copy id', () => {
    const w = world();
    expectCode(
      () => w.run('task.duplicate', duplicateInput(w.state, id('S1'), counter())),
      'SECTION_ARCHIVED',
    );
    expectCode(
      () => w.run('task.duplicate', { id: id('A2'), ids: { [id('A2')]: id('B') } }),
      'VALIDATION',
    );
    w.run('project.archive', { id: id('P') });
    expectCode(
      () => w.run('task.duplicate', duplicateInput(w.state, id('B'), counter())),
      'PROJECT_ARCHIVED',
    );
  });

  it('input needs the id of the copy and unique ids', () => {
    expect(() => parseInput('task.duplicate', { id: id('A'), ids: {} })).toThrow(DomainError);
    expect(() =>
      parseInput('task.duplicate', { id: id('A'), ids: { [id('A')]: id('A') } }),
    ).toThrow(DomainError);
    expect(() =>
      parseInput('task.duplicate', {
        id: id('A'),
        ids: { [id('A')]: id('x'), [id('A1')]: id('x') },
      }),
    ).toThrow(DomainError);
  });
});
