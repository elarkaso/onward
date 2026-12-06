import { create } from 'zustand';
import { persist } from 'zustand/middleware';

/**
 * N23: kolik dní dopředu ukazuje „Nadcházející“. Server umí 1–90, nabízí se 7, 14 a 30.
 * Je to volba zobrazení v tomto zařízení (jako motiv a řazení projektu), proto localStorage.
 */
export const UPCOMING_RANGES = /** @type {const} */ ([7, 14, 30]);
export const DEFAULT_UPCOMING_DAYS = 14;

/** @param {unknown} days */
export const isUpcomingRange = (days) => UPCOMING_RANGES.some((range) => range === days);

export const useUpcomingRangeStore = create(
  persist(
    (set) => ({
      days: DEFAULT_UPCOMING_DAYS,
      /** @param {number} days */
      setDays: (days) => set({ days: isUpcomingRange(days) ? days : DEFAULT_UPCOMING_DAYS }),
    }),
    {
      name: 'onward.upcomingRange',
      // Ručně upravená nebo stará hodnota se nikdy nedostane do URL.
      merge: (saved, current) => ({
        ...current,
        days: isUpcomingRange(/** @type {any} */ (saved)?.days)
          ? /** @type {any} */ (saved).days
          : DEFAULT_UPCOMING_DAYS,
      }),
    },
  ),
);
