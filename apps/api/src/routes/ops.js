import { idSchema } from '@onward/domain';
import { z } from 'zod';
import { undoOperation } from '../db/undo.js';
import { clientIdOf } from '../http/client-id.js';
import { parseInputWith } from '../http/parse.js';

const params = z.object({ opId: idSchema });

/** UC-14 „Zpět“ a kontrola zdraví. */
export default async function opsRoutes(app) {
  app.post('/api/ops/:opId/undo', { preHandler: app.requireUser }, async (request) => {
    const { opId } = parseInputWith(params, request.params);
    return undoOperation(app.mongo, {
      ownerId: request.userId,
      opId,
      quotas: request.quotas,
      events: app.events,
      clientId: clientIdOf(request),
    });
  });

  // Healthcheck kontejneru: odpoví 200, jen když odpovídá i databáze.
  app.get('/api/health', async (request, reply) => {
    try {
      await app.mongo.db.command({ ping: 1 });
      return { ok: true };
    } catch {
      return reply.code(503).send({ ok: false });
    }
  });
}
