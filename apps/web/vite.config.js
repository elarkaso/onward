import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

/**
 * N7: PWA. Service worker (Workbox) uloží aplikaci (HTML, JS, CSS, písmo, ikony),
 * takže se otevře i bez sítě. Data z API service worker NEUKLÁDÁ: o ta se stará
 * TanStack Query (persistovaná cache v IndexedDB), který ví, co je čerstvé.
 */
const pwa = VitePWA({
  registerType: 'prompt', // novou verzi načte až uživatel (neruší rozdělanou práci)
  injectRegister: false, // registraci řídí src/app/pwa.js
  includeAssets: ['icons/icon.svg', 'icons/apple-touch-icon.png'],
  manifest: {
    name: 'Onward',
    short_name: 'Onward',
    description: 'Osobní seznam úkolů s projekty, oddíly a pod-úkoly.',
    lang: 'cs',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: '#FAF8F7', // canvas světlého tématu (tokens: neutral.50)
    theme_color: '#FAF8F7',
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
      {
        src: '/icons/icon-maskable-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  },
  workbox: {
    globPatterns: ['**/*.{js,css,html,svg,png,woff2,webmanifest}'],
    // SPA: všechny adresy (/p/…, /dnes) obslouží index.html, API nikdy.
    navigateFallback: '/index.html',
    navigateFallbackDenylist: [/^\/api\//],
    cleanupOutdatedCaches: true,
  },
});

export default defineConfig({
  plugins: [react(), pwa],
  server: {
    port: 5173,
    proxy: { '/api': process.env.API_URL ?? 'http://localhost:3000' },
  },
  // `vite preview` (produkční build se service workerem) používá stejnou proxy.
  preview: {
    proxy: { '/api': process.env.API_URL ?? 'http://localhost:3000' },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.js'],
    css: { modules: { classNameStrategy: 'non-scoped' } },
    restoreMocks: true,
  },
});
