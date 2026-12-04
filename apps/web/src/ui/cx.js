/** Spojí třídy, vynechá nepravdivé hodnoty. */
export const cx = (...parts) => parts.filter(Boolean).join(' ');
