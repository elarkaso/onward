import { useEffect, useRef } from 'react';
import { tinykeys } from 'tinykeys';
import { useShortcutSettings } from './settings.js';

const EDITABLE = 'input, textarea, select, [contenteditable=""], [contenteditable="true"]';

/**
 * Je v okně otevřený dialog nebo menu? Pak zkratky seznamu nesmí zasahovat. Dialog, který se
 * po zavření ještě animuje (`data-exiting`), už vstup nepřijímá a zkratky neblokuje.
 */
export function overlayOpen() {
  return [
    ...document.querySelectorAll('[role="dialog"], [role="alertdialog"], [role="menu"]'),
  ].some((element) => !element.closest('[data-exiting]'));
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
 * `inFields`: zkratky, které fungují i při psaní do textového pole (N17: paleta příkazů nic nevkládá);
 * otevřený dialog nebo menu je blokuje stejně jako ostatní.
 * @param {Record<string, (event: KeyboardEvent) => unknown>} bindings
 * @param {{ inFields?: string[] }} [options]
 */
export function useShortcuts(bindings, { inFields = [] } = {}) {
  const latest = useRef(bindings);
  useEffect(() => {
    latest.current = bindings;
  });
  const singleKeys = useShortcutSettings((s) => s.singleKeys);
  const signature = Object.keys(bindings).join('|');
  const fieldSignature = inFields.join('|');

  useEffect(() => {
    const inFields = new Set(fieldSignature.split('|'));
    const map = {};
    const fieldMap = {};
    for (const binding of signature.split('|').filter(Boolean)) {
      const single = isCharShortcut(binding);
      (inFields.has(binding) ? fieldMap : map)[binding] = (event) => {
        if (single && !singleKeys) return;
        const handler = latest.current[binding];
        if (handler?.(event) !== false) event.preventDefault();
      };
    }
    const stopMain = tinykeys(window, map, {
      ignore: (event) => event.isComposing || isTypingTarget(event.target) || overlayOpen(),
    });
    const stopFields = tinykeys(window, fieldMap, {
      ignore: (event) => event.isComposing || overlayOpen(),
    });
    return () => {
      stopMain();
      stopFields();
    };
  }, [signature, fieldSignature, singleKeys]);
}
