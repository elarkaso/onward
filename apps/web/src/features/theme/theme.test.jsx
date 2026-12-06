import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemeSwitcher } from './ThemeSwitcher.jsx';
import { THEMES, THEME_STORAGE_KEY, resolveTheme, useThemeStore, useThemeSync } from './theme.js';

/**
 * Řízený `prefers-color-scheme`: test může „přepnout systém“ za běhu.
 * @param {boolean} dark
 */
function mockSystem(dark) {
  /** @type {Set<() => void>} */
  const listeners = new Set();
  const media = {
    matches: dark,
    addEventListener: (/** @type {string} */ _type, /** @type {() => void} */ fn) =>
      listeners.add(fn),
    removeEventListener: (/** @type {string} */ _type, /** @type {() => void} */ fn) =>
      listeners.delete(fn),
  };
  vi.spyOn(window, 'matchMedia').mockImplementation(
    () => /** @type {MediaQueryList} */ (/** @type {unknown} */ (media)),
  );
  return {
    set(next) {
      media.matches = next;
      act(() => listeners.forEach((fn) => fn()));
    },
  };
}

function App() {
  useThemeSync();
  return <ThemeSwitcher />;
}

const theme = () => document.documentElement.dataset.theme;

beforeEach(() => {
  localStorage.clear();
  useThemeStore.setState({ preference: 'system' });
  delete document.documentElement.dataset.theme;
});
afterEach(() => vi.restoreAllMocks());

describe('resolveTheme', () => {
  it.each(
    /** @type {[import('./theme.js').ThemePreference, boolean, string][]} */ ([
      ['system', false, THEMES.light],
      ['system', true, THEMES.dark],
      ['light', true, THEMES.light],
      ['dark', false, THEMES.dark],
    ]),
  )('%s with system dark=%s → %s', (preference, dark, expected) => {
    expect(resolveTheme(preference, dark)).toBe(expected);
  });
});

describe('ThemeSwitcher + useThemeSync', () => {
  it('follows the system by default, including a change while the app runs', () => {
    const system = mockSystem(false);
    render(<App />);
    expect(screen.getByRole('radio', { name: 'Systém' })).toBeChecked();
    expect(theme()).toBe(THEMES.light);
    system.set(true);
    expect(theme()).toBe(THEMES.dark);
  });

  it('an explicit choice wins over the system and is remembered on this device', async () => {
    const system = mockSystem(false);
    render(<App />);
    await userEvent.click(screen.getByRole('radio', { name: 'Tmavé' }));
    expect(theme()).toBe(THEMES.dark);
    expect(JSON.parse(localStorage.getItem(THEME_STORAGE_KEY)).state.preference).toBe('dark');

    // Systém se přepne na světlý, ale explicitní volba platí dál.
    system.set(false);
    expect(theme()).toBe(THEMES.dark);
  });

  it('is a labelled radio group operable with arrow keys', async () => {
    mockSystem(false);
    render(<App />);
    expect(screen.getByRole('radiogroup', { name: 'Vzhled' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('radio', { name: 'Světlé' }));
    await userEvent.keyboard('{ArrowRight}');
    expect(screen.getByRole('radio', { name: 'Tmavé' })).toBeChecked();
    expect(theme()).toBe(THEMES.dark);
  });
});
