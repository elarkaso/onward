/** Pomocné funkce nad DOM stromem úkolů (roving tabindex a „řádek s fokusem“). */

export const ROW = '[role="treeitem"]';

/** Řádek (treeitem), ve kterém je právě fokus. */
export function focusedRow() {
  const active = document.activeElement;
  return active instanceof Element ? active.closest(ROW) : null;
}

/** Sousední viditelný řádek ve stejném stromu (přes oddíly), nebo `null`. */
export function adjacentRow(row, direction) {
  const root = row.closest('[data-tree-root]');
  if (!root) return null;
  const rows = [...root.querySelectorAll(ROW)];
  return rows[rows.indexOf(row) + (direction === 'next' ? 1 : -1)] ?? null;
}

/** První řádek stromu, uvnitř kterého je `from` (nebo celého dokumentu). */
export function firstRow(root = document) {
  return root.querySelector(`[data-tree-root] ${ROW}`);
}

/** Fokusuje řádek úkolu. Hledá v zadaném kořeni, jinak v hlavním seznamu. */
export function focusRowById(taskId, root = document) {
  const row = root.querySelector(`${ROW}[data-row-id="${taskId}"]`);
  row?.focus();
  return row;
}

export const rowTaskId = (row) => row?.getAttribute('data-row-id') ?? null;
