import { describe, expect, it } from 'vitest';
import {
  MAX_NEW_SECTIONS,
  copyableSections,
  parseInput,
  projectFromSource,
  sectionsOf,
} from '../src/index.js';
import { World, id } from './fixtures.js';

const code = (c) => expect.objectContaining({ code: c });

/** Zdroj tak, jak ho vrací souhrn projektů: projekt se všemi (i archivovanými) oddíly. */
function sourceOf(w, projectId) {
  return {
    ...w.state.projects.get(projectId),
    sections: [...w.state.sections.values()].filter((s) => s.projectId === projectId),
  };
}

/** Zdroj Backlog · Týden · Hotovo (Hotovo = oddíl pro dokončené), pak Týden přesunutý na začátek. */
function kanbanSource() {
  const w = new World();
  w.run('project.create', {
    id: id('K'),
    name: 'K',
    sections: ['Backlog', 'Týden', 'Hotovo'].map((name) => ({ id: id(name), name })),
    view: 'board',
    doneSectionId: id('Hotovo'),
  });
  w.run('section.move', { id: id('Týden'), afterId: null });
  return w;
}

function counter() {
  let n = 0;
  return () => id(`new${n++}`);
}

describe('N22 project.create podle existujícího projektu', () => {
  it('keeps section names and order, the layout and remaps the done section to fresh ids', () => {
    const w = kanbanSource();
    const input = projectFromSource(sourceOf(w, id('K')), {
      id: id('Copy'),
      name: 'Copy',
      newId: counter(),
    });

    expect(input.sections.map((s) => s.name)).toEqual(['Týden', 'Backlog', 'Hotovo']);
    expect(input.view).toBe('board');
    const sourceIds = new Set(['Backlog', 'Týden', 'Hotovo'].map(id));
    expect(input.sections.every((s) => !sourceIds.has(s.id))).toBe(true);
    expect(input.doneSectionId).toBe(input.sections[2].id);
    expect(input.doneSectionId).not.toBe(id('Hotovo'));

    // Příkaz to přijme a v novém projektu vznikne totéž; úkoly se nekopírují.
    w.run('task.create', { id: id('úkol'), sectionId: id('Backlog'), title: 'Úkol' });
    w.run('project.create', input);
    const created = sectionsOf(w.state, id('Copy'));
    expect(created.map((s) => s.name)).toEqual(['Týden', 'Backlog', 'Hotovo']);
    expect(w.state.projects.get(id('Copy')).doneSectionId).toBe(created[2]._id);
    expect([...w.state.tasks.values()].filter((t) => t.projectId === id('Copy'))).toEqual([]);
    // Zdroj zůstal beze změny.
    expect(sectionsOf(w.state, id('K')).map((s) => s.name)).toEqual(['Týden', 'Backlog', 'Hotovo']);
  });

  it('leaves archived sections out; an archived done section becomes "no done section"', () => {
    const w = kanbanSource();
    w.run('section.archive', { id: id('Backlog') });
    const kept = projectFromSource(sourceOf(w, id('K')), {
      id: id('A'),
      name: 'A',
      newId: counter(),
    });
    expect(kept.sections.map((s) => s.name)).toEqual(['Týden', 'Hotovo']);
    expect(kept.doneSectionId).toBe(kept.sections[1].id);

    // `section.archive` oddíl pro dokončené u zdroje normálně zruší; zastaralá cache to nezaručí.
    const source = sourceOf(w, id('K'));
    const archivedDone = {
      ...source,
      doneSectionId: id('Hotovo'),
      sections: source.sections.map((s) =>
        s._id === id('Hotovo') ? { ...s, archivedAt: '2026-12-04T10:00:00.000Z' } : s,
      ),
    };
    const input = projectFromSource(archivedDone, { id: id('B'), name: 'B', newId: counter() });
    expect(input.sections.map((s) => s.name)).toEqual(['Týden']);
    expect(input.doneSectionId).toBeNull();
    expect(copyableSections(archivedDone).map((s) => s.name)).toEqual(['Týden']);
  });

  it('defaults to a list without a done section for older projects', () => {
    const input = projectFromSource(
      { sections: [{ _id: id('s'), name: 'S', rank: 'a' }] },
      { id: id('O'), name: 'O', newId: counter() },
    );
    expect(input).toMatchObject({ view: 'list', doneSectionId: null });
  });

  it('accepts exactly the limit and refuses more instead of truncating', () => {
    const many = (n) => ({
      sections: Array.from({ length: n }, (_, i) => ({
        _id: id(`s${i}`),
        name: `S${i}`,
        rank: String(i).padStart(3, '0'),
      })),
    });
    const params = { id: id('L'), name: 'L', newId: counter() };

    const full = projectFromSource(many(MAX_NEW_SECTIONS), params);
    expect(full.sections).toHaveLength(MAX_NEW_SECTIONS);
    expect(() => parseInput('project.create', full)).not.toThrow();

    expect(() => projectFromSource(many(MAX_NEW_SECTIONS + 1), params)).toThrow(code('VALIDATION'));
    expect(() => projectFromSource(many(0), params)).toThrow(code('VALIDATION'));
  });

  it('archived sections do not count against the limit', () => {
    const sections = Array.from({ length: MAX_NEW_SECTIONS + 2 }, (_, i) => ({
      _id: id(`s${i}`),
      name: `S${i}`,
      rank: String(i).padStart(3, '0'),
      archivedAt: i < 2 ? '2026-12-04T10:00:00.000Z' : null,
    }));
    const input = projectFromSource({ sections }, { id: id('L'), name: 'L', newId: counter() });
    expect(input.sections.map((s) => s.name)).toEqual(sections.slice(2).map((s) => s.name));
  });
});
