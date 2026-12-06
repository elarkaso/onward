import { requireOwnOrigin } from '../http/csrf.js';
import { SseConnection } from '../events/sse.js';
import { REVOKED_FRAME } from '../events/hub.js';

/**
 * N18: `GET /api/events` (Server-Sent Events). Po přihlášení drží spojení a posílá
 *
 * - `event: change` s `{ projectIds, rev, opId, clientId }` po každé potvrzené změně dat účtu,
 * - `event: session-revoked` těsně před ukončením spojení, když přihlášení přestalo platit.
 *
 * Komentář `: ping` v pravidelných odstupech drží spojení při životě a odhalí mrtvého klienta.
 * Zpráv se neopakuje: klient po každém (opětovném) otevření data dotáhne sám.
 */
export default async function eventRoutes(app) {
  const { events } = app;

  app.get(
    '/api/events',
    {
      // Stream je čtení, které drží slot: ambientní cookie z cizí stránky ho nesmí zabrat.
      preHandler: [async (request) => requireOwnOrigin(request, true), app.requireUser],
      exposeHeadRoutes: false,
    },
    async (request, reply) => {
      // Převzatý stream neodešle Set-Cookie. Přechod cookie nebo rotaci klíče proto dokončí běžná
      // odpověď; klient po ní spojení otevře znovu.
      if (request.session.changed) return reply.code(204).send();
      const { sessionId, userId } = request;
      const conn = new SseConnection({
        sessionId,
        ownerId: userId,
        raw: reply.raw,
        maxBufferedBytes: events.options.maxBufferedBytes,
        stallMs: events.options.stallMs,
      });
      // Registrace a otevření odpovědi proběhnou v jednom kroku, bez čekání mezi nimi.
      events.subscribe(conn);
      reply.hijack();
      conn.start({
        ...reply.getHeaders(),
        'content-type': 'text/event-stream',
        'cache-control': 'no-store',
        // Proxy nesmí odpověď bufferovat ani komprimovat; spojení se po konci nepoužije znovu.
        'x-accel-buffering': 'no',
        connection: 'close',
      });
      // Odvolání mezi ověřením cookie a registrací by `requireUser` ani registr nezachytily:
      // po registraci se platnost ověří znovu (od té chvíle ji hlídá registr).
      try {
        if (!(await events.liveSessions([sessionId])).has(sessionId)) conn.close(REVOKED_FRAME);
      } catch (error) {
        request.log.warn(error, 'event stream session check failed');
        conn.close();
      }
    },
  );
}
