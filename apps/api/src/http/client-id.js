import { z } from 'zod';

const uuid = z.uuid();

/**
 * N18: UUID zařízení z hlavičky `x-onward-client-id`, kterou klient posílá se změnami. Vrací se
 * v událostech, aby zařízení poznalo vlastní změnu (i „Zpět“, které nemá vlastní `opId`).
 * Chybná hodnota se ignoruje: změna se kvůli ní neodmítá.
 * @param {import('fastify').FastifyRequest} request
 * @returns {string | null}
 */
export function clientIdOf(request) {
  const value = request.headers['x-onward-client-id'];
  return typeof value === 'string' && uuid.safeParse(value).success ? value.toLowerCase() : null;
}
