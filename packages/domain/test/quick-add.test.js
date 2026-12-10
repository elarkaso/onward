import { describe, expect, it } from 'vitest';
import { parseQuickAdd } from '../src/index.js';

// 2026-12-04 je pátek.
const TODAY = '2026-12-04';
/** Výsledek bez `repeat: null` a `labels: []` (F2 a F3 mají vlastní testy níže). */
const parse = (text, today = TODAY) => {
  const { repeat, labels, ...result } = parseQuickAdd(text, today);
  return { ...result, ...(repeat ? { repeat } : {}), ...(labels.length ? { labels } : {}) };
};

describe('parseQuickAdd: priority', () => {
  it.each([
    ['!', 'low'],
    ['!!', 'medium'],
    ['!!!', 'high'],
  ])('"%s" → %s', (bangs, priority) => {
    const result = parse(`Zavolat ${bangs}`);
    expect(result).toEqual({
      title: 'Zavolat',
      due: null,
      priority,
      tokens: [{ kind: 'priority', text: bangs }],
    });
  });

  it('needs a whitespace-separated token and does not take 4+ bangs', () => {
    expect(parse('Ahoj!')).toEqual({ title: 'Ahoj!', due: null, priority: 'none', tokens: [] });
    expect(parse('Ahoj!!')).toMatchObject({ title: 'Ahoj!!', priority: 'none' });
    expect(parse('Ahoj !!!!')).toMatchObject({ title: 'Ahoj !!!!', priority: 'none' });
  });
});

describe('parseQuickAdd: relative and named days', () => {
  it.each([
    ['dnes', '2026-12-04'],
    ['Dnes', '2026-12-04'],
    ['today', '2026-12-04'],
    ['zítra', '2026-12-05'],
    ['zitra', '2026-12-05'],
    ['ZÍTRA', '2026-12-05'],
    ['tomorrow', '2026-12-05'],
    ['pozítří', '2026-12-06'],
    ['pozitri', '2026-12-06'],
    ['za 3 dny', '2026-12-07'],
    ['za 1 den', '2026-12-05'],
    ['za 5 dní', '2026-12-09'],
    ['za 5 dni', '2026-12-09'],
    ['za 10 dnů', '2026-12-14'],
    ['za 365 dní', '2027-12-04'],
    ['in 3 days', '2026-12-07'],
    ['in 1 day', '2026-12-05'],
    ['za týden', '2026-12-11'],
    ['za tyden', '2026-12-11'],
    ['in a week', '2026-12-11'],
    ['next week', '2026-12-11'],
  ])('"%s" → %s', (phrase, due) => {
    expect(parse(`Úkol ${phrase}`)).toEqual({
      title: 'Úkol',
      due,
      priority: 'none',
      tokens: [{ kind: 'due', text: phrase }],
    });
  });

  it.each(['za 0 dní', 'za 366 dní', 'in 0 days', 'za 1000 dní'])('"%s" is out of range', (p) => {
    expect(parse(`Úkol ${p}`).due).toBeNull();
  });
});

describe('parseQuickAdd: weekdays', () => {
  // dnes je pátek: nejbližší takový den striktně po dnešku
  it.each([
    ['pondělí', '2026-12-07'],
    ['pondeli', '2026-12-07'],
    ['úterý', '2026-12-08'],
    ['utery', '2026-12-08'],
    ['středa', '2026-12-09'],
    ['středu', '2026-12-09'],
    ['středy', '2026-12-09'],
    ['čtvrtek', '2026-12-10'],
    ['čtvrtka', '2026-12-10'],
    ['pátek', '2026-12-11'],
    ['pátku', '2026-12-11'],
    ['sobota', '2026-12-05'],
    ['sobotu', '2026-12-05'],
    ['soboty', '2026-12-05'],
    ['neděle', '2026-12-06'],
    ['neděli', '2026-12-06'],
    ['monday', '2026-12-07'],
    ['Tuesday', '2026-12-08'],
    ['wednesday', '2026-12-09'],
    ['thursday', '2026-12-10'],
    ['friday', '2026-12-11'],
    ['saturday', '2026-12-05'],
    ['sunday', '2026-12-06'],
  ])('"%s" → %s', (word, due) => {
    expect(parse(`Úkol ${word}`)).toMatchObject({ title: 'Úkol', due });
  });

  it('the same weekday as today means next week (+7), never today', () => {
    expect(parse('Úkol pátek').due).toBe('2026-12-11');
    expect(parse('Task on friday').due).toBe('2026-12-11');
  });

  it.each([
    ['v pátek', 'Úkol'],
    ['ve středu', 'Úkol'],
    ['do pátku', 'Úkol'],
    ['do čtvrtka', 'Úkol'],
    ['v pondělí', 'Úkol'],
    ['on monday', 'Úkol'],
    ['by friday', 'Úkol'],
    ['do zítra', 'Koupit'],
    ['by tomorrow', 'Buy'],
  ])('preposition in "%s" is stripped together with the token', (phrase, title) => {
    const result = parse(`${title} ${phrase}`);
    expect(result.title).toBe(title);
    expect(result.tokens).toEqual([{ kind: 'due', text: phrase }]);
  });

  it('does not take abbreviations that are also ordinary words', () => {
    // česky dvoupísmenné (po, ne…), anglicky třípísmenné (sun, sat, wed…)
    for (const word of [
      'po',
      'út',
      'st',
      'čt',
      'pá',
      'so',
      'ne',
      'mon',
      'wed',
      'fri',
      'sat',
      'sun',
    ]) {
      expect(parse(`Úkol ${word}`)).toEqual({
        title: `Úkol ${word}`,
        due: null,
        priority: 'none',
        tokens: [],
      });
    }
  });
});

describe('parseQuickAdd: dates', () => {
  it.each([
    ['2026-12-05', '2026-12-05'],
    ['2027-01-31', '2027-01-31'],
    ['5. 12.', '2026-12-05'],
    ['5.12.', '2026-12-05'],
    ['25. 12.', '2026-12-25'],
    ['5. 12. 2027', '2027-12-05'],
    ['5.12.2027', '2027-12-05'],
    ['5. prosince', '2026-12-05'],
    ['5. prosince 2027', '2027-12-05'],
    ['12. ledna', '2027-01-12'],
    ['3. února', '2027-02-03'],
    ['3. unora', '2027-02-03'],
    ['1. března', '2027-03-01'],
    ['1. brezna', '2027-03-01'],
    ['2. dubna', '2027-04-02'],
    ['2. května', '2027-05-02'],
    ['2. kvetna', '2027-05-02'],
    ['2. června', '2027-06-02'],
    ['2. cervna', '2027-06-02'],
    ['2. července', '2027-07-02'],
    ['2. cervence', '2027-07-02'],
    ['2. srpna', '2027-08-02'],
    ['2. září', '2027-09-02'],
    ['2. zari', '2027-09-02'],
    ['2. října', '2027-10-02'],
    ['2. rijna', '2027-10-02'],
    ['2. listopadu', '2027-11-02'],
    ['Dec 5', '2026-12-05'],
    ['December 5', '2026-12-05'],
    ['5 Dec', '2026-12-05'],
    ['Dec 5 2027', '2027-12-05'],
    ['5 December 2027', '2027-12-05'],
    ['Jan 3', '2027-01-03'],
    ['March 7', '2027-03-07'],
    ['sept 9', '2027-09-09'],
  ])('"%s" → %s', (phrase, due) => {
    expect(parse(`Úkol ${phrase}`)).toEqual({
      title: 'Úkol',
      due,
      priority: 'none',
      tokens: [{ kind: 'due', text: phrase }],
    });
  });

  it('strips do / by / on in front of a date', () => {
    expect(parse('Odevzdat do 5. 12.')).toMatchObject({ title: 'Odevzdat', due: '2026-12-05' });
    expect(parse('Odevzdat do 5. prosince 2027').tokens).toEqual([
      { kind: 'due', text: 'do 5. prosince 2027' },
    ]);
    expect(parse('Submit by Dec 5')).toMatchObject({ title: 'Submit', due: '2026-12-05' });
    expect(parse('Submit on 2026-12-05')).toMatchObject({ title: 'Submit', due: '2026-12-05' });
  });

  it('without a year picks the next occurrence on or after today (rollover)', () => {
    expect(parse('Úkol 4. 12.').due).toBe('2026-12-04'); // dnes
    expect(parse('Úkol 3. 12.').due).toBe('2027-12-03'); // letos už minulo
    expect(parse('Úkol 1. ledna', '2026-12-31').due).toBe('2027-01-01');
    expect(parse('Úkol 31. 12.', '2026-12-31').due).toBe('2026-12-31');
    expect(parse('Úkol 29. 2.', '2026-12-04').due).toBe('2028-02-29'); // přestupný rok
  });

  it('an explicit past year is kept (the task is simply overdue)', () => {
    expect(parse('Úkol 5. 12. 2020').due).toBe('2020-12-05');
  });

  it.each(['31. 2.', '31. února', '30. 2. 2027', '2027-02-30', '2026-13-01', '32. 1.', '0. 5.'])(
    'invalid date "%s" is not recognized',
    (phrase) => {
      const text = `Úkol ${phrase}`;
      expect(parse(text)).toEqual({ title: text, due: null, priority: 'none', tokens: [] });
    },
  );
});

describe('parseQuickAdd: combination and ordering', () => {
  it('the example from the spec', () => {
    expect(parse('Zavolat elektrikáři zítra !!')).toEqual({
      title: 'Zavolat elektrikáři',
      due: '2026-12-05',
      priority: 'medium',
      tokens: [
        { kind: 'due', text: 'zítra' },
        { kind: 'priority', text: '!!' },
      ],
    });
  });

  it('priority may precede the due date; tokens are in text order', () => {
    expect(parse('Zavolat elektrikáři !! zítra')).toEqual({
      title: 'Zavolat elektrikáři',
      due: '2026-12-05',
      priority: 'medium',
      tokens: [
        { kind: 'priority', text: '!!' },
        { kind: 'due', text: 'zítra' },
      ],
    });
  });

  it('works in English and with multi-word dues', () => {
    expect(parse('Call the electrician in 3 days !!!')).toMatchObject({
      title: 'Call the electrician',
      due: '2026-12-07',
      priority: 'high',
    });
    expect(parse('Odevzdat zprávu do 5. prosince 2027 !')).toMatchObject({
      title: 'Odevzdat zprávu',
      due: '2027-12-05',
      priority: 'low',
    });
  });

  it('takes at most one due date and one priority', () => {
    // druhý termín zůstane v názvu
    expect(parse('Úkol pátek zítra')).toMatchObject({
      title: 'Úkol pátek',
      due: '2026-12-05',
    });
    expect(parse('Úkol ! !!')).toMatchObject({ title: 'Úkol !', priority: 'medium' });
  });

  it('collapses whitespace around tokens and trims the title', () => {
    expect(parse('  Koupit mléko   zítra   !!  ')).toMatchObject({
      title: 'Koupit mléko',
      due: '2026-12-05',
      priority: 'medium',
    });
  });
});

describe('parseQuickAdd: what is NOT parsed', () => {
  it.each([
    'Zítra koupit mléko',
    'Koupit !! mléko',
    'Zavolat v pátek babičce',
    'Dnes je dobrý den a ne zítra večer',
    'Rozhodnout ne',
    'Dát do',
    'Ahoj!',
    'Koupit mléko',
    '',
    '   ',
  ])('leaves "%s" untouched', (text) => {
    expect(parse(text)).toEqual({ title: text, due: null, priority: 'none', tokens: [] });
  });

  it('only a trailing token counts: mid-sentence po / do / ne survive', () => {
    expect(parse('Jít do kina zítra')).toMatchObject({ title: 'Jít do kina', due: '2026-12-05' });
    expect(parse('Říct ne zítra')).toMatchObject({ title: 'Říct ne', due: '2026-12-05' });
  });
});

describe('parseQuickAdd: empty title rule', () => {
  it.each(['zítra', '!!', 'zítra !!', '!! zítra', 'do pátku', 'v pátek !!!', '2026-12-05'])(
    'keeps "%s" as the title when nothing would be left',
    (text) => {
      expect(parse(text)).toEqual({ title: text, due: null, priority: 'none', tokens: [] });
    },
  );
});

describe('parseQuickAdd: labels (F3)', () => {
  it('takes @labels anywhere, normalized and sorted, together with due date and priority', () => {
    expect(parseQuickAdd('Koupit @Nákup mléko zítra @doma !!', TODAY)).toEqual({
      title: 'Koupit mléko',
      due: '2026-12-05',
      priority: 'medium',
      repeat: null,
      labels: ['doma', 'nákup'],
      tokens: [
        { kind: 'label', text: '@Nákup' },
        { kind: 'label', text: '@doma' },
        { kind: 'due', text: 'zítra' },
        { kind: 'priority', text: '!!' },
      ],
    });
  });

  it('a trailing @label does not hide the due date before it', () => {
    expect(parse('Zavolat zítra @práce')).toMatchObject({
      title: 'Zavolat',
      due: '2026-12-05',
      labels: ['práce'],
    });
  });

  it('collapses duplicates and keeps the title when only labels are given', () => {
    expect(parse('Úkol @a @A')).toMatchObject({ title: 'Úkol', labels: ['a'] });
    expect(parse('@jen @štítky')).toEqual({
      title: '@jen @štítky',
      due: null,
      priority: 'none',
      tokens: [],
    });
  });

  it.each(['Napsat jan@firma.cz', 'Cena @ 5 Kč', 'Poznámka @a,b', 'Ahoj @@x'])(
    'leaves "%s" untouched',
    (text) => {
      expect(parse(text)).toEqual({ title: text, due: null, priority: 'none', tokens: [] });
    },
  );

  it('keeps labels over the per-task limit in the title', () => {
    const many = Array.from({ length: 12 }, (_, i) => `@l${i}`).join(' ');
    const result = parse(`Úkol ${many}`);
    expect(result.labels).toHaveLength(10);
    expect(result.title).toBe('Úkol @l10 @l11');
  });
});
