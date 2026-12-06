import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';
import { clearCommands } from '../app/commandQueue.js';

afterEach(async () => {
  cleanup();
  await clearCommands(); // každý test začíná s prázdnou frontou
});

// jsdom nezná matchMedia ani ResizeObserver; stačí rozhraní bez chování (desktop).
if (!window.matchMedia) {
  window.matchMedia = (query) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent: () => false,
  });
}
if (!window.ResizeObserver) {
  window.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}
if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => {};

// Testy píší očekávané texty česky; jsdom hlásí jazyk en-US, proto čeština napevno (N8).
import { useLocaleStore } from '../i18n/index.js';
useLocaleStore.setState({ preference: 'cs' });
afterEach(() => useLocaleStore.setState({ preference: 'cs' }));
