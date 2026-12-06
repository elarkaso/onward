import { describe, expect, it } from 'vitest';
import {
  COMMANDS,
  archivedSectionsOf,
  boardCards,
  buildExport,
  columnStepTarget,
  deleteCounts,
  materializePlan,
  planFromJson,
  projectFromTemplate,
  projectProgress,
  sectionsOf,
  topLevelOf,
} from '../src/index.js';
import { LATER, World, id } from './fixtures.js';

const names = (list) => list.map((d) => d.name);
const titles = (list) => list.map((t) => t.title);
const code = (c) => expect.objectContaining({ code: c });

/** Projekt K: Backlog · Týden · Hotovo, Hotovo = oddíl pro dokončené. */
function kanban() {
  const w = new World();
  w.run('project.create', {
    id: id('K'),
    name: 'K',
    sections: [
      { id: id('Backlog'), name: 'Backlog' },
      { id: id('Týden'), name: 'Týden' },
      { id: id('Hotovo'), name: 'Hotovo' },
    ],
    view: 'board',
    doneSectionId: id('Hotovo'),
  });
  return w;
}

describe('N15 project.create with sections and templates', () => {
  it('creates the sections in the given order with view and done section', () => {
    const w = kanban();
    expect(names(sectionsOf(w.state, id('K')))).toEqual(['Backlog', 'Týden', 'Hotovo']);
    expect(w.state.projects.get(id('K'))).toMatchObject({
      view: 'board',
      doneSectionId: id('Hotovo'),
    });
  });

  it('rejects no sections (I1), duplicate ids and a done section outside the project', () => {
    const w = new World();
    const base = { id: id('X'), name: 'X' };
    for (const input of [
      { ...base, sections: [] },
      {
        ...base,
        sections: [
          { id: id('a'), name: 'A' },
          { id: id('a'), name: 'B' },
        ],
      },
      { ...base, sections: [{ id: id('a'), name: 'A' }], doneSectionId: id('b') },
    ]) {
      expect(() => w.run('project.create', input)).toThrow(code('VALIDATION'));
    }
  });

  it.each([
    ['cs', 'empty', ['Úkoly'], 'list', null],
    ['en', 'empty', ['Tasks'], 'list', null],
    ['cs', 'kanban', ['Backlog', 'Tento týden', 'Hotovo'], 'board', 'Hotovo'],
    ['en', 'kanban', ['Backlog', 'This week', 'Done'], 'board', 'Done'],
  ])('template %s/%s', (locale, template, sectionNames, view, doneName) => {
    let n = 0;
    const input = projectFromTemplate(/** @type {'empty' | 'kanban'} */ (template), {
      id: id('T'),
      name: 'T',
      locale: /** @type {'cs' | 'en'} */ (locale),
      newId: () => id(`s${n++}`),
    });
    const w = new World();
    w.run('project.create', input);
    const sections = sectionsOf(w.state, id('T'));
    expect(names(sections)).toEqual(sectionNames);
    const project = w.state.projects.get(id('T'));
    expect(project.view).toBe(view);
    expect(project.doneSectionId && w.state.sections.get(project.doneSectionId).name).toBe(
      doneName ?? null,
    );
  });
});

describe('N14 board', () => {
  it('project.view is a preference: no operation, allowed in the archive', () => {
    const w = new World().project('P');
    expect(COMMANDS['project.view'].recordsOp).toBe(false);
    w.run('project.archive', { id: id('P') });
    w.run('project.view', { id: id('P'), view: 'board' });
    expect(w.state.projects.get(id('P')).view).toBe('board');
  });

  it('Alt+←/→ moves a card to the neighbouring column at the same height, or to its end', () => {
    const w = new World().project('P', { sections: ['B', 'C'] });
    w.task('a1', 'P/Úkoly').task('a2', 'P/Úkoly').task('a3', 'P/Úkoly');
    w.task('b1', 'B').task('b2', 'B');
    w.task('sub', 'P/Úkoly', 'a2');
    w.run('task.move', columnStepTarget(w.state, id('a2'), 'right'));
    expect(titles(topLevelOf(w.state, id('B')))).toEqual(['b1', 'a2', 'b2']);
    expect(w.get('sub').sectionId).toBe(id('B')); // I2: podstrom jde s kartou

    w.run('task.move', columnStepTarget(w.state, id('a3'), 'right')); // teď druhá → druhá
    expect(titles(topLevelOf(w.state, id('B')))).toEqual(['b1', 'a3', 'a2', 'b2']);
    w.run('task.move', columnStepTarget(w.state, id('b2'), 'left')); // čtvrtá → konec kratšího
    expect(titles(topLevelOf(w.state, id('P/Úkoly')))).toEqual(['a1', 'b2']);
    w.run('task.move', columnStepTarget(w.state, id('a1'), 'right'));
    expect(titles(topLevelOf(w.state, id('B')))[0]).toBe('a1');

    expect(columnStepTarget(w.state, id('b1'), 'right')).toMatchObject({
      sectionId: id('C'),
      afterId: null,
    });
    expect(columnStepTarget(w.state, id('a1'), 'left')).toMatchObject({ sectionId: id('P/Úkoly') });
    expect(columnStepTarget(w.state, id('sub'), 'left')).toBeNull(); // pod-úkol není karta
    w.run('task.move', columnStepTarget(w.state, id('b1'), 'right'));
    expect(columnStepTarget(w.state, id('b1'), 'right')).toBeNull(); // poslední sloupec
  });

  it('skips archived sections when stepping between columns', () => {
    const w = new World().project('P', { sections: ['B', 'C'] });
    w.task('a', 'P/Úkoly');
    w.run('section.archive', { id: id('B') });
    expect(columnStepTarget(w.state, id('a'), 'right')).toMatchObject({ sectionId: id('C') });
  });
});

describe('N16 done section', () => {
  it('completing a top-level task moves it with its subtree to the top of the done section', () => {
    const w = kanban();
    w.task('starý', 'Hotovo');
    w.run('task.complete', { id: id('starý') });
    w.task('karta', 'Týden').task('pod', 'Týden', 'karta');
    const changes = w.run('task.complete', { id: id('karta') }, LATER);
    expect(changes.tasks.upsert).toHaveLength(2); // jedna operace
    expect(w.get('karta')).toMatchObject({
      sectionId: id('Hotovo'),
      done: true,
      doneFromSectionId: id('Týden'),
    });
    expect(w.get('pod')).toMatchObject({ sectionId: id('Hotovo'), done: true }); // I2, I4
    expect(titles(boardCards(w.state, id('Hotovo')))).toEqual(['karta', 'starý']);
  });

  it('a subtask stays where it is; projects without a done section behave as before', () => {
    const w = kanban().task('karta', 'Týden').task('pod', 'Týden', 'karta');
    w.run('task.complete', { id: id('pod') });
    expect(w.get('pod').sectionId).toBe(id('Týden'));
    const plain = new World().project('P').task('t', 'P/Úkoly');
    plain.run('task.complete', { id: id('t') });
    expect(plain.get('t')).toMatchObject({ sectionId: id('P/Úkoly'), done: true });
  });

  it('reopening returns the task to the top of its original section, or the first other one', () => {
    const w = kanban().task('b', 'Backlog').task('karta', 'Týden').task('t2', 'Týden');
    w.task('pod', 'Týden', 'karta');
    w.run('task.complete', { id: id('karta') });
    w.run('task.reopen', { id: id('karta') });
    expect(w.get('karta')).toMatchObject({
      sectionId: id('Týden'),
      done: false,
      doneFromSectionId: null,
    });
    expect(titles(topLevelOf(w.state, id('Týden')))).toEqual(['karta', 't2']);
    expect(w.get('pod')).toMatchObject({ sectionId: id('Týden'), done: true }); // potomci zůstanou

    w.run('task.complete', { id: id('karta') });
    w.run('section.archive', { id: id('Týden') });
    w.run('task.reopen', { id: id('karta') });
    expect(w.get('karta').sectionId).toBe(id('Backlog'));
  });

  it('dragging into the done section completes the subtree, dragging out reopens', () => {
    const w = kanban().task('karta', 'Backlog').task('pod', 'Backlog', 'karta');
    w.run('task.move', { id: id('karta'), sectionId: id('Hotovo'), parentId: null });
    expect(w.get('karta')).toMatchObject({ done: true, doneFromSectionId: id('Backlog') });
    expect(w.get('pod').done).toBe(true);
    w.run('task.move', { id: id('karta'), sectionId: id('Týden'), parentId: null });
    expect(w.get('karta')).toMatchObject({
      sectionId: id('Týden'),
      done: false,
      doneFromSectionId: null,
    });
    expect(w.get('pod').done).toBe(true);
  });

  it('set and clear the done section; it must be an active section of the project', () => {
    const w = new World().project('P', { sections: ['Hotovo'] }).project('Q');
    w.run('project.doneSection', { id: id('P'), sectionId: id('Hotovo') });
    expect(w.state.projects.get(id('P')).doneSectionId).toBe(id('Hotovo'));
    expect(() => w.run('project.doneSection', { id: id('Q'), sectionId: id('Hotovo') })).toThrow(
      code('NOT_FOUND'),
    );
    w.run('project.doneSection', { id: id('P'), sectionId: null });
    expect(w.state.projects.get(id('P')).doneSectionId).toBeNull();
  });

  it.each(['section.delete', 'section.archive'])('%s of the done section clears it', (type) => {
    const w = kanban();
    w.run(type, { id: id('Hotovo') });
    expect(w.state.projects.get(id('K')).doneSectionId).toBeNull();
  });
});

describe('N16 archived sections', () => {
  it('disappear from sections, progress and step targets; restore returns them to their place', () => {
    const w = new World().project('P', { sections: ['B', 'C'] });
    w.task('open', 'B').task('t', 'P/Úkoly');
    w.run('section.archive', { id: id('B') });
    expect(names(sectionsOf(w.state, id('P')))).toEqual(['Úkoly', 'C']);
    expect(names(archivedSectionsOf(w.state, id('P')))).toEqual(['B']);
    expect(projectProgress(w.state, id('P'))).toMatchObject({ open: 1, total: 1 });
    expect(deleteCounts(w.state, { projectId: id('P') }).sections).toBe(3); // smaže i archivované
    w.run('section.restore', { id: id('B') });
    expect(names(sectionsOf(w.state, id('P')))).toEqual(['Úkoly', 'B', 'C']);
    expect(() => w.run('section.restore', { id: id('B') })).toThrow(code('VALIDATION'));
  });

  it('are read-only; collapsing is still allowed', () => {
    const w = new World().project('P', { sections: ['B'] });
    w.task('t', 'B').task('jinde', 'P/Úkoly');
    w.run('section.archive', { id: id('B') });
    /** @type {Array<[string, object]>} */
    const blocked = [
      ['task.complete', { id: id('t') }],
      ['task.update', { id: id('t'), title: 'x' }],
      ['task.delete', { id: id('t') }],
      ['task.create', { id: id('nový'), sectionId: id('B'), title: 'x' }],
      ['task.move', { id: id('jinde'), sectionId: id('B'), parentId: null }],
      ['task.move', { id: id('t'), sectionId: id('P/Úkoly'), parentId: null }],
      ['section.rename', { id: id('B'), name: 'x' }],
      ['section.move', { id: id('B'), afterId: null }],
      ['section.archive', { id: id('B') }],
    ];
    for (const [type, input] of blocked) {
      expect(() => w.run(type, input), type).toThrow(code('SECTION_ARCHIVED'));
    }
    w.run('section.collapse', { id: id('B'), collapsed: true });
    expect(w.state.sections.get(id('B')).collapsed).toBe(true);
  });

  it('I1 counts only active sections: the last active one cannot be archived or deleted', () => {
    const w = new World().project('P', { sections: ['B'] });
    w.run('section.archive', { id: id('B') });
    expect(() => w.run('section.archive', { id: id('P/Úkoly') })).toThrow(code('LAST_SECTION'));
    expect(() => w.run('section.delete', { id: id('P/Úkoly') })).toThrow(code('LAST_SECTION'));
    w.run('section.delete', { id: id('B') }); // archivovaný smazat jde
    expect(w.state.sections.has(id('B'))).toBe(false);
  });

  it('a task restored from the trash into an archived section goes to the first active one', () => {
    const w = new World().project('P', { sections: ['B'] }).task('t', 'B');
    const before = w.get('t');
    w.run('task.delete', { id: id('t') });
    w.run('section.archive', { id: id('B') });
    w.run('trash.restore', { deleted: { projects: [], sections: [], tasks: [before] } });
    expect(w.get('t').sectionId).toBe(id('P/Úkoly'));
  });
});

describe('N14–N16 in the JSON backup', () => {
  it('keeps the view, the done section and archived sections', () => {
    const w = kanban().task('k', 'Backlog');
    w.run('section.archive', { id: id('Backlog') });
    const file = JSON.parse(
      JSON.stringify(
        buildExport(
          {
            projects: [...w.state.projects.values()],
            sections: [...w.state.sections.values()],
            tasks: [...w.state.tasks.values()],
          },
          new Date(),
        ),
      ),
    );
    let n = 0;
    const { changes } = materializePlan(planFromJson(file).plan, {
      existingProjects: [],
      newId: () => id(`new${n++}`),
      now: new Date(),
    });
    const [project] = changes.projects.upsert;
    const sections = changes.sections.upsert;
    expect(project.view).toBe('board');
    expect(sections.find((s) => s._id === project.doneSectionId).name).toBe('Hotovo');
    expect(sections.filter((s) => s.archivedAt).map((s) => s.name)).toEqual(['Backlog']);
  });

  it('a project whose sections are all archived gets an active default section (I1)', () => {
    /** @type {import('../src/index.js').ImportPlan} */
    const plan = {
      projects: [
        {
          name: 'P',
          status: 'active',
          sections: [{ name: 'Starý', collapsed: false, archived: true, tasks: [] }],
        },
      ],
    };
    let n = 0;
    const { changes } = materializePlan(plan, {
      existingProjects: [],
      newId: () => id(`n${n++}`),
      now: new Date(),
    });
    expect(changes.sections.upsert.map((s) => [s.name, Boolean(s.archivedAt)])).toEqual([
      ['Starý', true],
      ['Úkoly', false],
    ]);
  });
});
