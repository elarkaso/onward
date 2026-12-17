import { describe, expect, it } from 'vitest';
import {
  MAX_BULK_TASKS,
  applyChanges,
  describeDeleted,
  executeCommand,
  selectionRoots,
  topLevelOf,
} from '../src/index.js';
import { LATER, World, id } from './fixtures.js';

const titles = (list) => list.map((t) => t.title);
const ids = (...names) => names.map(id);
const expectCode = (fn, code) => expect(fn).toThrow(expect.objectContaining({ code }));

/**
 * Projekt Byt: Úkoly (A › A1 › A11; B; C ✓; D), Backlog (E), Hotovo = oddíl pro dokončené.
 * Projekt Chata: Úkoly (X).
 */
function world({ doneSection = true } = {}) {
  const w = new World().project('Byt', { sections: ['Backlog', 'Hotovo'] }).project('Chata');
  w.task('A', 'Byt/Úkoly').task('A1', 'Byt/Úkoly', 'A').task('A11', 'Byt/Úkoly', 'A1');
  w.task('B', 'Byt/Úkoly').task('C', 'Byt/Úkoly').task('D', 'Byt/Úkoly');
  w.task('E', 'Backlog').task('X', 'Chata/Úkoly');
  w.run('task.complete', { id: id('C') });
  if (doneSection) w.run('project.doneSection', { id: id('Byt'), sectionId: id('Hotovo') });
  return w;
}

describe('F4 selection', () => {
  it('roots keep the selection order and drop tasks with a selected ancestor', () => {
    const { state } = world();
    expect(selectionRoots(state, ids('A11', 'B', 'A', 'A1'))).toEqual(ids('B', 'A'));
    expect(selectionRoots(state, ids('A11', 'B'))).toEqual(ids('A11', 'B'));
  });

  it('rejects an empty, duplicate or too long selection and tasks of more projects', () => {
    const w = world();
    expectCode(() => w.run('task.completeMany', { ids: [] }), 'VALIDATION');
    expectCode(() => w.run('task.deleteMany', { ids: ids('B', 'B') }), 'VALIDATION');
    const many = Array.from({ length: MAX_BULK_TASKS + 1 }, (_, i) => id(`t${i}`));
    expectCode(() => w.run('task.deleteMany', { ids: many }), 'VALIDATION');
    expectCode(() => w.run('task.deleteMany', { ids: ids('B', 'X') }), 'VALIDATION');
    expectCode(() => w.run('task.deleteMany', { ids: ids('B', 'neexistuje') }), 'NOT_FOUND');
    expectCode(() => w.run('task.updateMany', { ids: ids('B') }), 'VALIDATION');
  });

  it('an archived project is read-only for every bulk action (I5)', () => {
    const w = world();
    w.run('project.archive', { id: id('Byt') });
    /** @type {Array<[string, object]>} */
    const cases = [
      ['task.completeMany', {}],
      ['task.updateMany', { priority: 'high' }],
      ['task.moveMany', { sectionId: id('Backlog') }],
      ['task.deleteMany', {}],
    ];
    for (const [type, extra] of cases) {
      expectCode(() => w.run(type, { ids: ids('B'), ...extra }), 'PROJECT_ARCHIVED');
    }
  });
});

describe('F4 task.completeMany', () => {
  it('completes each root with its subtree, skips done tasks, keeps order in the done section', () => {
    const w = world();
    const changes = w.run('task.completeMany', { ids: ids('A1', 'D', 'A', 'B', 'C') }, LATER);
    for (const name of ['A', 'A1', 'A11', 'B', 'D']) expect(w.get(name).done).toBe(true);
    // C už hotový byl: nezmění se ani nepřesune.
    expect(changes.tasks.upsert.map((t) => t._id)).not.toContain(id('C'));
    expect(titles(topLevelOf(w.state, id('Hotovo')))).toEqual(['D', 'A', 'B']);
    expect(w.get('A1')).toMatchObject({ sectionId: id('Hotovo'), parentId: id('A') });
  });

  it('a repeating task moves its due date and stays open (F2)', () => {
    const w = world();
    w.task('R', 'Byt/Úkoly', null, { due: '2026-12-04', repeat: { unit: 'day' } });
    w.run('task.completeMany', { ids: ids('R', 'B'), today: '2026-12-04' });
    expect(w.get('R')).toMatchObject({
      done: false,
      due: '2026-12-05',
      sectionId: id('Byt/Úkoly'),
    });
    expect(w.get('B').done).toBe(true);
  });
});

describe('F4 task.moveMany', () => {
  it('moves roots to the end of the section in selection order; subtasks become top level', () => {
    const w = world({ doneSection: false });
    w.run('task.moveMany', { ids: ids('D', 'A11', 'A', 'A1', 'E'), sectionId: id('Backlog') });
    // E už v Backlogu na nejvyšší úrovni je: zůstane na místě. A1 jde s A (I2).
    expect(titles(topLevelOf(w.state, id('Backlog')))).toEqual(['E', 'D', 'A']);
    expect(w.get('A1')).toMatchObject({ sectionId: id('Backlog'), parentId: id('A') });
    expect(w.get('A11')).toMatchObject({ sectionId: id('Backlog'), parentId: id('A1') });
  });

  it('moves into another project with subtrees, into the done section completes (N16)', () => {
    const w = world();
    w.run('task.moveMany', { ids: ids('A', 'B'), sectionId: id('Chata/Úkoly') });
    expect(titles(topLevelOf(w.state, id('Chata/Úkoly')))).toEqual(['X', 'A', 'B']);
    expect(w.get('A11')).toMatchObject({ projectId: id('Chata'), sectionId: id('Chata/Úkoly') });

    const v = world();
    v.run('task.moveMany', { ids: ids('B', 'D'), sectionId: id('Hotovo') });
    expect(v.get('B')).toMatchObject({ done: true, doneFromSectionId: id('Byt/Úkoly') });
    expect(v.get('D')).toMatchObject({ done: true, sectionId: id('Hotovo') });
  });

  it('rejects an archived target section and keeps everything else intact', () => {
    const w = world();
    w.run('section.archive', { id: id('Backlog') });
    expectCode(
      () => w.run('task.moveMany', { ids: ids('B'), sectionId: id('Backlog') }),
      'SECTION_ARCHIVED',
    );
  });
});

describe('F4 task.updateMany', () => {
  it('sets priority and due on every selected task, subtasks included; unchanged are skipped', () => {
    const w = world();
    w.run('task.update', { id: id('B'), priority: 'high' });
    const changes = w.run('task.updateMany', { ids: ids('A', 'A1', 'B'), priority: 'high' });
    expect(changes.tasks.upsert.map((t) => t._id).sort()).toEqual(ids('A', 'A1').sort());
    expect(w.get('A11').priority).toBe('none');
    w.run('task.updateMany', { ids: ids('A', 'B'), due: '2026-12-24', priority: 'low' });
    expect(w.get('A')).toMatchObject({ due: '2026-12-24', priority: 'low' });
  });

  it('removing the due date ends repetition (I11)', () => {
    const w = world();
    w.task('R', 'Byt/Úkoly', null, { due: '2026-12-04', repeat: { unit: 'day' } });
    w.run('task.updateMany', { ids: ids('R', 'B'), due: null });
    expect(w.get('R')).toMatchObject({ due: null, repeat: null });
  });
});

describe('F4 task.deleteMany and the trash', () => {
  /** Smaže výběr a vrátí vstup `trash.restore` z před-obrazu (jako server). */
  function deleteSelection(w, selection) {
    const before = w.state;
    const changes = w.run('task.deleteMany', { ids: selection });
    const deleted = {
      projects: [],
      sections: [],
      tasks: changes.tasks.remove.map((taskId) => before.tasks.get(taskId)),
    };
    return { deleted };
  }

  it('deletes subtrees as one trash item', () => {
    const w = world();
    const input = deleteSelection(w, ids('A1', 'B', 'D'));
    expect(w.get('A')).toBeDefined();
    expect(w.get('A11')).toBeUndefined();
    expect(describeDeleted(input.deleted)).toMatchObject({
      kind: 'tasks',
      title: 'A1',
      projectId: id('Byt'),
      sectionId: id('Byt/Úkoly'),
      counts: { sections: 0, tasks: 3, subtasks: 1 },
    });
  });

  it('restores every root to its place, or to the end of the first section in order', () => {
    const w = world();
    const input = deleteSelection(w, ids('A1', 'B', 'D'));
    const restored = applyChanges(
      w.state,
      executeCommand('trash.restore', w.state, input, LATER).changes,
    );
    expect(titles(topLevelOf(restored, id('Byt/Úkoly')))).toEqual(['A', 'B', 'C', 'D']);
    expect(restored.tasks.get(id('A1')).parentId).toBe(id('A'));

    // Oddíl mezitím archivovaný, rodič A smazaný: všechno na konec Backlogu za sebou.
    w.run('task.delete', { id: id('A') });
    w.run('section.archive', { id: id('Byt/Úkoly') });
    const moved = applyChanges(
      w.state,
      executeCommand('trash.restore', w.state, input, LATER).changes,
    );
    expect(titles(topLevelOf(moved, id('Backlog')))).toEqual(['E', 'A1', 'B', 'D']);
    expect(moved.tasks.get(id('A11'))).toMatchObject({
      sectionId: id('Backlog'),
      parentId: id('A1'),
    });
  });
});
