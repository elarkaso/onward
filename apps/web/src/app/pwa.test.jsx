import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { showToast } from '../features/undo/store.js';
import { ConnectionStatus } from './ConnectionStatus.jsx';
import { UPDATE_CHECK_MS, setupPwa } from './pwa.js';
import { usePwaUpdate } from './pwaUpdate.js';

/** Náhrada `virtual:pwa-register`: test volá háčky, které by volal service worker. */
const sw = vi.hoisted(() => ({ options: /** @type {any} */ (null), update: vi.fn() }));
vi.mock('virtual:pwa-register', () => ({
  registerSW: (options) => {
    sw.options = options;
    return sw.update;
  },
}));

beforeEach(() => {
  vi.stubEnv('PROD', true);
  Object.defineProperty(navigator, 'serviceWorker', { value: {}, configurable: true });
  usePwaUpdate.setState({ apply: null });
  sw.options = null;
  sw.update = vi.fn();
  setupPwa();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  delete (/** @type {any} */ (navigator).serviceWorker);
});

const renderStatus = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ConnectionStatus />
    </QueryClientProvider>,
  );

describe('nová verze aplikace (TS57)', () => {
  it('lišta zůstane i po dalším toastu a „Načíst“ aktivuje novou verzi', async () => {
    renderStatus();
    expect(screen.queryByText('Je připravená nová verze Onwardu.')).toBeNull();
    act(() => sw.options.onNeedRefresh());
    expect(screen.getByText('Je připravená nová verze Onwardu.')).toBeTruthy();

    // Toast se stejným místem v UI ani čas lištu neschová.
    act(() => showToast({ message: 'Úkol smazán' }));
    expect(screen.getByText('Je připravená nová verze Onwardu.')).toBeTruthy();

    await userEvent.click(screen.getByRole('button', { name: 'Načíst' }));
    expect(sw.update).toHaveBeenCalledWith(true);
  });

  it('o novou verzi se hlásí každou hodinu, bez sítě ne', async () => {
    vi.useFakeTimers();
    sw.options = null;
    setupPwa();
    const registration = { update: vi.fn().mockResolvedValue(undefined), installing: null };
    sw.options.onRegisteredSW('/sw.js', registration);

    await vi.advanceTimersByTimeAsync(UPDATE_CHECK_MS - 1);
    expect(registration.update).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(registration.update).toHaveBeenCalledTimes(1);

    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    await vi.advanceTimersByTimeAsync(UPDATE_CHECK_MS);
    expect(registration.update).toHaveBeenCalledTimes(1);
    online.mockRestore();

    // Selhání kontroly (výpadek serveru) se nepropíše jako neošetřená chyba.
    registration.update.mockRejectedValueOnce(new Error('offline'));
    await vi.advanceTimersByTimeAsync(UPDATE_CHECK_MS);
    expect(registration.update).toHaveBeenCalledTimes(2);
  });
});
