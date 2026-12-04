import { create } from 'zustand';
import { persist } from 'zustand/middleware';

/**
 * N9: řazení a „Skrýt dokončené“ pro každý projekt zvlášť. Jde o volbu zobrazení
 * v tomto zařízení (jako motiv), proto localStorage, ne server.
 * @typedef {{ sort: 'manual' | 'due' | 'priority', hideDone: boolean }} ProjectViewPrefs
 */

export const DEFAULT_VIEW_PREFS = /** @type {ProjectViewPrefs} */ ({
  sort: 'manual',
  hideDone: false,
});

export const useViewPrefsStore = create(
  persist(
    (set) => ({
      /** @type {Record<string, Partial<ProjectViewPrefs>>} */
      byProject: {},
      /** @param {string} projectId @param {Partial<ProjectViewPrefs>} patch */
      update: (projectId, patch) =>
        set((s) => ({
          byProject: { ...s.byProject, [projectId]: { ...s.byProject[projectId], ...patch } },
        })),
    }),
    { name: 'onward.projectView' },
  ),
);

/** @returns {ProjectViewPrefs} */
export function useViewPrefs(projectId) {
  const saved = useViewPrefsStore((s) => s.byProject[projectId]);
  return saved ? { ...DEFAULT_VIEW_PREFS, ...saved } : DEFAULT_VIEW_PREFS;
}
