import { describe, expect, it } from 'vitest';
import { DomainError, projectsByStatus, sectionsOf } from '../src/index.js';
import { World, id } from './fixtures.js';

const names = (list) => list.map((d) => d.name);

describe('projects (UC-01, UC-11, UC-12)', () => {
  it('a new project gets the section „Úkoly“ (I1) and goes after the last active project', () => {
    const w = new World().project('A').project('B');
    expect(names(sectionsOf(w.state, id('A')))).toEqual(['Úkoly']);
    expect(names(projectsByStatus(w.state.projects.values(), 'active'))).toEqual(['A', 'B']);
  });

  it('clients from before N15 send one sectionId (+ sectionName, N8); it becomes one section', () => {
    const w = new World();
    w.run('project.create', { id: id('E'), sectionId: id('E/s'), name: 'E', sectionName: 'Tasks' });
    expect(names(sectionsOf(w.state, id('E')))).toEqual(['Tasks']);
    w.run('project.create', { id: id('F'), sectionId: id('F/s'), name: 'F' });
    expect(names(sectionsOf(w.state, id('F')))).toEqual(['Úkoly']);
    expect(w.state.projects.get(id('F'))).toMatchObject({ view: 'list', doneSectionId: null });
  });

  it('move puts the project right after `afterId`, null puts it first', () => {
    const w = new World().project('A').project('B').project('C');
    w.run('project.move', { id: id('C'), afterId: null });
    expect(names(projectsByStatus(w.state.projects.values(), 'active'))).toEqual(['C', 'A', 'B']);
    w.run('project.move', { id: id('C'), afterId: id('A') });
    expect(names(projectsByStatus(w.state.projects.values(), 'active'))).toEqual(['A', 'C', 'B']);
  });

  it('archive makes it read-only (I5), restore returns it to the original position', () => {
    const w = new World().project('A').project('B').project('C');
    w.run('project.archive', { id: id('B') });
    expect(w.state.projects.get(id('B'))).toMatchObject({ status: 'archived' });
    expect(() => w.run('project.rename', { id: id('B'), name: 'X' })).toThrow(DomainError);
    w.run('project.restore', { id: id('B') });
    expect(w.state.projects.get(id('B')).archivedAt).toBeNull();
    expect(names(projectsByStatus(w.state.projects.values(), 'active'))).toEqual(['A', 'B', 'C']);
  });

  it('delete removes the project with all its sections and tasks, other projects stay', () => {
    const w = new World().project('A', { sections: ['Later'] }).project('B');
    w.task('t1', 'A/Úkoly').task('t2', 'Later').task('t3', 'B/Úkoly');
    const changes = w.run('project.delete', { id: id('A') });
    expect(changes.sections.remove).toHaveLength(2);
    expect(changes.tasks.remove).toHaveLength(2);
    expect([...w.state.tasks.values()].map((t) => t.title)).toEqual(['t3']);
  });
});

describe('sections (UC-02, UC-10, UC-12, UC-13)', () => {
  it('appends new sections at the end of the project', () => {
    const w = new World().project('P', { sections: ['Backlog', 'Later'] });
    expect(names(sectionsOf(w.state, id('P')))).toEqual(['Úkoly', 'Backlog', 'Later']);
  });

  it('refuses to delete the last section (I1)', () => {
    const w = new World().project('P');
    expect(() => w.run('section.delete', { id: id('P/Úkoly') })).toThrow(
      expect.objectContaining({ code: 'LAST_SECTION' }),
    );
  });

  it('deleting a section removes its tasks including subtasks', () => {
    const w = new World().project('P', { sections: ['Backlog'] });
    w.task('A', 'Backlog').task('A1', 'Backlog', 'A').task('B', 'P/Úkoly');
    w.run('section.delete', { id: id('Backlog') });
    expect([...w.state.tasks.values()].map((t) => t.title)).toEqual(['B']);
  });

  it('collapse is allowed even in an archived project (it is a view preference)', () => {
    const w = new World().project('P');
    w.run('project.archive', { id: id('P') });
    w.run('section.collapse', { id: id('P/Úkoly'), collapsed: true });
    expect(w.state.sections.get(id('P/Úkoly')).collapsed).toBe(true);
  });

  it('move reorders sections', () => {
    const w = new World().project('P', { sections: ['Backlog', 'Later'] });
    w.run('section.move', { id: id('Later'), afterId: id('P/Úkoly') });
    expect(names(sectionsOf(w.state, id('P')))).toEqual(['Úkoly', 'Later', 'Backlog']);
  });
});
