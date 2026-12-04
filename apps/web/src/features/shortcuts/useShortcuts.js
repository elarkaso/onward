import { useEffect, useRef } from 'react';
import { tinykeys } from 'tinykeys';
import { useShortcutSettings } from './settings.js';

const EDITABLE = 'input, textarea, select, [contenteditable=""], [contenteditable="true"]';

/** Je v okně otevřený dialog nebo menu? Pak zkratky seznamu nesmí zasahovat. */
export function overlayOpen() {
  return document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"]') !== null;
}

/** Píše uživatel právě do textového pole? */
export function isTypingTarget(target) {
  return target instanceof Element && target.closest(EDITABLE) !== null;
}

/** Jednoklávesová = jediný tisknutelný znak bez modifikátoru (N, P, M, X, J, K, ?). */
export function isCharShortcut(binding) {
  const parts = binding.split('+');
  const last = parts.at(-1);
  const mods = parts.slice(0, -1).filter((p) => p !== 'Shift' && p !== '[Shift]');
  return mods.length === 0 && last.length === 1;
}

/**
 * Obal nad tinykeys: ignoruje textová pole a otevřené dialogy a respektuje vypínač
 * jednoklávesových zkratek. Handler vrací `false`, když akci neprovedl (výchozí chování prohlížeče zůstane).
 * @param {Record<string, (event: KeyboardEvent) => boolean | void>} bindings
 */
export function useShortcuts(bindings) {
  const latest = useRef(bindings);
  useEffect(() => {
    latest.current = bindings;
  });
  const singleKeys = useShortcutSettings((s) => s.singleKeys);
  const signature = Object.keys(bindings).join('|');

  useEffect(() => {
    const map = {};
    for (const binding of signature.split('|').filter(Boolean)) {
      const single = isCharShortcut(binding);
      map[binding] = (event) => {
        if (single && !singleKeys) return;
        const handler = latest.current[binding];
        if (handler?.(event) !== false) event.preventDefault();
      };
    }
    return tinykeys(window, map, {
      ignore: (event) => event.isComposing || isTypingTarget(event.target) || overlayOpen(),
    });
  }, [signature, singleKeys]);
}
