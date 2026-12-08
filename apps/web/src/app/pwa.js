import { registerSW } from 'virtual:pwa-register';
import { showToast } from '../features/undo/store.js';
import { t } from '../i18n/index.js';
import { usePwaUpdate } from './pwaUpdate.js';

/** TS57: jak často se ptát serveru na novou verzi (nainstalovaná PWA může běžet dny). */
export const UPDATE_CHECK_MS = 60 * 60 * 1000;

/**
 * N7: registrace service workeru (jen v produkčním buildu; ve vývoji by Vite
 * a uložená stará verze aplikace bojovaly o stejné soubory).
 *
 * Nová verze se nenačte sama uprostřed práce: uživatel dostane trvalou lištu
 * s tlačítkem „Načíst“ a rozhodne, kdy stránku obnovit. TS57: o novou verzi se aplikace
 * hlásí i sama každou hodinu (prohlížeč to jinak dělá jen při navigaci).
 */
export function setupPwa() {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  const updateServiceWorker = registerSW({
    onNeedRefresh() {
      usePwaUpdate.setState({ apply: () => void updateServiceWorker(true) });
    },
    onOfflineReady() {
      showToast({ message: t('pwa.offlineReady') });
    },
    onRegisteredSW(_url, registration) {
      if (!registration) return;
      setInterval(() => {
        // Bez sítě by kontrola jen skončila chybou; zkusí se při dalším intervalu.
        if (navigator.onLine && !registration.installing) registration.update().catch(() => {});
      }, UPDATE_CHECK_MS);
    },
  });
}
