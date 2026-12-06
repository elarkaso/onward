/**
 * N17: ukáže oddíl a přesune na něj fokus (paleta příkazů, odkaz na oddíl). Seznam rolují svisle,
 * nástěnka (i mobilní, kde je sloupec široký jako obrazovka) vodorovně k levému okraji.
 * Fokus míří na název oddílu (čtečka ho přečte), u sbaleného sloupce na jeho tlačítko; samotný
 * posun už proběhl, proto `preventScroll`.
 *
 * @param {string} sectionId
 * @param {{ board: boolean, focus?: boolean }} options
 * @returns {boolean} oddíl je na stránce
 */
export function revealSection(sectionId, { board, focus = true }) {
  /** @type {HTMLElement | null} */
  const section = document.querySelector(`[data-section-id="${sectionId}"]`);
  if (!section) return false;
  section.scrollIntoView(
    board ? { block: 'nearest', inline: 'start' } : { block: 'start', inline: 'nearest' },
  );
  if (focus) {
    /** @type {HTMLElement | null} */
    const title = section.querySelector('[data-section-title]');
    title?.focus({ preventScroll: true });
  }
  return true;
}
