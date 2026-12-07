import { afterEach, describe, expect, it } from 'vitest';
import { addDays, dueKind, localDateString, msUntilNextLocalDay } from '../src/index.js';

const HOUR = 3_600_000;
const initialZone = process.env.TZ;

/** Časové pásmo procesu se mění za běhu (Node přepočítá pásmo při každém přiřazení `TZ`). */
const inZone = (zone) => {
  process.env.TZ = zone;
};

afterEach(() => {
  if (initialZone === undefined) delete process.env.TZ;
  else process.env.TZ = initialZone;
});

// Nejen Praha: západ od UTC, východ od UTC a pásmo, kde letní čas začíná na jaře na jižní polokouli.
const ZONES = ['Europe/Prague', 'America/Los_Angeles', 'Pacific/Auckland', 'Pacific/Kiritimati'];

describe.each(ZONES)('localDateString in %s', (zone) => {
  it('uses the local calendar day, not the UTC one', () => {
    inZone(zone);
    // Půlnoc a těsně před půlnocí místního času: UTC datum může být o den jinde.
    expect(localDateString(new Date(2026, 5, 15, 0, 0, 0))).toBe('2026-06-15');
    expect(localDateString(new Date(2026, 5, 15, 23, 59, 59, 999))).toBe('2026-06-15');
    expect(localDateString(new Date(2026, 5, 16, 0, 0, 0))).toBe('2026-06-16');
  });

  it('pads month and day and rolls over the year', () => {
    inZone(zone);
    expect(localDateString(new Date(2027, 0, 5, 12))).toBe('2027-01-05');
    expect(localDateString(new Date(2026, 11, 31, 23, 59))).toBe('2026-12-31');
    expect(localDateString(new Date(2027, 0, 1, 0, 0))).toBe('2027-01-01');
  });
});

describe('localDateString follows the zone of the instant', () => {
  it('the same instant is a different day in Los Angeles and Auckland', () => {
    const instant = new Date('2026-12-07T09:00:00Z');
    inZone('America/Los_Angeles'); // UTC−8: 01:00 téhož dne
    expect(localDateString(instant)).toBe('2026-12-07');
    inZone('Pacific/Auckland'); // UTC+13: 22:00 téhož dne
    expect(localDateString(instant)).toBe('2026-12-07');
    const evening = new Date('2026-12-07T20:00:00Z');
    inZone('America/Los_Angeles'); // 12:00
    expect(localDateString(evening)).toBe('2026-12-07');
    inZone('Pacific/Auckland'); // 09:00 následujícího dne
    expect(localDateString(evening)).toBe('2026-12-08');
  });
});

describe('addDays', () => {
  it.each(ZONES)('does not depend on the zone or DST (%s)', (zone) => {
    inZone(zone);
    // Dny s přechodem na letní čas a zpět v Los Angeles (8. 3., 1. 11.) i v Aucklandu (27. 9., 4. 4.).
    expect(addDays('2026-03-08', 1)).toBe('2026-03-09');
    expect(addDays('2026-03-07', 2)).toBe('2026-03-09');
    expect(addDays('2026-11-01', 1)).toBe('2026-11-02');
    expect(addDays('2026-11-02', -1)).toBe('2026-11-01');
    expect(addDays('2026-09-27', 1)).toBe('2026-09-28');
    expect(addDays('2027-04-04', -1)).toBe('2027-04-03');
    expect(addDays('2026-03-08', 7)).toBe('2026-03-15');
    expect(addDays('2026-03-08', 0)).toBe('2026-03-08');
  });

  it('crosses month and year ends and leap days', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2027-01-01', -1)).toBe('2026-12-31');
    expect(addDays('2027-02-28', 1)).toBe('2027-03-01');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2028-02-29', 1)).toBe('2028-03-01');
    expect(addDays('2026-01-31', 30)).toBe('2026-03-02');
    expect(addDays('2026-12-04', 90)).toBe('2027-03-04');
  });

  it('composes with localDateString around local midnight', () => {
    inZone('Pacific/Auckland');
    const lateEvening = new Date(2026, 8, 26, 23, 30); // den před jarním posunem času
    expect(addDays(localDateString(lateEvening), 1)).toBe('2026-09-27');
    expect(localDateString(new Date(lateEvening.getTime() + HOUR))).toBe('2026-09-27');
  });
});

describe('dueKind', () => {
  it.each(ZONES)('is independent of the zone on DST days (%s)', (zone) => {
    inZone(zone);
    expect(dueKind('2026-03-09', '2026-03-08')).toBe('tomorrow');
    expect(dueKind('2026-03-08', '2026-03-08')).toBe('today');
    expect(dueKind('2026-03-07', '2026-03-08')).toBe('overdue');
    expect(dueKind('2026-03-14', '2026-03-08')).toBe('week');
    expect(dueKind('2026-03-15', '2026-03-08')).toBe('later');
    expect(dueKind('2026-11-02', '2026-11-01')).toBe('tomorrow');
  });
});

describe('msUntilNextLocalDay', () => {
  it('counts to the next local midnight', () => {
    inZone('America/Los_Angeles');
    expect(msUntilNextLocalDay(new Date(2026, 5, 15, 23, 0))).toBe(HOUR);
    expect(msUntilNextLocalDay(new Date(2026, 5, 15, 0, 0))).toBe(24 * HOUR);
    expect(msUntilNextLocalDay(new Date(2026, 5, 15, 23, 59, 59, 999))).toBe(1);
  });

  it('a day with DST has 23 or 25 hours, in the northern and the southern hemisphere', () => {
    inZone('America/Los_Angeles');
    expect(msUntilNextLocalDay(new Date(2026, 2, 8, 0, 0))).toBe(23 * HOUR); // jaro vpřed
    expect(msUntilNextLocalDay(new Date(2026, 10, 1, 0, 0))).toBe(25 * HOUR); // podzim zpět
    inZone('Pacific/Auckland');
    expect(msUntilNextLocalDay(new Date(2026, 8, 27, 0, 0))).toBe(23 * HOUR);
    expect(msUntilNextLocalDay(new Date(2027, 3, 4, 0, 0))).toBe(25 * HOUR);
    inZone('Europe/Prague');
    expect(msUntilNextLocalDay(new Date(2026, 2, 29, 0, 0))).toBe(23 * HOUR);
    expect(msUntilNextLocalDay(new Date(2026, 9, 25, 0, 0))).toBe(25 * HOUR);
  });

  it('the instant it returns is exactly the first moment of the next local date', () => {
    for (const zone of ZONES) {
      inZone(zone);
      for (const start of [
        new Date(2026, 2, 8, 22),
        new Date(2026, 10, 1, 1),
        new Date(2026, 8, 26, 12),
      ]) {
        const before = localDateString(start);
        const boundary = new Date(start.getTime() + msUntilNextLocalDay(start));
        expect(localDateString(new Date(boundary.getTime() - 1))).toBe(before);
        expect(localDateString(boundary)).toBe(addDays(before, 1));
      }
    }
  });
});
