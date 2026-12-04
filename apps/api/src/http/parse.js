import { DomainError } from '@onward/domain';

export { DomainError };

/**
 * Ověří data zod schématem. Neplatná data → DomainError VALIDATION → 400.
 * (Vstupy příkazů ověřuje `parseInput` z domény, tohle je pro ostatní trasy.)
 * @template T
 * @param {import('zod').ZodType<T>} schema
 * @param {unknown} data
 * @returns {T}
 */
export function parseInputWith(schema, data) {
  const result = schema.safeParse(data ?? {});
  if (!result.success) {
    throw new DomainError('VALIDATION', result.error.message, result.error.issues);
  }
  return result.data;
}
