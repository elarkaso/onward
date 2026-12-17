import { describe, expect, it } from 'vitest';
import {
  DomainError,
  applyChanges,
  buildExport,
  createState,
  firstDue,
  formatRepeat,
  materializePlan,
  nextDue,
  parseQuickAdd,
  parseRepeat,
  planFromCsv,
  planFromJson,
  projectToCsv,
} from '../src/index.js';
import { NOW, World, id } from './fixtures.js';

/** @typedef {import('../src/repeat.js').Repeat} Repeat */
/** @type {Repeat} */
const daily = { unit: 'day', interval: 1, from: 'due' };
/** @returns {Repeat} */
const week = (weekdays, interval = 1, from = 'due') =>
  /** @type {Repeat} */ ({ unit: 'week', interval, weekdays, from });
/** @returns {Repeat} */
const month = (monthDay, interval = 1, from = 'due') =>
  /** @type {Repeat} */ ({ unit: 'month', interval, monthDay, from });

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

describe('nextDue (F2)', () => {
  it('daily and every N days from the due date; an overdue task skips missed occurrences', () => {
    expect(nextDue(daily, '2026-12-04', '2026-12-04')).toBe('2026-12-05');
    expect(nextDue({ ...daily, interval: 3 }, '2026-12-04', '2026-12-01')).toBe('2026-12-07');
    // Termín 1. 12., dokončeno 4. 12.: další výskyt po dnešku, v rytmu termínu.
    expect(nextDue(daily, '2026-12-01', '2026-12-04')).toBe('2026-12-05');
    expect(nextDue({ ...daily, interval: 3 }, '2026-12-01', '2026-12-04')).toBe('2026-12-07');
    expect(nextDue({ ...daily, interval: 3 }, '2026-12-01', '2026-12-06')).toBe('2026-12-07');
  });

  it('weekly on chosen days, every second week, across the year end', () => {
    // 2026-12-04 je pátek.
    expect(nextDue(week([1, 5]), '2026-12-04', '2026-12-04')).toBe('2026-12-07');
    expect(nextDue(week([1, 5]), '2026-12-07', '2026-12-07')).toBe('2026-12-11');
    expect(nextDue(week([1, 5], 2), '2026-12-07', '2026-12-07')).toBe('2026-12-11');
    expect(nextDue(week([1, 5], 2), '2026-12-11', '2026-12-11')).toBe('2026-12-21');
    expect(nextDue(week([4]), '2026-12-31', '2026-12-31')).toBe('2027-01-07');
  });

  it('monthly: the last day of a shorter month, then back to the remembered day; leap years', () => {
    expect(nextDue(month(31), '2027-01-31', '2027-01-31')).toBe('2027-02-28');
    expect(nextDue(month(31), '2027-02-28', '2027-02-28')).toBe('2027-03-31');
    expect(nextDue(month(31), '2028-01-31', '2028-01-31')).toBe('2028-02-29');
    expect(nextDue(month(30), '2028-02-29', '2028-02-29')).toBe('2028-03-30');
    expect(nextDue(month(15, 12), '2026-12-15', '2026-12-15')).toBe('2027-12-15');
    // Zpožděný měsíční úkol: první výskyt po dnešku.
    expect(nextDue(month(10), '2026-09-10', '2026-12-04')).toBe('2026-12-10');
  });

  it('daylight saving time changes do not shift dates (whole days)', () => {
    // Evropa: 29. 3. 2026 a 25. 10. 2026 se mění čas.
    expect(nextDue(daily, '2026-03-28', '2026-03-28')).toBe('2026-03-29');
    expect(nextDue(daily, '2026-03-29', '2026-03-29')).toBe('2026-03-30');
    expect(nextDue(week([7]), '2026-10-25', '2026-10-25')).toBe('2026-11-01');
  });

  it('from completion: counted from the day of completion, not the due date', () => {
    const done = /** @type {Repeat} */ ({ ...daily, interval: 7, from: 'done' });
    expect(nextDue(done, '2026-11-01', '2026-12-04')).toBe('2026-12-11');
    expect(nextDue(month(31, 1, 'done'), '2026-01-31', '2026-12-04')).toBe('2027-01-04');
    expect(nextDue(week([1], 1, 'done'), '2026-11-02', '2026-12-04')).toBe('2026-12-07');
  });

  it('firstDue: the nearest occurrence today or later', () => {
    expect(firstDue(week([5]), '2026-12-04')).toBe('2026-12-04');
    expect(firstDue(week([1]), '2026-12-04')).toBe('2026-12-07');
    expect(firstDue(month(31), '2026-11-20')).toBe('2026-11-30');
    expect(firstDue(month(3), '2026-12-04')).toBe('2027-01-03');
    expect(firstDue(daily, '2026-12-04')).toBe('2026-12-04');
  });
});

describe('repeat phrases (F2)', () => {
  it.each([
    ['každý den', daily],
    ['denně', daily],
    ['obden', { ...daily, interval: 2 }],
    ['každé 3 dny', { ...daily, interval: 3 }],
    ['každých 10 dní', { ...daily, interval: 10 }],
    ['každý týden', { unit: 'week', interval: 1, from: 'due' }],
    ['každý druhý týden', { unit: 'week', interval: 2, from: 'due' }],
    ['každý pátek', week([5])],
    ['každé pondělí a čtvrtek', week([1, 4])],
    ['každou neděli', week([7])],
    ['pracovní dny', week([1, 2, 3, 4, 5])],
    ['každý měsíc', { unit: 'month', interval: 1, from: 'due' }],
    ['každé 3 měsíce po dokončení', { unit: 'month', interval: 3, from: 'done' }],
    ['every day', daily],
    ['every other week', { unit: 'week', interval: 2, from: 'due' }],
    ['every monday and friday', week([1, 5])],
    ['every weekday', week([1, 2, 3, 4, 5])],
    ['every! 2 weeks', { unit: 'week', interval: 2, from: 'done' }],
    ['monthly', { unit: 'month', interval: 1, from: 'due' }],
  ])('"%s"', (text, rule) => {
    expect(parseRepeat(text)).toEqual(rule);
  });

  it.each(['každý', 'každý 3 pátek', 'every 400 days', 'every 2 months on day 32', 'pátek'])(
    'rejects "%s"',
    (text) => {
      expect(parseRepeat(text)).toBeNull();
    },
  );

  it('formatRepeat writes what parseRepeat reads back', () => {
    for (const rule of /** @type {Repeat[]} */ ([
      daily,
      { ...daily, interval: 3, from: 'done' },
      week([1, 5], 2),
      month(31),
      month(15, 6, 'done'),
    ])) {
      expect(parseRepeat(formatRepeat(rule))).toEqual(rule);
    }
    expect(formatRepeat(week([1, 5], 2))).toBe('every 2 weeks on mon, fri');
  });

  it('quick add: the rule and the first due date, also with priority and an explicit date', () => {
    // 2026-12-04 je pátek.
    expect(parseQuickAdd('Vynést koš každé pondělí !!', '2026-12-04')).toEqual({
      title: 'Vynést koš',
      due: '2026-12-07',
      priority: 'medium',
      repeat: week([1]),
      labels: [],
      tokens: [
        { kind: 'repeat', text: 'každé pondělí' },
        { kind: 'priority', text: '!!' },
      ],
    });
    expect(parseQuickAdd('Nájem každý měsíc 15. 12.', '2026-12-04')).toMatchObject({
      title: 'Nájem',
      due: '2026-12-15',
      repeat: { unit: 'month', interval: 1, from: 'due' },
    });
    expect(parseQuickAdd('Úklid every friday', '2026-12-04')).toMatchObject({
      title: 'Úklid',
      due: '2026-12-04',
    });
    // Samotné pravidlo bez názvu zůstane názvem.
    expect(parseQuickAdd('každý den', '2026-12-04')).toMatchObject({
      title: 'každý den',
      repeat: null,
    });
  });
});

/** Projekt P s opakovaným úkolem „Zalít“ (termín 4. 12., pod-úkoly A a B). */
function plants(repeat = daily) {
  const w = new World().project('P');
  w.task('Zalít', 'P/Úkoly', null, { due: '2026-12-04', repeat });
  w.task('A', 'P/Úkoly', 'Zalít').task('B', 'P/Úkoly', 'Zalít');
  return w;
}

describe('repeating tasks in commands (F2)', () => {
  it('completing moves the due date, keeps the task open and reopens its subtasks', () => {
    const w = plants();
    w.run('task.complete', { id: id('A') });
    expect(w.get('A').done).toBe(true);
    w.run('task.complete', { id: id('Zalít'), today: '2026-12-04' });
    expect(w.get('Zalít')).toMatchObject({ done: false, doneAt: null, due: '2026-12-05' });
    expect([w.get('A').done, w.get('B').done]).toEqual([false, false]);
  });

  it('uses the device date from the command; without it the UTC date of processing', () => {
    const w = plants();
    w.run('task.complete', { id: id('Zalít'), today: '2026-12-09' });
    expect(w.get('Zalít').due).toBe('2026-12-10');
    w.run('task.complete', { id: id('Zalít') }); // NOW = 2026-12-04 UTC
    expect(w.get('Zalít').due).toBe('2026-12-11');
  });

  it('a repeating subtask completed by its parent is simply done (I4), not moved', () => {
    const w = new World().project('P');
    w.task('Rodič', 'P/Úkoly');
    w.task('Týdně', 'P/Úkoly', 'Rodič', { due: '2026-12-04', repeat: week([5]) });
    w.run('task.complete', { id: id('Rodič') });
    expect(w.get('Týdně')).toMatchObject({ done: true, due: '2026-12-04' });
  });

  it('a rule needs a due date (I11): fills weekdays / day of month, clearing the date ends it', () => {
    const w = new World().project('P');
    expectCode(() => w.task('Bez data', 'P/Úkoly', null, { repeat: daily }), 'VALIDATION');
    w.task('T', 'P/Úkoly', null, { due: '2026-12-04', repeat: { unit: 'week' } });
    expect(w.get('T').repeat).toEqual(week([5]));
    w.run('task.update', { id: id('T'), repeat: { unit: 'month' } });
    expect(w.get('T').repeat).toEqual({ unit: 'month', interval: 1, monthDay: 4, from: 'due' });
    // Nový termín měsíčního pravidla určí nový den v měsíci.
    w.run('task.update', { id: id('T'), due: '2026-12-20' });
    expect(w.get('T').repeat.monthDay).toBe(20);
    w.run('task.update', { id: id('T'), due: null });
    expect(w.get('T')).toMatchObject({ due: null, repeat: null });
    expectCode(() => w.run('task.update', { id: id('T'), repeat: daily }), 'VALIDATION');
  });

  it('rejects an interval over the limit and fields of another unit', () => {
    const w = new World().project('P');
    w.task('T', 'P/Úkoly', null, { due: '2026-12-04' });
    expectCode(
      () => w.run('task.update', { id: id('T'), repeat: { unit: 'day', interval: 400 } }),
      'VALIDATION',
    );
    expectCode(
      () => w.run('task.update', { id: id('T'), repeat: { unit: 'day', weekdays: [1] } }),
      'VALIDATION',
    );
  });

  it('dragging into the done section completes an occurrence and leaves the task in place', () => {
    const w = new World();
    w.run('project.create', {
      id: id('K'),
      name: 'K',
      sections: [
        { id: id('Backlog'), name: 'Backlog' },
        { id: id('Hotovo'), name: 'Hotovo' },
      ],
      doneSectionId: id('Hotovo'),
    });
    w.task('Report', 'Backlog', null, { due: '2026-12-04', repeat: week([5]) });
    w.run('task.move', { id: id('Report'), sectionId: id('Hotovo'), today: '2026-12-04' });
    expect(w.get('Report')).toMatchObject({
      sectionId: id('Backlog'),
      done: false,
      due: '2026-12-11',
    });
    w.run('task.complete', { id: id('Report'), today: '2026-12-11' });
    expect(w.get('Report')).toMatchObject({ sectionId: id('Backlog'), due: '2026-12-18' });
  });

  it('duplicating copies the rule', () => {
    const w = plants(week([5]));
    w.run('task.duplicate', {
      id: id('Zalít'),
      ids: { [id('Zalít')]: id('Kopie'), [id('A')]: id('Kopie A'), [id('B')]: id('Kopie B') },
    });
    expect(w.state.tasks.get(id('Kopie')).repeat).toEqual(week([5]));
  });
});

describe('repeating tasks in export and import (F2)', () => {
  let counter = 0;
  const newId = () => `00000000-0000-4000-8000-${String((counter += 1)).padStart(12, '0')}`;
  const materialize = (plan) =>
    applyChanges(
      createState(),
      materializePlan(plan, { existingProjects: [], newId, now: NOW }).changes,
    );
  const repeated = (state) => [...state.tasks.values()].find((t) => t.title === 'Zalít');

  it('JSON keeps the rule; an invalid rule or a rule without a date is dropped with a warning', () => {
    const w = plants(month(31, 2, 'done'));
    const data = buildExport(
      {
        projects: [...w.state.projects.values()],
        sections: [...w.state.sections.values()],
        tasks: [...w.state.tasks.values()],
      },
      NOW,
    );
    const { plan, warnings } = planFromJson(JSON.parse(JSON.stringify(data)));
    expect(warnings).toEqual([]);
    expect(repeated(materialize(plan))).toMatchObject({
      due: '2026-12-04',
      repeat: month(31, 2, 'done'),
    });

    data.tasks[0] = { ...data.tasks[0], repeat: { unit: 'year' } };
    data.tasks[1] = { ...data.tasks[1], repeat: daily, due: null };
    const broken = planFromJson(JSON.parse(JSON.stringify(data)));
    expect(broken.warnings.map((warning) => warning.code)).toEqual([
      'REPEAT_IGNORED',
      'REPEAT_IGNORED',
    ]);
    expect([...materialize(broken.plan).tasks.values()].some((t) => t.repeat)).toBe(false);
  });

  it('CSV: REPEAT column round trip; an unknown rule is a warning', () => {
    const w = plants(week([1, 5], 2));
    const csv = projectToCsv(w.state, id('P'));
    expect(csv.split('\r\n')[0]).toContain(',REPEAT');
    const { plan, warnings } = planFromCsv(csv, { projectName: 'Kopie', today: '2026-12-04' });
    expect(warnings).toEqual([]);
    expect(repeated(materialize(plan))).toMatchObject({
      due: '2026-12-04',
      repeat: week([1, 5], 2),
    });

    const odd = planFromCsv('CONTENT,DATE,REPEAT\nX,2026-12-04,každý rok', {
      projectName: 'x',
      today: '2026-12-04',
    });
    expect(odd.warnings).toEqual([{ code: 'REPEAT_IGNORED', line: 2, value: 'každý rok' }]);
  });
});
