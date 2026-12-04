import { registerSW } from 'virtual:pwa-register';
import { showToast } from '../features/undo/store.js';
import { t } from '../i18n/index.js';

/**
 * N7: registrace service workeru (jen v produkčním buildu; ve vývoji by Vite
 * a uložená stará verze aplikace bojovaly o stejné soubory).
 *
 * Nová verze se nenačte sama uprostřed práce: uživatel dostane toast
 * s tlačítkem „Načíst“ a rozhodne, kdy stránku obnovit.
 */
export function setupPwa() {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  const updateServiceWorker = registerSW({
    onNeedRefresh() {
      showToast({
        message: t('pwa.updateReady'),
        action: { label: t('pwa.reload'), run: () => updateServiceWorker(true) },
      });
    },
    onOfflineReady() {
      showToast({ message: t('pwa.offlineReady') });
    },
  });
}
