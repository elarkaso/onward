import { localDateString, msUntilNextLocalDay } from '@onward/domain';
import { useSyncExternalStore } from 'react';

/**
 * TS53: jediný zdroj „dnešního“ místního data pro klíče pohledů, navigaci a řádky úkolů.
 *
 * Datum se nikde neukládá: každé čtení ho spočítá z hodin, takže nemůže zastarat. Úložiště jen
 * budí odběratele ve chvílích, kdy se mohlo změnit: v nejbližší místní půlnoci a při návratu
 * do záložky (probuzení počítače, `visibilitychange`, `focus`, `pageshow`).
 *
 * Časovač se nespoléhá na jeden dlouhý `setTimeout`: ten po uspání počítače, změně hodin
 * nebo časového pásma (a ve dnech s letním časem) nemusí přijít v pravou chvíli. Proto se
 * znovu nastavuje nejvýš po hodině a po každém probuzení.
 */

/** Nejdelší čekání mezi kontrolami (také strop pro `setTimeout`, ten nad 2³¹ − 1 ms vystřelí hned). */
export const RECHECK_MS = 60 * 60 * 1000;

/** @type {Set<() => void>} */
const listeners = new Set();
/** @type {ReturnType<typeof setTimeout> | undefined} */
let timer;

/** Dnešní místní datum `YYYY-MM-DD`. */
export const currentDate = () => localDateString();

function notify() {
  for (const listener of [...listeners]) listener();
}

function arm() {
  clearTimeout(timer);
  timer = setTimeout(tick, Math.min(msUntilNextLocalDay(), RECHECK_MS));
}

function tick() {
  notify();
  arm();
}

function onWake() {
  if (document.visibilityState === 'hidden') return;
  tick();
}

/** @param {() => void} listener */
function subscribe(listener) {
  listeners.add(listener);
  if (listeners.size === 1) {
    arm();
    document.addEventListener('visibilitychange', onWake);
    window.addEventListener('focus', onWake);
    window.addEventListener('pageshow', onWake);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size > 0) return;
    clearTimeout(timer);
    document.removeEventListener('visibilitychange', onWake);
    window.removeEventListener('focus', onWake);
    window.removeEventListener('pageshow', onWake);
  };
}

/** Dnešní místní datum; komponenta se překreslí, jakmile nastane nový den. */
export function useToday() {
  return useSyncExternalStore(subscribe, currentDate, currentDate);
}
