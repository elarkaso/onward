import { generateKeyBetween } from 'fractional-indexing';

/**
 * Porovná dva uzly podle pořadí. Shodu klíčů (dvě zařízení vložila na stejné
 * místo) rozhodne `_id`, takže pořadí je vždy deterministické.
 * @param {{rank: string, _id: string}} a
 * @param {{rank: string, _id: string}} b
 */
export function compareRank(a, b) {
  if (a.rank < b.rank) return -1;
  if (a.rank > b.rank) return 1;
  return a._id < b._id ? -1 : a._id > b._id ? 1 : 0;
}

/**
 * Klíč pro vložení mezi sourozence.
 * @param {Array<{rank: string, _id: string}>} siblings seřazení sourozenci BEZ vkládaného uzlu
 * @param {string | null | undefined} afterId `undefined` = konec, `null` = začátek, id = za tento uzel
 * @returns {string}
 */
export function rankAfter(siblings, afterId) {
  if (siblings.length === 0) return generateKeyBetween(null, null);
  if (afterId === null) return generateKeyBetween(null, siblings[0].rank);

  const index = afterId === undefined ? -1 : siblings.findIndex((s) => s._id === afterId);
  // Neznámé afterId (sourozenec mezitím zmizel) i undefined vedou na konec.
  if (index === -1 || index === siblings.length - 1) {
    return generateKeyBetween(siblings.at(-1).rank, null);
  }
  const lower = siblings[index].rank;
  // Další sourozenec s ostře vyšším klíčem (stejné klíče jsou možné po souběhu).
  const upper = siblings.slice(index + 1).find((s) => s.rank > lower)?.rank ?? null;
  return generateKeyBetween(lower, upper);
}
