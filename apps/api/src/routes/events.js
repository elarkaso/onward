import { requireOwnOrigin } from '../http/csrf.js';
import { SseConnection } from '../events/sse.js';
import { PLAN_FRAME, REVOKED_FRAME } from '../events/hub.js';
import { planRequired } from '../plans.js';

/**
 * N18: `GET /api/events` (Server-Sent Events). Po přihlášení drží spojení a posílá
 *
 * - `event: change` s `{ projectIds, rev, opId, clientId }` po každé potvrzené změně dat účtu,
 * - `event: session-revoked` těsně před ukončením spojení, když přihlášení přestalo platit,
 * - `event: plan-required` před ukončením spojení, když tarif účtu přestal živou synchronizaci
 *   obsahovat (F1; účet bez ní dostane rovnou 403 `PLAN_REQUIRED`).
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
      // F1: živá synchronizace patří placenému tarifu. Klient bez ní načte změny sám
      // (návrat do okna, obnovení stránky).
      if (!request.features.liveSync) throw planRequired('liveSync');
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
        const allowed = (await events.liveSessions([sessionId])).get(sessionId);
        if (!allowed) conn.close(allowed === false ? PLAN_FRAME : REVOKED_FRAME);
      } catch (error) {
        request.log.warn(error, 'event stream session check failed');
        conn.close();
      }
    },
  );
}
