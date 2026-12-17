import { describe, expect, it } from 'vitest';
import { translate } from '../../i18n/index.js';
import {
  TASK_LIMIT,
  buildMainItems,
  buildTargetItems,
  currentProjectTarget,
  matchScore,
  queryTerms,
} from './model.js';

const t = (key, params) => translate('cs', key, params);
const section = (_id, name, extra = {}) => ({ _id, name, ...extra });
const projects = [
  {
    _id: 'byt',
    name: 'Byt',
    doneSectionId: 'byt-hotovo',
    sections: [section('byt-hotovo', 'Hotovo'), section('byt-kuchyn', 'Kuchyň')],
  },
  {
    _id: 'zahrada',
    name: 'Zahrada',
    sections: [section('zahrada-dlazba', 'Dlažba'), section('zahrada-plot', 'Plot')],
  },
];
const ids = (items) => items.map((item) => item.id);

describe('matching', () => {
  it('ignores diacritics and case and requires every term', () => {
    expect(matchScore(queryTerms('DLAZ'), ['Dlažba'])).not.toBeNull();
    expect(matchScore(queryTerms('kuchyn byt'), ['Byt', 'Kuchyň'])).not.toBeNull();
    expect(matchScore(queryTerms('kuchyn plot'), ['Byt', 'Kuchyň'])).toBeNull();
  });

  it('prefers matches at the start of a word', () => {
    expect(matchScore(['lazb'], ['Dlažba'])).toBeGreaterThan(matchScore(['dlaz'], ['Dlažba']));
  });
});

describe('buildMainItems', () => {
  const build = (query, extra = {}) =>
    buildMainItems({ query, projects, currentProjectId: null, t, ...extra });

  it('N27: offers the no-due view, also in English words', () => {
    expect(build('termin').find((item) => item.id === 'nodue')?.action).toEqual({
      type: 'navigate',
      to: '/bez-terminu',
    });
    expect(ids(build('due date'))).toContain('nodue');
  });

  it('N29: offers duplicating the given task only when there is one', () => {
    const task = { _id: 't1', title: 'Objednat dlažbu', projectId: 'byt' };
    expect(ids(build(''))).not.toContain('duplicate-task');
    const item = build('', { task }).find((entry) => entry.id === 'duplicate-task');
    expect(item).toMatchObject({
      label: 'Duplikovat úkol',
      hint: 'Objednat dlažbu',
      action: { type: 'duplicateTask', projectId: 'byt', taskId: 't1' },
    });
    expect(ids(build('dupl', { task }))[0]).toBe('duplicate-task');
    expect(ids(build('duplicate', { task }))).toContain('duplicate-task');
  });

  it('offers the global commands and the projects, but no sections, for an empty query', () => {
    const items = build('');
    expect(ids(items)).toEqual([
      'new-task',
      'new-project',
      'today',
      'upcoming',
      'nodue',
      'labels',
      'trash',
      'theme',
      'language',
      'project:byt',
      'project:zahrada',
    ]);
    // Mimo projekt nemá „Nový úkol“ cíl: vybírá se oddíl.
    expect(items[0].action).toEqual({ type: 'mode', mode: 'newTask' });
  });

  it('F3: lists labels as navigation targets, filtered without diacritics, at most 30', () => {
    const labels = [{ name: 'doma' }, { name: 'nákup' }];
    expect(
      build('', { labels })
        .filter((item) => item.group === 'labels')
        .map((item) => [item.id, item.label, item.action]),
    ).toEqual([
      ['label:doma', 'Štítek: doma', { type: 'navigate', to: '/stitky/doma' }],
      [
        'label:nákup',
        'Štítek: nákup',
        { type: 'navigate', to: `/stitky/${encodeURIComponent('nákup')}` },
      ],
    ]);
    expect(ids(build('nakup', { labels }))).toContain('label:nákup');
    expect(ids(build('nakup', { labels }))).not.toContain('label:doma');
    const many = Array.from({ length: 50 }, (_, i) => ({ name: `s${i}` }));
    expect(build('', { labels: many }).filter((item) => item.group === 'labels')).toHaveLength(30);
    expect(build('stitky').find((item) => item.id === 'labels')?.action).toEqual({
      type: 'navigate',
      to: '/stitky',
    });
  });

  it('finds a section without diacritics and jumping differs from adding a task', () => {
    const [item] = build('dlaz').filter((i) => i.group === 'sections');
    expect(item.label).toBe('Dlažba');
    expect(item.action).toEqual({
      type: 'section',
      projectId: 'zahrada',
      sectionId: 'zahrada-dlazba',
    });
    expect(item.alt).toEqual({
      type: 'newTask',
      projectId: 'zahrada',
      sectionId: 'zahrada-dlazba',
    });
  });

  it('does not offer adding a task to the section for completed tasks', () => {
    const done = build('hotovo').find((i) => i.id === 'section:byt-hotovo');
    expect(done.alt).toBeNull();
  });

  it('finds commands by their name in either language', () => {
    expect(ids(build('trash'))).toContain('trash');
    expect(ids(build('kos'))).toContain('trash');
    expect(ids(build('tmav'))).toContain('theme:dark');
    expect(ids(build('english'))).toContain('language:en');
  });

  it('puts server tasks last, caps them and links to the full search', () => {
    const tasks = Array.from({ length: TASK_LIMIT + 2 }, (_, i) => ({
      _id: `t${i}`,
      title: `Úkol ${i}`,
      projectId: 'byt',
      done: i === 0,
      context: {
        projectName: 'Byt',
        projectStatus: 'active',
        sectionName: 'Kuchyň',
        sectionArchived: false,
        parents: [],
      },
    }));
    const items = build('ukol', { tasks, totalTasks: 30 });
    const found = items.filter((i) => i.group === 'tasks');
    expect(found).toHaveLength(TASK_LIMIT + 1);
    expect(found[0].action).toEqual({ type: 'navigate', to: '/p/byt/u/t0' });
    expect(found[0].hint).toBe('Byt › Kuchyň · hotovo');
    expect(found.at(-1).action).toEqual({ type: 'navigate', to: '/hledat?q=ukol' });
  });

  it('adds a task to the first section of the open project that can take one', () => {
    const target = currentProjectTarget(projects, 'byt');
    expect(target.section._id).toBe('byt-kuchyn'); // oddíl „Hotovo“ řádek přidání nemá
    const [item] = build('', { currentProjectId: 'byt' });
    expect(item.action).toEqual({ type: 'newTask', projectId: 'byt', sectionId: 'byt-kuchyn' });
    expect(item.hint).toBe('Byt › Kuchyň');
    expect(ids(build('', { currentProjectId: 'byt' }))).toContain('new-task-pick');
  });
});

describe('buildTargetItems', () => {
  it('lists sections that accept tasks grouped by project, the open project first', () => {
    const items = buildTargetItems({ query: '', projects, currentProjectId: 'zahrada' });
    expect(ids(items)).toEqual([
      'target:zahrada-dlazba',
      'target:zahrada-plot',
      'target:byt-kuchyn',
    ]);
    expect(items[0].groupLabel).toBe('Zahrada');
  });

  it('a project name shows all its sections, a section name only itself', () => {
    expect(ids(buildTargetItems({ query: 'BYT', projects, currentProjectId: null }))).toEqual([
      'target:byt-kuchyn',
    ]);
    expect(ids(buildTargetItems({ query: 'plot', projects, currentProjectId: null }))).toEqual([
      'target:zahrada-plot',
    ]);
  });
});
