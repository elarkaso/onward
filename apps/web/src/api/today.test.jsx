import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RECHECK_MS, useToday } from './today.js';

const setVisibility = (state) =>
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
});
afterEach(() => {
  setVisibility('visible');
  vi.useRealTimers();
});

describe('useToday (TS53)', () => {
  it('changes at the next local midnight and keeps ticking for the following days', () => {
    vi.setSystemTime(new Date(2026, 11, 4, 23, 59, 0));
    const { result } = renderHook(() => useToday());
    expect(result.current).toBe('2026-12-04');

    act(() => vi.advanceTimersByTime(59_000));
    expect(result.current).toBe('2026-12-04');
    act(() => vi.advanceTimersByTime(1_000));
    expect(result.current).toBe('2026-12-05');

    act(() => vi.advanceTimersByTime(24 * 3_600_000));
    expect(result.current).toBe('2026-12-06');
  });

  it('is correct after the computer slept through midnight, on return to the tab', () => {
    vi.setSystemTime(new Date(2026, 11, 4, 22, 0, 0));
    const { result } = renderHook(() => useToday());
    // Uspání: hodiny skočí o 9 hodin, časovač nepřijde.
    setVisibility('hidden');
    vi.setSystemTime(new Date(2026, 11, 5, 7, 0, 0));
    act(() => document.dispatchEvent(new Event('visibilitychange')));
    expect(result.current).toBe('2026-12-04'); // skrytá záložka se nepřekresluje
    setVisibility('visible');
    act(() => document.dispatchEvent(new Event('visibilitychange')));
    expect(result.current).toBe('2026-12-05');
  });

  it.each(['focus', 'pageshow'])('re-reads the date on %s', (type) => {
    vi.setSystemTime(new Date(2026, 11, 4, 12, 0, 0));
    const { result } = renderHook(() => useToday());
    vi.setSystemTime(new Date(2026, 11, 6, 12, 0, 0));
    act(() => window.dispatchEvent(new Event(type)));
    expect(result.current).toBe('2026-12-06');
  });

  it('never waits longer than an hour, so a changed clock or zone is noticed', () => {
    vi.setSystemTime(new Date(2026, 11, 4, 8, 0, 0));
    const { result } = renderHook(() => useToday());
    // Hodiny se posunou bez události (změna pásma, ruční nastavení): nejdéle za hodinu se to pozná.
    vi.setSystemTime(new Date(2026, 11, 5, 8, 0, 0));
    act(() => vi.advanceTimersByTime(RECHECK_MS));
    expect(result.current).toBe('2026-12-05');
  });

  it('shares one timer between consumers and stops it when the last one unmounts', () => {
    const first = renderHook(() => useToday());
    const second = renderHook(() => useToday());
    expect(vi.getTimerCount()).toBe(1);
    first.unmount();
    expect(vi.getTimerCount()).toBe(1);
    second.unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
