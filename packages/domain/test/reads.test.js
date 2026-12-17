import { describe, expect, it } from 'vitest';
import {
  COMMANDS,
  SIBLING_FIELDS,
  ancestorIds,
  applyChanges,
  commandReads,
  createState,
  descendantIds,
  duplicateInput,
  executeCommand,
  parseInput,
  siblingsOf,
} from '../src/index.js';
import { LATER, NOW, World, id } from './fixtures.js';

/**
 * TS14: příkaz nad částí projektu (`commandReads`) musí dát stejný výsledek jako nad celým
 * projektem. `select` je referenční výběr části stavu; apps/api ho dělá dotazy do MongoDB
 * (`loadCommandState`, ověřuje `apps/api/test/command-state.test.js`).
 */
function select(full, reads) {
  const projects = [...full.projects.values()];
  const sections = reads.sections ? [...full.sections.values()] : [];
  const spec = reads.tasks;
  if (spec === 'all') return createState({ projects, sections, tasks: [...full.tasks.values()] });
  const tasks = new Map();
  if (spec) {
    const known = (list = []) => list.filter((taskId) => taskId && full.tasks.has(taskId));
    const take = (taskId) => tasks.set(taskId, full.tasks.get(taskId));
    [...known(spec.ids), ...known(spec.subtrees), ...known(spec.paths)].forEach(take);
    const named = createState({ projects, sections, tasks: [...tasks.values()] });
    for (const root of known(spec.subtrees)) descendantIds(full, root).forEach(take);
    for (const root of known(spec.paths)) ancestorIds(full, root).forEach(take);
    for (const task of full.tasks.values()) {
      if (spec.sections?.includes(task.sectionId)) take(task._id);
      if (spec.labels?.some((label) => task.labels?.includes(label))) take(task._id);
    }
    for (const group of spec.groups?.(named) ?? []) {
      for (const task of siblingsOf(full, group.sectionId, group.parentId)) {
        if (tasks.has(task._id)) continue;
        // Sourozenec jen s poli pro pořadí, jako ho načte server.
        tasks.set(task._id, Object.fromEntries(SIBLING_FIELDS.map((f) => [f, task[f]])));
      }
    }
  }
  return createState({ projects, sections, tasks: [...tasks.values()] });
}

const byId = (a, b) => (a._id < b._id ? -1 : 1);

/** Výsledek příkazu nezávislý na pořadí změn (pořadí v `bulkWrite` nehraje roli). */
function outcome(type, state, input) {
  try {
    const { changes } = executeCommand(type, state, input, LATER);
    return Object.fromEntries(
      Object.entries(changes).map(([c, change]) => [
        c,
        { upsert: [...change.upsert].sort(byId), remove: [...change.remove].sort() },
      ]),
    );
  } catch (error) {
    if (!error.code) throw error;
    return { error: error.code };
  }
}

/** Porovná výsledek nad celým stavem a nad částí; vrátí, zda příkaz něco změnil. */
function compare(state, type, input) {
  const full = outcome(type, state, input);
  let reads;
  try {
    reads = commandReads(type, parseInput(type, input));
  } catch (error) {
    expect(full).toEqual({ error: error.code });
    return false;
  }
  const partial = outcome(type, select(state, reads), input);
  expect(partial, `${type} ${JSON.stringify(input)}`).toEqual(full);
  return !full.error;
}

/**
 * Projekt Byt: Úkoly (T1 › T1a, T1b › T1b1 ✓; T2; T3 ✓), Backlog (B1 › B1a ✓; B2),
 * Hotovo = oddíl pro dokončené (B3 ✓ z Backlogu, H1 ✓), Staré (archivovaný, S1).
 * Projekt Chata: Úkoly (C1 › C1a). Projekt Archiv (archivovaný): Úkoly (Z1).
 */
function world() {
  const w = new World()
    .project('Byt', { sections: ['Backlog', 'Hotovo', 'Staré'] })
    .project('Chata')
    .project('Archiv');
  w.task('T1', 'Byt/Úkoly').task('T1a', 'Byt/Úkoly', 'T1').task('T1b', 'Byt/Úkoly', 'T1');
  w.task('T1b1', 'Byt/Úkoly', 'T1b').task('T2', 'Byt/Úkoly').task('T3', 'Byt/Úkoly');
  w.task('B1', 'Backlog').task('B1a', 'Backlog', 'B1').task('B2', 'Backlog').task('B3', 'Backlog');
  w.task('H1', 'Hotovo').task('S1', 'Staré');
  w.task('C1', 'Chata/Úkoly').task('C1a', 'Chata/Úkoly', 'C1').task('Z1', 'Archiv/Úkoly');
  w.run('project.doneSection', { id: id('Byt'), sectionId: id('Hotovo') });
  for (const title of ['T1b1', 'T3', 'B1a', 'B3', 'H1']) w.run('task.complete', { id: id(title) });
  w.run('section.archive', { id: id('Staré') });
  w.run('project.archive', { id: id('Archiv') });
  return w;
}

const unknown = id('neexistuje');

describe('TS14: příkaz nad částí projektu = příkaz nad celým projektem', () => {
  const w = world();
  const { state } = w;
  const tasks = [...state.tasks.keys(), unknown];
  const sections = [...state.sections.keys(), unknown];
  const projects = [...state.projects.keys(), unknown];

  it('svět má, co testy potřebují (oddíl pro dokončené, B3 přesunutý do Hotovo)', () => {
    expect(state.tasks.get(id('B3'))).toMatchObject({
      sectionId: id('Hotovo'),
      doneFromSectionId: id('Backlog'),
    });
  });

  it('všechny příkazy mají popis čtení', () => {
    const input = { deleted: { projects: [], sections: [], tasks: [] } };
    for (const type of Object.keys(COMMANDS)) expect(() => commandReads(type, input)).not.toThrow();
  });

  it('úkoly: založení, změna, dokončení, otevření, smazání', () => {
    let changed = 0;
    for (const sectionId of sections) {
      for (const parentId of [null, ...tasks]) {
        const first = siblingsOf(state, sectionId, parentId)[0]?._id;
        for (const afterId of [undefined, null, first]) {
          const input = { id: id('nový'), sectionId, parentId, afterId, title: 'Nový' };
          if (compare(state, 'task.create', input)) changed += 1;
        }
      }
    }
    for (const taskId of tasks) {
      if (compare(state, 'task.update', { id: taskId, title: 'Jiný', due: '2026-12-24' })) {
        changed += 1;
      }
      for (const type of ['task.complete', 'task.reopen', 'task.delete']) {
        if (compare(state, type, { id: taskId })) changed += 1;
      }
    }
    expect(changed).toBeGreaterThan(100);
  });

  it('přesun úkolu: každý úkol do každého oddílu pod každého rodiče', () => {
    let changed = 0;
    for (const taskId of tasks) {
      for (const sectionId of sections) {
        for (const parentId of [null, ...tasks]) {
          for (const afterId of [undefined, null]) {
            if (compare(state, 'task.move', { id: taskId, sectionId, parentId, afterId })) {
              changed += 1;
            }
          }
        }
      }
    }
    expect(changed).toBeGreaterThan(100);
  });

  it('N29 kopie úkolu: každý úkol, s chybějícím potomkem i s id, které už existuje', () => {
    let changed = 0;
    for (const taskId of tasks) {
      const input = duplicateInput(
        state,
        taskId,
        (() => {
          let n = 0;
          return () => id(`kopie ${taskId} ${n++}`);
        })(),
      );
      if (compare(state, 'task.duplicate', input)) changed += 1;
      const [, ...rest] = Object.keys(input.ids);
      if (rest.length) {
        compare(state, 'task.duplicate', { id: taskId, ids: { [taskId]: input.ids[taskId] } });
        compare(state, 'task.duplicate', { ...input, ids: { ...input.ids, [rest[0]]: id('T2') } });
      }
    }
    expect(changed).toBeGreaterThan(10);
  });

  it('F3 štítky: přejmenování, sloučení a smazání i v archivu', () => {
    const labeled = createState({
      projects: [...state.projects.values()],
      sections: [...state.sections.values()],
      tasks: [...state.tasks.values()].map((task, index) => ({
        ...task,
        labels: index % 3 === 0 ? ['a', 'b'] : index % 3 === 1 ? ['a'] : ['c'],
      })),
    });
    let changed = 0;
    for (const [name, newName] of [
      ['a', 'b'],
      ['a', 'nový'],
      ['c', 'a'],
      ['chybí', 'a'],
    ]) {
      if (compare(labeled, 'label.rename', { name, newName })) changed += 1;
    }
    for (const name of ['a', 'b', 'chybí']) {
      if (compare(labeled, 'label.delete', { name })) changed += 1;
    }
    expect(changed).toBe(7);
  });

  it('oddíly a projekty', () => {
    for (const sectionId of sections) {
      compare(state, 'section.rename', { id: sectionId, name: 'X' });
      compare(state, 'section.move', { id: sectionId, afterId: null });
      compare(state, 'section.collapse', { id: sectionId, collapsed: true });
      compare(state, 'section.archive', { id: sectionId });
      compare(state, 'section.restore', { id: sectionId });
      compare(state, 'section.delete', { id: sectionId });
    }
    for (const projectId of projects) {
      compare(state, 'section.create', { id: id('nový oddíl'), projectId, name: 'N' });
      compare(state, 'project.rename', { id: projectId, name: 'X' });
      compare(state, 'project.view', { id: projectId, view: 'board' });
      compare(state, 'project.move', { id: projectId, afterId: null });
      compare(state, 'project.archive', { id: projectId });
      compare(state, 'project.restore', { id: projectId });
      compare(state, 'project.delete', { id: projectId });
      for (const sectionId of [null, ...sections]) {
        compare(state, 'project.doneSection', { id: projectId, sectionId });
      }
    }
    compare(state, 'project.create', {
      id: id('nový projekt'),
      name: 'N',
      sections: [{ id: id('nový projekt/Úkoly'), name: 'Úkoly' }],
    });
  });

  it('obnovení z koše: úkol, jehož rodič se mezitím dokončil, přesunul nebo zmizel', () => {
    /** Smaže položku a vrátí vstup `trash.restore` (před-obraz) a svět po smazání. */
    const deleteItem = (type, itemId) => {
      const after = world();
      const before = after.state;
      const changes = after.run(type, Array.isArray(itemId) ? { ids: itemId } : { id: itemId });
      const pick = (c) => (changes[c]?.remove ?? []).map((docId) => before[c].get(docId));
      const deleted = {
        projects: pick('projects'),
        sections: pick('sections'),
        tasks: pick('tasks'),
      };
      return { after, input: { deleted } };
    };
    const cases = [];
    for (const [type, itemId] of [
      ['task.delete', id('T1')],
      ['task.delete', id('T1b')],
      ['task.delete', id('B1a')],
      ['section.delete', id('Backlog')],
      ['project.delete', id('Chata')],
      // F4: hromadné smazání (víc kořenů, i v různých oddílech).
      ['task.deleteMany', [id('T1b'), id('T2'), id('B1a')]],
    ]) {
      cases.push(deleteItem(type, itemId));
    }
    // Rodič mezitím dokončený (I4), přesunutý jinam, smazaný; oddíl archivovaný.
    const variants = [
      (v) => v.run('task.complete', { id: id('T1') }),
      (v) => v.run('task.move', { id: id('T1'), sectionId: id('Backlog'), parentId: null }),
      (v) => v.run('task.delete', { id: id('T1') }),
      (v) => v.run('section.archive', { id: id('Byt/Úkoly') }),
      (v) => v.run('task.delete', { id: id('B1') }),
    ];
    for (const variant of variants) {
      const item = deleteItem('task.delete', id('T1b'));
      variant(item.after);
      cases.push(item);
      const many = deleteItem('task.deleteMany', [id('T1a'), id('T1b'), id('T2')]);
      variant(many.after);
      cases.push(many);
    }
    let restored = 0;
    for (const { after, input } of cases) {
      if (compare(after.state, 'trash.restore', input)) restored += 1;
      // Podruhé (položka už existuje) TRASH_CONFLICT v obou případech.
      const again = applyChanges(
        after.state,
        executeCommand('trash.restore', after.state, input, NOW).changes,
      );
      compare(again, 'trash.restore', input);
    }
    expect(restored).toBe(cases.length);
  });

  it('F4 hromadné akce: výběr s potomky, hotovými, z více projektů, archivovaný i neexistující', () => {
    const selections = [
      ['T1', 'T1b'],
      ['T1b1', 'T2', 'T3'],
      ['T1a', 'B1'],
      ['B1', 'B1a', 'B2', 'B3'],
      ['B3', 'H1'],
      ['T2', 'C1'],
      ['S1'],
      ['Z1'],
      ['T1', 'T1a', 'T1b', 'T1b1', 'T2', 'T3'],
    ].map((names) => names.map((name) => id(name)));
    selections.push([id('T2'), unknown]);
    let changed = 0;
    for (const ids of selections) {
      if (compare(state, 'task.completeMany', { ids, today: '2026-12-04' })) changed += 1;
      if (compare(state, 'task.updateMany', { ids, priority: 'high', due: '2026-12-24' })) {
        changed += 1;
      }
      if (compare(state, 'task.deleteMany', { ids })) changed += 1;
      for (const sectionId of sections) {
        if (compare(state, 'task.moveMany', { ids, sectionId })) changed += 1;
      }
    }
    expect(changed).toBeGreaterThan(30);
  });

  it('změna úkolu načte jen ten úkol, přidání pod rodiče jen rodiče, předky a sourozence', () => {
    const update = select(state, commandReads('task.update', { id: id('T2') }));
    expect([...update.tasks.keys()]).toEqual([id('T2')]);
    const create = select(
      state,
      commandReads('task.create', {
        id: id('nový'),
        sectionId: id('Byt/Úkoly'),
        parentId: id('T1b'),
      }),
    );
    expect([...create.tasks.keys()].sort()).toEqual([id('T1'), id('T1b'), id('T1b1')].sort());
    expect(create.tasks.get(id('T1b1'))).not.toHaveProperty('title');
  });
});
