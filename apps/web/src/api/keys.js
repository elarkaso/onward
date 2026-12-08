/** Klíče cache TanStack Query (architektura 5.2). */
export const keys = {
  me: ['me'],
  authConfig: ['auth-config'],
  /** TS7: přihlášená zařízení (stránka Účet). */
  sessions: ['sessions'],
  /** F1: tarif účtu, kvóty a čerpání (stránka Účet, placené funkce). */
  plan: ['plan'],
  /** Souhrny projektů pro S1, S4, navigaci a D3. */
  projects: (status) => ['projects', status],
  allProjects: ['projects'],
  /**
   * Plochý stav jednoho projektu (`ProjectState`).
   * @param {string} id
   * @returns {import('@tanstack/react-query').DataTag<['project', string], import('@onward/domain').ProjectState>}
   */
  project: (id) =>
    // `DataTag` je jen typová značka bez hodnoty za běhu, proto přetypování přes `unknown`.
    /** @type {ReturnType<typeof keys.project>} */ (/** @type {unknown} */ (['project', id])),
  /**
   * N4: pohledy napříč projekty („Dnes“, „Nadcházející“); `today` je místní datum klienta.
   * N23: „Nadcházející“ má v klíči i počet dní, aby se každý rozsah ukládal zvlášť (i offline).
   * N27: „Bez termínu“ (`nodue`) na datu nezávisí, klíč je jen `['views', 'nodue']`.
   */
  views: ['views'],
  view: (name, today, days) =>
    name === 'nodue'
      ? ['views', name]
      : days === undefined
        ? ['views', name, today]
        : ['views', name, today, days],
  /** N5: výsledky hledání podle dotazu; N24: zvlášť jen otevřené úkoly. */
  searchAll: ['search'],
  search: (query, open = false) => ['search', query, open ? 'open' : 'all'],
  /** N6: koš (smazané položky). */
  trash: ['trash'],
};

/**
 * Data, která se mění s každou úpravou úkolů (seznamy, pohledy, hledání, koš).
 * Po úspěšném příkazu nebo „Zpět“ se jen označí jako zastaralá; načtou se znovu,
 * až je někdo zobrazuje.
 */
export function invalidateDerived(queryClient) {
  queryClient.invalidateQueries({ queryKey: keys.allProjects });
  queryClient.invalidateQueries({ queryKey: keys.views });
  queryClient.invalidateQueries({ queryKey: keys.searchAll });
  queryClient.invalidateQueries({ queryKey: keys.trash });
}
