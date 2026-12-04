import { describe, expect, it } from 'vitest';
import { highlight, searchTerms, snippet, termPattern } from '../src/index.js';

const matches = (term, text) => new RegExp(termPattern(term), 'i').test(text);

describe('searchTerms', () => {
  it('splits on whitespace, lowercases, drops empties and caps at 5 terms', () => {
    expect(searchTerms('  Dlažba   KOUPELNA ')).toEqual(['dlažba', 'koupelna']);
    expect(searchTerms('a b c d e f g')).toHaveLength(5);
    expect(searchTerms('')).toEqual([]);
  });
});

describe('termPattern', () => {
  it.each([
    ['dlaz', 'Objednat dlažbu'],
    ['DLAŽ', 'dlazdice'],
    ['zlutou', 'Žluťoučký kůň'],
    ['kun', 'ŽLUŤOUČKÝ KŮŇ'],
    ['rizek', 'Řízek'],
  ])('%j finds %j regardless of diacritics and case', (term, text) => {
    expect(matches(term, text)).toBe(true);
  });

  it('matches word prefixes inside words (Czech inflection: „dlaž“ → „dlažbu“)', () => {
    expect(matches('dlaž', 'Koupit dlažbu')).toBe(true);
    expect(matches('dlažba', 'Koupit dlažbu')).toBe(false);
  });

  it('treats regex characters literally', () => {
    expect(matches('c++', 'naučit se C++')).toBe(true);
    expect(matches('(a', 'x(a)')).toBe(true);
    expect(matches('.*', 'cokoli')).toBe(false);
  });
});

describe('snippet', () => {
  const note = `${'Začátek poznámky. '.repeat(10)}Ověřit dodací lhůtu dlažby u dvou prodejců. ${'Konec. '.repeat(20)}`;

  it('cuts a window around the first match with ellipses', () => {
    const text = snippet(note, ['dodaci'], 20);
    expect(text).toMatch(/^….*dodací lhůtu.*…$/);
    expect(text.length).toBeLessThan(50);
  });

  it('returns null when no term is in the text', () => {
    expect(snippet(note, ['koupelna'])).toBeNull();
  });
});

describe('highlight', () => {
  it('splits text into matching and non-matching parts that join back to the original', () => {
    const parts = highlight('Dlažba a dlaždice', ['dlaz']);
    expect(parts.filter((p) => p.match).map((p) => p.text)).toEqual(['Dlaž', 'dlaž']);
    expect(parts.map((p) => p.text).join('')).toBe('Dlažba a dlaždice');
  });

  it('returns the whole text unmarked without terms', () => {
    expect(highlight('abc', [])).toEqual([{ text: 'abc', match: false }]);
  });
});
