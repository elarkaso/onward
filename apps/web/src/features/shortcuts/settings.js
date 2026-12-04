import { create } from 'zustand';
import { persist } from 'zustand/middleware';

/** Vypínač jednoklávesových zkratek (WCAG 2.1.4), uložený v localStorage. */
export const useShortcutSettings = create(
  persist(
    (set) => ({
      singleKeys: true,
      setSingleKeys: (singleKeys) => set({ singleKeys }),
    }),
    { name: 'onward.shortcuts' },
  ),
);
