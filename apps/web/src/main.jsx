import '@fontsource-variable/inter';
import { QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router/dom';
import { IconSprite } from './ui/Icon.jsx';
import { queryClient } from './app/queryClient.js';
import { router } from './app/router.jsx';
import { useThemeSync } from './features/theme/theme.js';
import './styles/tokens.css';
import './styles/global.css';

/** Téma platí pro všechny obrazovky včetně přihlášení. */
function ThemeSync() {
  useThemeSync();
  return null;
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <ThemeSync />
      <IconSprite />
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
