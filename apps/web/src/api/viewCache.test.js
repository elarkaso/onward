import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import { keys } from './keys.js';
import { applyChangesToViews, deriveView } from './viewCache.js';

const PROJECT = 'p1';
const SECTION = 's1';

const row = (id, due, extra = {}) => ({
  _id: id,
  projectId: PROJECT,
  sectionId: SECTION,
  parentId: null,
  rank: id,
  title: `Úkol ${id}`,
  done: false,
  doneAt: null,
  priority: 'none',
  due,
  hasNote: false,
  progress: null,
  updatedAt: '2026-12-01T10:00:00.000Z',
  context: {
    projectName: 'Byt',
    projectStatus: 'active',
    projectRank: 'a0',
    sectionName: 'Backlog',
    sectionRank: 'a0',
    sectionArchived: false,
    parents: [],
  },
  ...extra,
});
const todayView = (day, tasks) => ({ today: day, tasks, truncated: false });
const upcomingView = (day, until, tasks) => ({ today: day, until, tasks, truncated: false });
const client = () => new QueryClient();
const read = (queryClient, key) => /** @type {any} */ (queryClient.getQueryData(key));
const ids = (data) => data.tasks.map((task) => task._id);

describe('deriveView', () => {
  it('Today: keeps tasks due up to the new day from the latest Today and drops done ones', () => {
    const queryClient = client();
    queryClient.setQueryData(
      keys.view('today', '2026-12-04'),
      todayView('2026-12-04', [row('a', '2026-12-02'), row('b', '2026-12-04', { done: true })]),
      { updatedAt: 1000 },
    );
    const derived = deriveView(queryClient, 'today', { today: '2026-12-05' });
    expect(derived.updatedAt).toBe(1000);
    expect(derived.data).toMatchObject({ today: '2026-12-05', derivedFrom: '2026-12-04' });
    expect(ids(derived.data)).toEqual(['a']);
  });

  it('Today: adds tasks due by the new day from Upcoming fetched no earlier, not from an older one', () => {
    const queryClient = client();
    queryClient.setQueryData(
      keys.view('today', '2026-12-04'),
      todayView('2026-12-04', [row('a', '2026-12-04')]),
      { updatedAt: 2000 },
    );
    queryClient.setQueryData(
      keys.view('upcoming', '2026-12-04', 14),
      upcomingView('2026-12-04', '2026-12-18', [row('b', '2026-12-05'), row('c', '2026-12-09')]),
      { updatedAt: 3000 },
    );
    // Starší stažení: úkol mohl být mezitím dokončen, proto se nepoužije.
    queryClient.setQueryData(
      keys.view('upcoming', '2026-12-04', 7),
      upcomingView('2026-12-04', '2026-12-11', [row('stale', '2026-12-05')]),
      { updatedAt: 1000 },
    );
    expect(ids(deriveView(queryClient, 'today', { today: '2026-12-05' }).data)).toEqual(['a', 'b']);
  });

  it('Today: cannot be derived from Upcoming alone (overdue tasks would be missing)', () => {
    const queryClient = client();
    queryClient.setQueryData(
      keys.view('upcoming', '2026-12-04', 14),
      upcomingView('2026-12-04', '2026-12-18', [row('b', '2026-12-05')]),
    );
    expect(deriveView(queryClient, 'today', { today: '2026-12-05' })).toBeUndefined();
  });

  it('Upcoming: cuts the saved window to the new day and prefers the same range', () => {
    const queryClient = client();
    queryClient.setQueryData(
      keys.view('upcoming', '2026-12-04', 14),
      upcomingView('2026-12-04', '2026-12-18', [row('a', '2026-12-05'), row('b', '2026-12-09')]),
      { updatedAt: 1000 },
    );
    queryClient.setQueryData(
      keys.view('upcoming', '2026-12-04', 7),
      upcomingView('2026-12-04', '2026-12-11', [row('c', '2026-12-06')]),
      { updatedAt: 2000 },
    );
    const derived = deriveView(queryClient, 'upcoming', { today: '2026-12-05', days: 14 });
    expect(ids(derived.data)).toEqual(['b']);
    expect(derived.data).toMatchObject({ until: '2026-12-19', derivedFrom: '2026-12-04' });
    expect(ids(deriveView(queryClient, 'upcoming', { today: '2026-12-05', days: 7 }).data)).toEqual(
      ['c'],
    );
  });

  it('derives from already derived data and keeps the original date', () => {
    const queryClient = client();
    queryClient.setQueryData(
      keys.view('today', '2026-12-05'),
      { ...todayView('2026-12-05', [row('a', '2026-12-02')]), derivedFrom: '2026-12-04' },
      { updatedAt: 1000 },
    );
    expect(deriveView(queryClient, 'today', { today: '2026-12-06' }).data.derivedFrom).toBe(
      '2026-12-04',
    );
  });

  it('ignores data of the same or a later date', () => {
    const queryClient = client();
    queryClient.setQueryData(keys.view('today', '2026-12-05'), todayView('2026-12-05', []));
    expect(deriveView(queryClient, 'today', { today: '2026-12-05' })).toBeUndefined();
    expect(deriveView(queryClient, 'today', { today: '2026-12-04' })).toBeUndefined();
  });
});

describe('applyChangesToViews', () => {
  const setup = () => {
    const queryClient = client();
    queryClient.setQueryData(
      keys.view('today', '2026-12-04'),
      todayView('2026-12-04', [row('a', '2026-12-03'), row('b', '2026-12-04')]),
    );
    queryClient.setQueryData(
      keys.view('upcoming', '2026-12-04', 14),
      upcomingView('2026-12-04', '2026-12-18', [row('c', '2026-12-06')]),
    );
    queryClient.setQueryData(keys.search('úkol'), {
      terms: ['úkol'],
      tasks: [row('a', '2026-12-03')],
      total: 1,
    });
    return queryClient;
  };
  const today = (queryClient) => read(queryClient, keys.view('today', '2026-12-04'));
  const upcoming = (queryClient) => read(queryClient, keys.view('upcoming', '2026-12-04', 14));

  it('keeps a completed task as a done row in the view and in search', () => {
    const queryClient = setup();
    const doc = {
      ...row('a', '2026-12-03'),
      done: true,
      doneAt: '2026-12-04T09:00:00.000Z',
      note: '',
    };
    applyChangesToViews(queryClient, { tasks: { upsert: [doc], remove: [] } });
    expect(today(queryClient).tasks.map((t) => [t._id, t.done])).toEqual([
      ['a', true],
      ['b', false],
    ]);
    expect(read(queryClient, keys.search('úkol')).tasks[0].done).toBe(true);
    // Kontext zůstal, `note` se do řádku nedostala.
    expect(today(queryClient).tasks[0].context.projectName).toBe('Byt');
    expect(today(queryClient).tasks[0]).not.toHaveProperty('note');
  });

  it('a due date in the Upcoming window moves a row from Today to Upcoming, in due order', () => {
    const queryClient = setup();
    applyChangesToViews(queryClient, {
      tasks: { upsert: [{ ...row('b', '2026-12-05'), note: '' }], remove: [] },
    });
    expect(ids(today(queryClient))).toEqual(['a']);
    expect(ids(upcoming(queryClient))).toEqual(['b', 'c']);
  });

  it('a due date outside both views removes the row from them but not from search', () => {
    const queryClient = setup();
    applyChangesToViews(queryClient, {
      tasks: { upsert: [{ ...row('a', null), note: '' }], remove: [] },
    });
    expect(ids(today(queryClient))).toEqual(['b']);
    expect(read(queryClient, keys.search('úkol')).tasks[0].due).toBeNull();
  });

  it('removed tasks, archived projects and archived sections disappear from the views', () => {
    const queryClient = setup();
    applyChangesToViews(queryClient, { tasks: { upsert: [], remove: ['a'] } });
    expect(ids(today(queryClient))).toEqual(['b']);
    applyChangesToViews(queryClient, {
      sections: { upsert: [{ _id: SECTION, archivedAt: '2026-12-04T09:00:00.000Z' }], remove: [] },
    });
    expect(ids(today(queryClient))).toEqual([]);
    expect(ids(upcoming(queryClient))).toEqual([]);

    const archived = setup();
    applyChangesToViews(archived, {
      projects: { upsert: [{ _id: PROJECT, status: 'archived' }], remove: [] },
    });
    expect(ids(today(archived))).toEqual([]);
    // Hledání prochází i archiv: úkol zůstane, jen je označený.
    expect(read(archived, keys.search('úkol')).tasks[0].context.projectStatus).toBe('archived');
  });

  it('does not touch data it does not change', () => {
    const queryClient = setup();
    const before = today(queryClient);
    applyChangesToViews(queryClient, { tasks: { upsert: [], remove: ['unknown'] } });
    expect(today(queryClient)).toBe(before);
  });
});

describe('applyChangesToViews: pohled štítku (F3)', () => {
  const labelKey = keys.labelView('nákup');
  const setup = () => {
    const queryClient = client();
    queryClient.setQueryData(labelKey, {
      label: 'nákup',
      tasks: [
        row('a', null, { labels: ['doma', 'nákup'] }),
        row('b', '2026-12-06', { labels: ['nákup'] }),
      ],
      truncated: false,
    });
    queryClient.setQueryData(keys.search('úkol'), {
      terms: ['úkol'],
      tasks: [row('a', null, { labels: ['doma', 'nákup'] })],
      total: 1,
    });
    return queryClient;
  };
  const doc = (id, extra = {}) => ({ ...row(id, null), note: '', ...extra });

  it('a task that loses the label disappears from its view, and from search rows the label is dropped', () => {
    const queryClient = setup();
    applyChangesToViews(queryClient, { tasks: { upsert: [doc('a')], remove: [] } });
    expect(ids(read(queryClient, labelKey))).toEqual(['b']);
    expect(read(queryClient, keys.search('úkol')).tasks[0]).not.toHaveProperty('labels');
  });

  it('keeps the other labels of a changed task and its row, whatever the due date is', () => {
    const queryClient = setup();
    applyChangesToViews(queryClient, {
      tasks: { upsert: [doc('a', { labels: ['nákup'], due: '2026-12-30' })], remove: [] },
    });
    expect(read(queryClient, labelKey).tasks.map((t) => [t._id, t.labels])).toEqual([
      ['a', ['nákup']],
      ['b', ['nákup']],
    ]);
    expect(read(queryClient, keys.search('úkol')).tasks[0].labels).toEqual(['nákup']);
  });

  it('a task that gets the label appears in the view (from a known row), in place order, not by due date', () => {
    const queryClient = setup();
    queryClient.setQueryData(
      keys.view('today', '2026-12-04'),
      todayView('2026-12-04', [row('c', '2026-12-03')]),
    );
    applyChangesToViews(queryClient, {
      tasks: { upsert: [doc('c', { labels: ['nákup'], due: '2026-12-03' })], remove: [] },
    });
    // Řazení podle místa (`rank`), ne podle termínu: 'b' má termín později, ale je dřív než 'c'.
    expect(ids(read(queryClient, labelKey))).toEqual(['a', 'b', 'c']);
  });

  it('a done task is not added to the view, a removed task leaves it', () => {
    const queryClient = setup();
    queryClient.setQueryData(
      keys.view('today', '2026-12-04'),
      todayView('2026-12-04', [row('c', '2026-12-03')]),
    );
    applyChangesToViews(queryClient, {
      tasks: { upsert: [doc('c', { labels: ['nákup'], done: true })], remove: ['b'] },
    });
    expect(ids(read(queryClient, labelKey))).toEqual(['a']);
  });
});
