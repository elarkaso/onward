import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Jeden kontejner MongoDB (replica set) pro všechny testovací soubory.
    globalSetup: ['./test/global-setup.js'],
    testTimeout: 30_000,
    hookTimeout: 120_000,
  },
});
