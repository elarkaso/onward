import { describe, expect, it } from 'vitest';
import {
  COMMAND_HTTP,
  LABEL_LIMITS,
  applyChanges,
  buildExport,
  createState,
  duplicateInput,
  executeCommand,
  materializePlan,
  normalizeLabel,
  parseCsv,
  planFromCsv,
  planFromJson,
  projectToCsv,
  splitLabels,
} from '../src/index.js';
import { LATER, World, id } from './fixtures.js';

const error = (fn) => {
  try {
    fn();
  } catch (caught) {
    return caught.code;
  }
  throw new Error('expected an error');
};

describe('F3: label names', () => {
  it('normalizes case, NFC and a leading @, and rejects anything that is not one word', () => {
    expect(normalizeLabel('  @Práce ')).toBe('práce');
    expect(normalizeLabel('PRA\u0301CE')).toBe('práce');
    expect(normalizeLabel('do-2027_q1')).toBe('do-2027_q1');
    for (const bad of ['', '@', 'dvě slova', 'a,b', 'a@b', 'x'.repeat(41), 42, null]) {
      expect(normalizeLabel(bad)).toBeNull();
    }
    expect(normalizeLabel('x'.repeat(40))).toBe('x'.repeat(40));
  });

  it('splitLabels takes whole @words only and keeps the rest of the text', () => {
    expect(splitLabels('Koupit @Nákup mléko @doma')).toEqual({
      text: 'Koupit mléko',
      labels: ['nákup', 'doma'],
      tokens: ['@Nákup', '@doma'],
    });
    expect(splitLabels('mail jan@firma.cz')).toEqual({
      text: 'mail jan@firma.cz',
      labels: [],
      tokens: [],
    });
  });
});

describe('F3: labels on tasks', () => {
  const world = () => new World().project('Byt').project('Chata');

  it('task.create and task.update normalize, sort and dedupe; an empty list removes the field', () => {
    const w = world().task('Mléko', 'Byt/Úkoly', null, { labels: ['Nákup', '@doma', 'nákup'] });
    expect(w.get('Mléko').labels).toEqual(['doma', 'nákup']);
    w.run('task.update', { id: id('Mléko'), labels: ['Zahrada'] });
    expect(w.get('Mléko').labels).toEqual(['zahrada']);
    w.run('task.update', { id: id('Mléko'), labels: [] });
    expect(w.get('Mléko')).not.toHaveProperty('labels');
    w.task('Bez', 'Byt/Úkoly');
    expect(w.get('Bez')).not.toHaveProperty('labels');
  });

  it('rejects an invalid label and more than the per-task limit', () => {
    const w = world().task('Mléko', 'Byt/Úkoly');
    const run = (labels) => () =>
      executeCommand('task.update', w.state, { id: id('Mléko'), labels }, LATER);
    expect(error(run(['dvě slova']))).toBe('VALIDATION');
    expect(error(run(Array.from({ length: LABEL_LIMITS.perTask + 1 }, (_, i) => `l${i}`)))).toBe(
      'VALIDATION',
    );
    expect(() =>
      run(Array.from({ length: LABEL_LIMITS.perTask }, (_, i) => `l${i}`))(),
    ).not.toThrow();
  });

  it('task.duplicate copies labels of the whole subtree', () => {
    const w = world()
      .task('Rodič', 'Byt/Úkoly', null, { labels: ['a'] })
      .task('Dítě', 'Byt/Úkoly', 'Rodič', { labels: ['b'] });
    let n = 0;
    const changes = w.run(
      'task.duplicate',
      duplicateInput(w.state, id('Rodič'), () => id(`kopie ${n++}`)),
    );
    expect(changes.tasks.upsert.map((task) => task.labels)).toEqual([['a'], ['b']]);
  });

  it('label.rename merges with an existing label and touches archived projects too', () => {
    const w = world()
      .task('A', 'Byt/Úkoly', null, { labels: ['práce', 'doma'] })
      .task('B', 'Chata/Úkoly', null, { labels: ['práce'] })
      .task('C', 'Chata/Úkoly', null, { labels: ['jiný'] });
    w.run('project.archive', { id: id('Chata') });
    const changes = w.run('label.rename', { name: 'Práce', newName: 'doma' }, LATER);
    expect(changes.tasks.upsert.map((task) => task._id).sort()).toEqual([id('A'), id('B')].sort());
    expect(w.get('A').labels).toEqual(['doma']);
    expect(w.get('B')).toMatchObject({ labels: ['doma'], updatedAt: LATER.toISOString() });
    expect(w.get('C').labels).toEqual(['jiný']);
    expect(error(() => w.run('label.rename', { name: 'doma', newName: '@Doma' }))).toBe(
      'VALIDATION',
    );
  });

  it('label.delete removes the label and the empty field', () => {
    const w = world()
      .task('A', 'Byt/Úkoly', null, { labels: ['x', 'y'] })
      .task('B', 'Byt/Úkoly', null, { labels: ['x'] });
    w.run('label.delete', { name: 'x' });
    expect(w.get('A').labels).toEqual(['y']);
    expect(w.get('B')).not.toHaveProperty('labels');
    expect(w.run('label.delete', { name: 'nic' })).toEqual({});
  });

  it('HTTP mapping puts the label into the path', () => {
    expect(COMMAND_HTTP['label.rename']({ name: 'nákup', newName: 'obchod' })).toEqual([
      'PATCH',
      '/api/labels/n%C3%A1kup',
      { newName: 'obchod' },
    ]);
    expect(COMMAND_HTTP['label.delete']({ name: 'a-b' })).toEqual(['DELETE', '/api/labels/a-b']);
  });
});

describe('F3: labels in export and import', () => {
  let counter = 0;
  const newId = () => `00000000-0000-4000-8000-${String((counter += 1)).padStart(12, '0')}`;
  const materialize = (plan) =>
    applyChanges(
      createState(),
      materializePlan(plan, { existingProjects: [], newId, now: LATER }).changes,
    );
  const titled = (state, title) => [...state.tasks.values()].find((task) => task.title === title);

  it('JSON keeps labels; invalid ones are dropped with a warning', () => {
    const w = new World()
      .project('Byt')
      .task('Mléko', 'Byt/Úkoly', null, { labels: ['nákup', 'doma'] });
    const exported = JSON.parse(
      JSON.stringify(
        buildExport(
          {
            projects: [...w.state.projects.values()],
            sections: [...w.state.sections.values()],
            tasks: [...w.state.tasks.values()],
          },
          LATER,
        ),
      ),
    );
    exported.tasks.push({
      ...exported.tasks[0],
      _id: 'jiný',
      title: 'Chleba',
      labels: ['ok', 'dvě slova', 7],
    });
    const { plan, warnings } = planFromJson(exported);
    const state = materialize(plan);
    expect(titled(state, 'Mléko').labels).toEqual(['doma', 'nákup']);
    expect(titled(state, 'Chleba').labels).toEqual(['ok']);
    expect(warnings.filter((w) => w.code === 'LABEL_IGNORED')).toHaveLength(2);
  });

  it('CSV export writes labels Todoist-style into CONTENT and import reads them back', () => {
    const w = new World()
      .project('Byt')
      .task('Mléko', 'Byt/Úkoly', null, { labels: ['nákup', 'doma'] })
      .task('@kolega', 'Byt/Úkoly');
    const csv = projectToCsv(w.state, id('Byt'));
    expect(parseCsv(csv)[2][1]).toBe('Mléko @doma @nákup');
    const { plan, warnings } = planFromCsv(csv, { projectName: 'Kopie' });
    const state = materialize(plan);
    expect(warnings).toEqual([]);
    expect(titled(state, 'Mléko').labels).toEqual(['doma', 'nákup']);
    expect(titled(state, '@kolega')).not.toHaveProperty('labels');
  });

  it('Todoist CSV: @labels in CONTENT and a LABELS column, a long title keeps its labels', () => {
    const long = 'x'.repeat(500);
    const csv = [
      'TYPE,CONTENT,PRIORITY,INDENT,LABELS',
      'task,Koupit mléko @Nákup @doma,4,1,',
      `task,${long} @dlouhý,4,1,`,
      'task,Zavolat,4,1,"práce, telefon; bad!"',
    ].join('\n');
    const { plan, warnings } = planFromCsv(csv, { projectName: 'Todoist' });
    const state = materialize(plan);
    expect(titled(state, 'Koupit mléko').labels).toEqual(['doma', 'nákup']);
    expect(titled(state, long).labels).toEqual(['dlouhý']);
    expect(titled(state, 'Zavolat').labels).toEqual(['práce', 'telefon']);
    expect(warnings).toEqual([{ code: 'LABEL_IGNORED', line: 4 }]);
  });
});
