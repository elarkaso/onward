import { describe, expect, it } from 'vitest';
import { messages } from './messages/index.js';
import { resolveLocale, translate } from './index.js';
import { dayHeading, dueLabel, longDate, shortDate, weekdayDate } from './dates.js';
import { repeatSummary } from './repeat.js';

const placeholders = (message) => {
  const texts = typeof message === 'object' ? Object.values(message) : [message];
  return [...new Set(texts.flatMap((text) => text.match(/\{\w+\}/g) ?? []))].sort();
};

describe('katalogy', () => {
  it('angličtina a čeština mají stejné klíče', () => {
    const cs = Object.keys(messages.cs).sort();
    const en = Object.keys(messages.en).sort();
    expect(en.filter((key) => !messages.cs[key])).toEqual([]);
    expect(cs.filter((key) => !messages.en[key])).toEqual([]);
  });

  it('překlady používají stejné parametry a plurály mají všechny tvary', () => {
    const wrong = [];
    for (const [key, cs] of Object.entries(messages.cs)) {
      const en = messages.en[key];
      if (JSON.stringify(placeholders(cs)) !== JSON.stringify(placeholders(en))) wrong.push(key);
      if (typeof cs === 'object' && !(cs.one && cs.few && cs.other)) wrong.push(`${key} (cs)`);
      if (typeof en === 'object' && !(en.one && en.other)) wrong.push(`${key} (en)`);
    }
    expect(wrong).toEqual([]);
  });
});

describe('translate', () => {
  it.each([
    [1, '1 úkol', '1 task'],
    [3, '3 úkoly', '3 tasks'],
    [5, '5 úkolů', '5 tasks'],
    [0, '0 úkolů', '0 tasks'],
  ])('množné číslo pro %i', (count, cs, en) => {
    expect(translate('cs', 'count.tasks', { count })).toBe(cs);
    expect(translate('en', 'count.tasks', { count })).toBe(en);
  });

  it('dosadí parametry a neznámý klíč vrátí beze změny', () => {
    expect(translate('en', 'validation.tooLong', { max: 200 })).toBe(
      'The name can have at most 200 characters. Please shorten it.',
    );
    expect(translate('en', 'missing.key')).toBe('missing.key');
  });
});

describe('resolveLocale', () => {
  it('výslovná volba vyhrává, „systém“ podle jazyků prohlížeče', () => {
    expect(resolveLocale('en', ['cs-CZ'])).toBe('en');
    expect(resolveLocale('system', ['sk-SK', 'cs'])).toBe('cs');
    expect(resolveLocale('system', ['de-DE', 'en-US'])).toBe('en');
    expect(resolveLocale('system', [])).toBe('en');
  });
});

describe('data podle jazyka', () => {
  const today = '2026-12-04'; // pátek
  it.each([
    ['2026-12-01', 'overdue', 'Po termínu · 1. 12.', 'Overdue · Dec 1'],
    ['2026-12-04', 'today', 'Dnes', 'Today'],
    ['2026-12-05', 'tomorrow', 'Zítra', 'Tomorrow'],
    ['2026-12-07', 'week', 'Po 7. 12.', 'Mon Dec 7'],
    ['2026-12-11', 'later', '11. 12.', 'Dec 11'],
    ['2027-01-15', 'later', '15. 1. 2027', 'Jan 15, 2027'],
  ])('%s → %s', (due, kind, cs, en) => {
    expect(dueLabel(due, today, 'cs')).toEqual({ kind, text: cs });
    expect(dueLabel(due, today, 'en')).toEqual({ kind, text: en });
  });

  it('termín se nezmění podle časového pásma (formát v UTC)', () => {
    expect(shortDate('2026-12-31', 'cs')).toBe('31. 12.');
    expect(longDate('2026-11-16', 'cs')).toBe('po 16. 11. 2026');
    expect(longDate('2026-11-16', 'en')).toBe('Mon, Nov 16, 2026');
  });

  it('nadpis dne v Nadcházejících', () => {
    expect(dayHeading('2026-12-05', today, 'cs')).toBe('Zítra · so 5. 12.');
    expect(dayHeading('2026-12-07', today, 'cs')).toBe('Po 7. 12.');
    expect(dayHeading('2026-12-05', today, 'en')).toBe('Tomorrow · Sat Dec 5');
  });
});

describe('F2: souhrn opakování', () => {
  it.each([
    [
      { unit: 'week', interval: 1, weekdays: [1, 5], from: 'due' },
      'Každý týden v po a pá',
      'Every week on Mon and Fri',
    ],
    [
      { unit: 'day', interval: 3, from: 'done' },
      'Každé 3 dny od dokončení',
      'Every 3 days from completion',
    ],
    [{ unit: 'day', interval: 5, from: 'due' }, 'Každých 5 dní', 'Every 5 days'],
    [{ unit: 'day', interval: 1, from: 'due' }, 'Každý den', 'Every day'],
    [
      { unit: 'month', interval: 1, monthDay: 31, from: 'due' },
      'Každý měsíc 31.',
      'Every month on day 31',
    ],
    [
      { unit: 'week', interval: 2, weekdays: [1, 3, 5], from: 'due' },
      'Každé 2 týdny v po, st a pá',
      'Every 2 weeks on Mon, Wed, and Fri',
    ],
    [
      { unit: 'week', interval: 1, weekdays: [1, 2, 3, 4, 5], from: 'due' },
      'Pracovní dny',
      'Weekdays',
    ],
  ])('%j', (repeat, cs, en) => {
    const rule = /** @type {any} */ (repeat);
    expect(repeatSummary(rule, 'cs')).toBe(cs);
    expect(repeatSummary(rule, 'en')).toBe(en);
  });

  it('chybějící den týdne a den v měsíci se doplní z termínu (úterý 8. 12. 2026)', () => {
    expect(repeatSummary({ unit: 'week', interval: 1, from: 'due' }, 'cs', '2026-12-08')).toBe(
      'Každý týden v út',
    );
    expect(repeatSummary({ unit: 'month', interval: 2, from: 'due' }, 'en', '2026-12-08')).toBe(
      'Every 2 months on day 8',
    );
  });

  it('datum do věty má den v týdnu', () => {
    expect(weekdayDate('2026-12-11', 'cs', '2026-12-08')).toBe('pá 11. 12.');
    expect(weekdayDate('2026-12-11', 'en', '2026-12-08')).toBe('Fri, Dec 11');
  });
});
