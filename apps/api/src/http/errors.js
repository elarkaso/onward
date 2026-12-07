import { DomainError, HTTP_STATUS } from '@onward/domain';
import { isQueryTimeout } from '../db/mongo.js';
import { audit } from './audit.js';

const TITLES = {
  400: 'Bad Request',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not Found',
  409: 'Conflict',
  429: 'Too Many Requests',
  500: 'Internal Server Error',
  503: 'Service Unavailable',
};

/**
 * Odešle chybu jako `application/problem+json` (RFC 9457) s polem `code`.
 * České texty pro uživatele skládá frontend podle `code`.
 */
export function sendProblem(reply, status, code, extra = {}) {
  return reply
    .code(status)
    .type('application/problem+json')
    .send({ type: 'about:blank', title: TITLES[status] ?? 'Error', status, code, ...extra });
}

/** Napojí převod chyb na Fastify. */
export function registerErrorHandling(app) {
  app.setErrorHandler((error, request, reply) => {
    if (error instanceof DomainError) {
      const status = HTTP_STATUS[error.code] ?? 400;
      // TS6: limit pokusů říká, za kolik sekund se okno uvolní. TS12: do logu jen první
      // odmítnutí v okně, záplava požadavků log nezahltí.
      /** @type {import('./attempts.js').LimitError} */
      const limited = error;
      if (limited.retryAfter) reply.header('retry-after', String(limited.retryAfter));
      if (limited.firstOverLimit) audit(request, 'rate_limited', { limit: limited.limit });
      return sendProblem(reply, status, error.code, error.issues ? { issues: error.issues } : {});
    }
    // TS47: čtení překročilo `maxTimeMS`; dotaz databáze zrušila, klient to zkusí za chvíli.
    if (isQueryTimeout(error)) {
      request.log.warn({ err: error }, 'query timeout');
      reply.header('retry-after', '5');
      return sendProblem(reply, HTTP_STATUS.QUERY_TIMEOUT, 'QUERY_TIMEOUT');
    }
    // Duplicitní klíč: klientem zvolené id už existuje u jiného dokumentu.
    if (error.code === 11000) return sendProblem(reply, 409, 'CONFLICT');
    // Chyby Fastify při čtení těla (nevalidní JSON, moc velké tělo…).
    if (error.statusCode && error.statusCode < 500) {
      return sendProblem(reply, error.statusCode, 'VALIDATION', { detail: error.message });
    }
    request.log.error(error);
    return sendProblem(reply, 500, 'INTERNAL');
  });

  app.setNotFoundHandler((request, reply) => sendProblem(reply, 404, 'NOT_FOUND'));
}
