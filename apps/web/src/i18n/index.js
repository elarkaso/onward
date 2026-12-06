import { useCallback, useEffect } from 'react';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { messages } from './messages/index.js';

/**
 * N8: vícejazyčné rozhraní bez knihovny.
 *
 * - Texty jsou v katalozích `messages/*.js` po jmenných prostorech
 *   (`{ cs: { 'sidebar.today': 'Dnes' }, en: { 'sidebar.today': 'Today' } }`).
 * - `{name}` v textu se nahradí parametrem.
 * - Množné číslo: hodnota je objekt podle kategorií `Intl.PluralRules`
 *   (čeština `one` / `few` / `other`, angličtina `one` / `other`), vybere se podle `count`.
 * - Chybějící text v angličtině spadne na češtinu, chybějící klíč vrátí klíč (je vidět hned).
 */

export const LOCALES = /** @type {const} */ (['cs', 'en']);
export const LOCALE_STORAGE_KEY = 'onward.locale';

/** @typedef {'system' | 'cs' | 'en'} LocalePreference */

/** Jazyk podle volby; „Systém“ = čeština pro české prohlížeče, jinak angličtina. */
export function resolveLocale(preference, languages = globalThis.navigator?.languages ?? []) {
  if (preference === 'cs' || preference === 'en') return preference;
  return languages.some((lang) => lang.toLowerCase().startsWith('cs')) ? 'cs' : 'en';
}

export const useLocaleStore = create(
  persist(
    (set) => ({
      /** @type {LocalePreference} */
      preference: 'system',
      /** @param {LocalePreference} preference */
      setPreference: (preference) => set({ preference }),
    }),
    { name: LOCALE_STORAGE_KEY },
  ),
);

const pluralRules = Object.fromEntries(LOCALES.map((l) => [l, new Intl.PluralRules(l)]));

/**
 * Přeloží klíč v daném jazyce.
 * @param {'cs' | 'en'} locale
 * @param {string} key
 * @param {Record<string, unknown>} [params]
 */
export function translate(locale, key, params = {}) {
  let message = messages[locale]?.[key] ?? messages.cs[key];
  if (message === undefined) return key;
  if (typeof message === 'object') {
    const category = pluralRules[locale].select(Number(params.count ?? 0));
    message = message[category] ?? message.other;
  }
  return message.replace(/\{(\w+)\}/g, (match, name) =>
    params[name] === undefined ? match : String(params[name]),
  );
}

/** Aktuální jazyk mimo React (toasty z datové vrstvy, chybové hlášky). */
export function getLocale() {
  return resolveLocale(useLocaleStore.getState().preference);
}

/**
 * Překlad mimo komponenty. V komponentách používejte `useT()`, aby se po změně jazyka překreslily.
 * @param {string} key
 * @param {Record<string, unknown>} [params]
 */
export function t(key, params) {
  return translate(getLocale(), key, params);
}

/** Aktuální jazyk v komponentě (překreslí se při změně volby). */
export function useLocale() {
  const preference = useLocaleStore((s) => s.preference);
  return resolveLocale(preference);
}

/**
 * `const t = useT();` → `t('sidebar.today')`.
 * @returns {(key: string, params?: Record<string, unknown>) => string}
 */
export function useT() {
  const locale = useLocale();
  return useCallback((key, params) => translate(locale, key, params), [locale]);
}

/** Drží `<html lang>` podle jazyka (čtečky obrazovky, dělení slov, kontrola pravopisu). */
export function useLocaleSync() {
  const locale = useLocale();
  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);
}
