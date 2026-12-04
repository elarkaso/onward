import { SEARCH_LIMITS, addDays, localDateString } from '@onward/domain';
import { z } from 'zod';
import { parseInputWith } from '../http/parse.js';
import { dueTasks, searchTasks } from '../read-models/views.js';

/** „Dnes“ závisí na časovém pásmu uživatele, proto ho posílá klient. */
const today = z.iso.date().optional();
const upcomingQuery = z.object({
  today,
  days: z.coerce.number().int().min(1).max(90).default(14),
});

/** N4: pohledy „Dnes“ a „Nadcházející“, N5: vyhledávání. */
export default async function viewRoutes(app) {
  const { db } = app.mongo;
  const guarded = { preHandler: app.requireUser };

  // Dnes = po termínu + dnes.
  app.get('/api/views/today', guarded, async (request) => {
    const query = parseInputWith(z.object({ today }), request.query);
    const day = query.today ?? localDateString();
    return {
      today: day,
      ...(await dueTasks(db, { ownerId: request.userId, after: null, until: day })),
    };
  });

  // Nadcházející = od zítřka na `days` dní dopředu.
  app.get('/api/views/upcoming', guarded, async (request) => {
    const query = parseInputWith(upcomingQuery, request.query);
    const day = query.today ?? localDateString();
    const until = addDays(day, query.days);
    const result = await dueTasks(db, { ownerId: request.userId, after: day, until });
    return { today: day, until, ...result };
  });

  app.get(
    '/api/search',
    {
      ...guarded,
      // Hledání bez indexu prochází úkoly uživatele; hledá se při psaní, proto štědrý limit.
      config: {
        rateLimit: {
          max: 120,
          timeWindow: '1 minute',
          keyGenerator: (request) => `user:${request.session.get('userId') ?? request.ip}`,
        },
      },
    },
    async (request) => {
      const { q } = parseInputWith(
        z.object({
          q: z
            .string()
            .max(SEARCH_LIMITS.queryLength * 2)
            .default(''),
        }),
        request.query,
      );
      return searchTasks(db, { ownerId: request.userId, query: q });
    },
  );
}
