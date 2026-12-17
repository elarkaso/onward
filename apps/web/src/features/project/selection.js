import { MAX_BULK_TASKS } from '@onward/domain';
import { create } from 'zustand';
import { t } from '../../i18n/index.js';
import { showToast } from '../undo/store.js';

/** Výběr narazil na limit hromadného příkazu. */
const limitReached = () =>
  showToast({ message: t('bulk.limit', { count: MAX_BULK_TASKS }), tone: 'error' });

/**
 * F4: výběr více úkolů v projektu (S2). Nepatří serveru ani se neukládá: patří obrazovce
 * projektu a zmizí s odchodem z ní (`clear`).
 *
 * - `ids`: vybrané úkoly (pořadí nehraje roli, akce je řadí podle seznamu),
 * - `anchorId`: odkud se počítá rozsah (Shift + klik, Shift + šipky),
 * - `selecting`: režim výběru (dotyk: klepnutí vybírá místo otevření detailu).
 *
 * Výběr má nejvýš `MAX_BULK_TASKS` úkolů (limit hromadného příkazu); rozsah se zkrátí.
 */
export const useSelectionStore = create((set) => ({
  /** @type {Set<string>} */
  ids: new Set(),
  /** @type {string | null} */
  anchorId: null,
  selecting: false,

  /** Přidá nebo odebere úkol; ten se stane kotvou rozsahu. */
  toggle: (/** @type {string} */ id) =>
    set((s) => {
      const ids = new Set(s.ids);
      if (ids.has(id)) ids.delete(id);
      else if (ids.size < MAX_BULK_TASKS) ids.add(id);
      else limitReached();
      return { ids, anchorId: id };
    }),

  /**
   * Vybere souvislý rozsah od kotvy po `id` v pořadí viditelných řádků (`order`). Bez kotvy
   * (nebo když kotva už není vidět) začíná rozsah u `id`.
   * @param {string[]} order
   * @param {string} id
   */
  selectRange: (order, id) =>
    set((s) => {
      const to = order.indexOf(id);
      if (to === -1) return s;
      const anchorId = s.anchorId && order.includes(s.anchorId) ? s.anchorId : id;
      const from = order.indexOf(anchorId);
      const [start, end] = from <= to ? [from, to] : [to, from];
      let range = order.slice(start, end + 1);
      // Nad limit se rozsah zkrátí od kotvy směrem k `id`.
      if (range.length > MAX_BULK_TASKS) {
        range = from <= to ? range.slice(0, MAX_BULK_TASKS) : range.slice(-MAX_BULK_TASKS);
        limitReached();
      }
      return { ids: new Set(range), anchorId };
    }),

  /** Vybere všechny dané úkoly (nejvýš limit). */
  selectAll: (/** @type {string[]} */ order) => {
    if (order.length > MAX_BULK_TASKS) limitReached();
    set((s) => ({
      ids: new Set(order.slice(0, MAX_BULK_TASKS)),
      anchorId: s.anchorId ?? order[0] ?? null,
    }));
  },

  /** Ponechá jen úkoly, které jsou ještě vidět (dokončené odplulé, smazané, sbalené). */
  keepOnly: (/** @type {string[]} */ visible) =>
    set((s) => {
      const shown = new Set(visible);
      if ([...s.ids].every((id) => shown.has(id))) return s;
      return { ids: new Set([...s.ids].filter((id) => shown.has(id))) };
    }),

  /** Režim výběru (dotyk, nabídka „Vybrat“); volitelně rovnou s prvním úkolem. */
  startSelecting: (/** @type {string | undefined} */ id) =>
    set((s) => ({
      selecting: true,
      ids: id ? new Set([...s.ids, id]) : s.ids,
      anchorId: id ?? s.anchorId,
    })),

  clear: () => set({ ids: new Set(), anchorId: null, selecting: false }),
}));

/** Vybrané id v pořadí viditelných řádků. */
export const orderedSelection = (/** @type {string[]} */ order) => {
  const { ids } = useSelectionStore.getState();
  return order.filter((id) => ids.has(id));
};
