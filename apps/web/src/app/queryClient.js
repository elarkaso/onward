import { QueryClient, onlineManager } from '@tanstack/react-query';
import { setUnauthorizedHandler } from '../api/client.js';
import { registerCommandDefaults } from '../api/useCommand.js';
import { signOutOnUnauthorized } from '../features/auth/session.js';
import { OFFLINE_MAX_AGE } from './persist.js';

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

// 401 mimo přihlášení: smazat data z paměti i ze zařízení a nechat AuthGate přesměrovat na /login (TS3).
setUnauthorizedHandler((code) => signOutOnUnauthorized(queryClient, code));
