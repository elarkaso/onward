import { create } from 'zustand';
import { persist } from 'zustand/middleware';

/**
 * Nastavení psaní a zkratek, uložené v localStorage: vypínač jednoklávesových zkratek (WCAG 2.1.4)
 * a rozpoznávání termínu a priority v názvu nového úkolu (N10).
 */
export const useShortcutSettings = create(
  persist(
    (set) => ({
      singleKeys: true,
      setSingleKeys: (singleKeys) => set({ singleKeys }),
      quickParse: true,
      setQuickParse: (quickParse) => set({ quickParse }),
    }),
    { name: 'onward.shortcuts' },
  ),
);
