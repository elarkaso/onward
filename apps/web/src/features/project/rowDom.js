/** Pomocné funkce nad DOM stromem úkolů (roving tabindex a „řádek s fokusem“). */

export const ROW = '[role="treeitem"]';

/**
 * Řádek (treeitem), ve kterém je právě fokus.
 * @returns {HTMLElement | null}
 */
export function focusedRow() {
  const active = document.activeElement;
  return active instanceof Element ? active.closest(ROW) : null;
}

/**
 * Sousední viditelný řádek ve stejném stromu (přes oddíly), nebo `null`.
 * @param {HTMLElement} row
 * @param {'next' | 'prev'} direction
 * @returns {HTMLElement | null}
 */
export function adjacentRow(row, direction) {
  const root = row.closest('[data-tree-root]');
  if (!root) return null;
  const rows = /** @type {HTMLElement[]} */ ([...root.querySelectorAll(ROW)]);
  return rows[rows.indexOf(row) + (direction === 'next' ? 1 : -1)] ?? null;
}

/**
 * První řádek stromu, uvnitř kterého je `from` (nebo celého dokumentu).
 * @param {ParentNode} [root]
 * @returns {HTMLElement | null}
 */
export function firstRow(root = document) {
  return root.querySelector(`[data-tree-root] ${ROW}`);
}

/**
 * Fokusuje řádek úkolu. Hledá v zadaném kořeni, jinak v hlavním seznamu.
 * @param {string} taskId
 * @param {ParentNode} [root]
 * @returns {HTMLElement | null}
 */
export function focusRowById(taskId, root = document) {
  /** @type {HTMLElement | null} */
  const row = root.querySelector(`${ROW}[data-row-id="${taskId}"]`);
  row?.focus();
  return row;
}

/** @param {Element | null | undefined} row */
export const rowTaskId = (row) => row?.getAttribute('data-row-id') ?? null;

/**
 * N14: řádek (karta) ve vedlejším sloupci nástěnky na stejné výšce (nebo poslední karta kratšího
 * sloupce). Prázdné a sbalené sloupce se přeskočí. Sloupce jsou sourozenci s `data-section-id`.
 * @param {HTMLElement} row
 * @param {'left' | 'right'} direction
 * @returns {HTMLElement | null}
 */
export function neighbourColumnRow(row, direction) {
  /** @type {HTMLElement | null} */
  const column = row.closest('[data-section-id]');
  if (!column?.parentElement) return null;
  const columns = /** @type {HTMLElement[]} */ ([
    ...column.parentElement.querySelectorAll(':scope > [data-section-id]'),
  ]);
  const index = [...column.querySelectorAll(ROW)].indexOf(row);
  const step = direction === 'right' ? 1 : -1;
  for (let i = columns.indexOf(column) + step; i >= 0 && i < columns.length; i += step) {
    const cards = /** @type {HTMLElement[]} */ ([...columns[i].querySelectorAll(ROW)]);
    if (cards.length) return cards[Math.min(index, cards.length - 1)];
  }
  return null;
}
