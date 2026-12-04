import { useSyncExternalStore } from 'react';

/** @param {string} query */
export function useMediaQuery(query) {
  return useSyncExternalStore(
    (notify) => {
      const list = window.matchMedia?.(query);
      list?.addEventListener?.('change', notify);
      return () => list?.removeEventListener?.('change', notify);
    },
    () => window.matchMedia?.(query).matches ?? false,
    () => false,
  );
}

/** Mobil < 768 px (S2 jen nejvyšší úroveň, FAB, celoobrazovkový detail). */
export const useIsMobile = () => useMediaQuery('(max-width: 767px)');
/** Desktop ≥ 1200 px (stálý postranní panel). */
export const useIsDesktop = () => useMediaQuery('(min-width: 1200px)');
