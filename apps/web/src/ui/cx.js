/**
 * Spojí třídy, vynechá nepravdivé hodnoty.
 * @param {...unknown} parts
 */
export const cx = (...parts) => parts.filter(Boolean).join(' ');
