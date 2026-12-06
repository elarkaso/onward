import boot from '../public/boot.js?raw';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resolveTheme, useThemeStore } from './features/theme/theme.js';
import { resolveLocale, useLocaleStore } from './i18n/index.js';

/**
 * TS1: `public/boot.js` nastaví téma a jazyk před prvním vykreslením. Je mimo bundle (CSP bez
 * inline skriptu), takže logiku `resolveTheme()` a `resolveLocale()` opakuje. Test hlídá, že
 * se obě kopie neliší, a to nad stejným zápisem do localStorage, jaký dělá aplikace.
 */

/** @param {{ systemDark: boolean, languages: string[] }} options */
function runBoot({ systemDark, languages }) {
  vi.spyOn(window, 'matchMedia').mockImplementation(
    (query) =>
      /** @type {MediaQueryList} */ (
        /** @type {unknown} */ ({
          matches: systemDark && query === '(prefers-color-scheme: dark)',
        })
      ),
  );
  vi.spyOn(Navigator.prototype, 'languages', 'get').mockReturnValue(languages);
  const root = document.documentElement;
  root.dataset.theme = 'before';
  root.lang = 'before';
  new Function(boot)();
  return { theme: root.dataset.theme, lang: root.lang };
}

afterEach(() => {
  useThemeStore.getState().setPreference('system');
  localStorage.clear();
});

describe('public/boot.js (TS1)', () => {
  const themeCases = /** @type {const} */ (['system', 'light', 'dark']).flatMap((pref) =>
    [true, false].map((systemDark) => /** @type {const} */ ([pref, systemDark])),
  );
  it.each(themeCases)('theme %s, system dark %s = resolveTheme()', (pref, systemDark) => {
    useThemeStore.getState().setPreference(pref);
    expect(runBoot({ systemDark, languages: [] }).theme).toBe(resolveTheme(pref, systemDark));
  });

  const localeCases = /** @type {const} */ (['system', 'cs', 'en']).flatMap((pref) =>
    /** @type {string[][]} */ ([['cs-CZ', 'en'], ['en-US'], ['de-DE', 'CS'], []]).map(
      (languages) => /** @type {const} */ ([pref, languages]),
    ),
  );
  it.each(localeCases)('language %s, browser %j = resolveLocale()', (pref, languages) => {
    useLocaleStore.getState().setPreference(pref);
    expect(runBoot({ systemDark: false, languages }).lang).toBe(resolveLocale(pref, languages));
  });

  it('keeps the defaults from index.html when the stored value is broken', () => {
    localStorage.setItem('onward.theme', '{');
    expect(runBoot({ systemDark: true, languages: [] })).toEqual({
      theme: 'before',
      lang: 'before',
    });
  });
});
