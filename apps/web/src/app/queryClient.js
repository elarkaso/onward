import { QueryClient, onlineManager } from '@tanstack/react-query';
import { setUnauthorizedHandler } from '../api/client.js';
import { keys } from '../api/keys.js';
import { registerCommandDefaults } from '../api/useCommand.js';

/** Jak dlouho drží zařízení data pro práci offline (N7). */
export const OFFLINE_MAX_AGE = 7 * 24 * 60 * 60 * 1000;

export function createQueryClient() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        refetchOnWindowFocus: true,
        retry: 1,
        // Data, která nikdo nezobrazuje, zůstanou v paměti (a tím i v uložené cache),
        // aby se aplikace dala otevřít offline i po týdnu.
        gcTime: OFFLINE_MAX_AGE,
      },
    },
  });
  registerCommandDefaults(queryClient);
  return queryClient;
}

export const queryClient = createQueryClient();

// TanStack Query předpokládá při startu „online“; aplikace otevřená bez sítě
// by pak zbytečně zkoušela odesílat. Výchozí stav vezmeme z prohlížeče.
if (typeof navigator !== 'undefined') onlineManager.setOnline(navigator.onLine);

// 401 mimo přihlášení: zahodit data a nechat AuthGate přesměrovat na /login.
setUnauthorizedHandler(() => {
  queryClient.setQueryData(keys.me, null);
});
