import { registerSW } from 'virtual:pwa-register';
import { showToast } from '../features/undo/store.js';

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
        message: 'Je připravená nová verze Onwardu.',
        action: { label: 'Načíst', run: () => updateServiceWorker(true) },
      });
    },
    onOfflineReady() {
      showToast({ message: 'Onward teď funguje i bez připojení.' });
    },
  });
}
