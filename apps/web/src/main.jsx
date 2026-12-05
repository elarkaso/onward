import './zod-config.js'; // první: schémata domény se vytvoří až po vypnutí JIT (CSP, TS1)
import '@fontsource-variable/inter';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router/dom';
import { IconSprite } from './ui/Icon.jsx';
import { persistOptions } from './app/persist.js';
import { setupPwa } from './app/pwa.js';
import { queryClient } from './app/queryClient.js';
import { router } from './app/router.jsx';
import { useThemeSync } from './features/theme/theme.js';
import { useLocaleSync } from './i18n/index.js';
import './styles/tokens.css';
import './styles/global.css';

/** Téma a jazyk (`<html lang>`) platí pro všechny obrazovky včetně přihlášení. */
function ThemeSync() {
  useThemeSync();
  useLocaleSync();
  return null;
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    {/* N7: data a čekající změny se ukládají v zařízení; po obnovení se fronta odešle. */}
    <PersistQueryClientProvider
      client={queryClient}
      persistOptions={persistOptions}
      onSuccess={() => queryClient.resumePausedMutations()}
    >
      <ThemeSync />
      <IconSprite />
      <RouterProvider router={router} />
    </PersistQueryClientProvider>
  </StrictMode>,
);

setupPwa();
