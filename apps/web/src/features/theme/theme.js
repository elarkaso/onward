import { useEffect } from 'react';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

/**
 * N1: volba vzhledu. Uloží se v zařízení (localStorage), ne na serveru, protože
 * telefon v noci a monitor v kanceláři chtějí často jiné téma (vize 7.1).
 *
 * Téma = atribut `data-theme` na `<html>`; barvy přepnou bloky v `tokens.css`.
 * Komponenty se nemění.
 */
export const THEME_STORAGE_KEY = 'onward.theme';

/** Id témat z `tokens/themes/*.json`. */
export const THEMES = { light: 'onward-red-light', dark: 'onward-red-dark' };

/** @typedef {'system' | 'light' | 'dark'} ThemePreference */
export const THEME_OPTIONS = /** @type {const} */ ([
  { id: 'system', labelKey: 'theme.system' },
  { id: 'light', labelKey: 'theme.light' },
  { id: 'dark', labelKey: 'theme.dark' },
]);

export const useThemeStore = create(
  persist(
    (set) => ({
      /** @type {ThemePreference} */
      preference: 'system',
      /** @param {ThemePreference} preference */
      setPreference: (preference) => set({ preference }),
    }),
    { name: THEME_STORAGE_KEY },
  ),
);

/**
 * Výsledné téma podle volby a nastavení systému.
 * @param {ThemePreference} preference
 * @param {boolean} systemDark `prefers-color-scheme: dark`
 */
export function resolveTheme(preference, systemDark) {
  if (preference === 'dark') return THEMES.dark;
  if (preference === 'light') return THEMES.light;
  return systemDark ? THEMES.dark : THEMES.light;
}

/** Nastaví téma na `<html>` a barvu lišty prohlížeče na mobilu (`theme-color`). */
export function applyTheme(themeId, root = document.documentElement) {
  if (root.dataset.theme === themeId) return;
  root.dataset.theme = themeId;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute(
      'content',
      getComputedStyle(root).getPropertyValue('--color-bg-canvas').trim(),
    );
  }
}

const DARK_QUERY = '(prefers-color-scheme: dark)';

/**
 * Drží `data-theme` v souladu s volbou. Při volbě „Systém“ sleduje i změnu
 * nastavení operačního systému za běhu (např. automatický noční režim).
 */
export function useThemeSync() {
  const preference = useThemeStore((s) => s.preference);
  useEffect(() => {
    const media = window.matchMedia(DARK_QUERY);
    const update = () => applyTheme(resolveTheme(preference, media.matches));
    update();
    if (preference !== 'system') return undefined;
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, [preference]);
}
