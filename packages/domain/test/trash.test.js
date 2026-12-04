import { describe, expect, it } from 'vitest';
import { applyChanges, describeDeleted, executeCommand, siblingsOf } from '../src/index.js';
import { LATER, World, id } from './fixtures.js';

/** Smaže položku a vrátí smazané dokumenty (to, co si server uloží do koše). */
function deleteAndCapture(w, type, input) {
  const before = w.state;
  const changes = w.run(type, input);
  const pick = (name) => (changes[name]?.remove ?? []).map((docId) => before[name].get(docId));
  return { projects: pick('projects'), sections: pick('sections'), tasks: pick('tasks') };
}

const restore = (w, deleted) => {
  const { changes } = executeCommand('trash.restore', w.state, { deleted }, LATER);
  w.state = applyChanges(w.state, changes);
  return changes;
};

const titles = (w, section, parent = null) =>
  siblingsOf(w.state, id(section), parent ? id(parent) : null).map((t) => t.title);

const expectCode = (fn, code) => expect(fn).toThrow(expect.objectContaining({ code }));

describe('describeDeleted', () => {
  it('names the deleted root and counts what goes with it', () => {
    const w = new World().project('P', { sections: ['Backlog'] });
    w.task('A', 'Backlog').task('A1', 'Backlog', 'A').task('A2', 'Backlog', 'A');
    expect(describeDeleted(deleteAndCapture(w, 'task.delete', { id: id('A') }))).toMatchObject({
      kind: 'task',
      title: 'A',
      counts: { tasks: 1, subtasks: 2 },
    });
    const w2 = new World().project('P', { sections: ['Backlog'] });
    w2.task('A', 'Backlog').task('A1', 'Backlog', 'A');
    expect(
      describeDeleted(deleteAndCapture(w2, 'section.delete', { id: id('Backlog') })),
    ).toMatchObject({
      kind: 'section',
      title: 'Backlog',
      counts: { sections: 1, tasks: 1, subtasks: 1 },
    });
  });
});

describe('trash.restore', () => {
  it('returns a deleted subtree to its original place', () => {
    const w = new World().project('P');
    w.task('A', 'P/Úkoly').task('B', 'P/Úkoly').task('C', 'P/Úkoly').task('B1', 'P/Úkoly', 'B');
    const deleted = deleteAndCapture(w, 'task.delete', { id: id('B') });
    restore(w, deleted);
    expect(titles(w, 'P/Úkoly')).toEqual(['A', 'B', 'C']);
    expect(titles(w, 'P/Úkoly', 'B')).toEqual(['B1']);
    expect(w.get('B').updatedAt).toBe(LATER.toISOString());
  });

  it('puts the task at the top level when its parent is gone meanwhile (I2, I3)', () => {
    const w = new World().project('P');
    w.task('Rodič', 'P/Úkoly').task('Dítě', 'P/Úkoly', 'Rodič').task('Jiný', 'P/Úkoly');
    const deleted = deleteAndCapture(w, 'task.delete', { id: id('Dítě') });
    w.run('task.delete', { id: id('Rodič') });
    restore(w, deleted);
    expect(w.get('Dítě').parentId).toBeNull();
    expect(titles(w, 'P/Úkoly')).toEqual(['Jiný', 'Dítě']);
  });

  it('moves the subtree to the first section when its section was deleted', () => {
    const w = new World().project('P', { sections: ['Backlog'] });
    w.task('A', 'Backlog').task('A1', 'Backlog', 'A');
    const deleted = deleteAndCapture(w, 'task.delete', { id: id('A') });
    w.run('section.delete', { id: id('Backlog') });
    restore(w, deleted);
    expect(w.get('A').sectionId).toBe(id('P/Úkoly'));
    expect(w.get('A1').sectionId).toBe(id('P/Úkoly'));
  });

  it('reopens done ancestors when an open task comes back under them (I4)', () => {
    const w = new World().project('P').task('Rodič', 'P/Úkoly').task('Dítě', 'P/Úkoly', 'Rodič');
    const deleted = deleteAndCapture(w, 'task.delete', { id: id('Dítě') });
    w.run('task.complete', { id: id('Rodič') });
    restore(w, deleted);
    expect(w.get('Rodič').done).toBe(false);
  });

  it('restores a whole project with its sections, tasks and archive status', () => {
    const w = new World().project('P', { sections: ['Backlog'] });
    w.task('A', 'Backlog');
    w.run('project.archive', { id: id('P') });
    const deleted = deleteAndCapture(w, 'project.delete', { id: id('P') });
    expect(w.state.projects.size).toBe(0);
    restore(w, deleted);
    expect(w.state.projects.get(id('P')).status).toBe('archived');
    expect(w.state.sections.size).toBe(2);
    expect(w.get('A')).toBeDefined();
  });

  it('refuses when the project is gone, archived, or the item is already back', () => {
    const w = new World().project('P').task('A', 'P/Úkoly');
    const deleted = deleteAndCapture(w, 'task.delete', { id: id('A') });

    w.run('project.archive', { id: id('P') });
    expectCode(() => restore(w, deleted), 'PROJECT_ARCHIVED');
    w.run('project.restore', { id: id('P') });

    restore(w, deleted);
    expectCode(() => restore(w, deleted), 'TRASH_CONFLICT');

    const other = new World().project('Q');
    expectCode(() => restore(other, deleted), 'TRASH_TARGET_MISSING');
  });
});
