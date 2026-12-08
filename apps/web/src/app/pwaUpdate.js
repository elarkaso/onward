import { create } from 'zustand';

/**
 * TS57: čekající nová verze aplikace (`apply` ji načte). Na rozdíl od toastu ji nic nepřepíše
 * ani neschová: lišta v `ConnectionStatus` zůstane, dokud uživatel novou verzi nenačte.
 * Zvlášť od `pwa.js`, aby lišta nepotřebovala modul `virtual:pwa-register`.
 * @type {import('zustand').UseBoundStore<import('zustand').StoreApi<{ apply: (() => void) | null }>>}
 */
export const usePwaUpdate = create(() => ({ apply: null }));
