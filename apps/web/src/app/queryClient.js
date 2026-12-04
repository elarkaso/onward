import { QueryClient } from '@tanstack/react-query';
import { setUnauthorizedHandler } from '../api/client.js';
import { keys } from '../api/keys.js';

export function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { refetchOnWindowFocus: true, retry: 1 },
    },
  });
}

export const queryClient = createQueryClient();

// 401 mimo přihlášení: zahodit data a nechat AuthGate přesměrovat na /login.
setUnauthorizedHandler(() => {
  queryClient.setQueryData(keys.me, null);
});
