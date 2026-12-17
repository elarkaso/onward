import {
  PRIORITIES,
  SEARCH_DUE_FILTERS,
  SEARCH_LIMITS,
  addDays,
  labelSchema,
  localDateString,
} from '@onward/domain';
import { z } from 'zod';
import { parseInputWith } from '../http/parse.js';
import { planRequired } from '../plans.js';
import { dueTasks, labelTasks, noDueTasks, searchTasks } from '../read-models/views.js';

/** „Dnes“ závisí na časovém pásmu uživatele, proto ho posílá klient. */
const today = z.iso.date().optional();
const upcomingQuery = z.object({
  today,
  days: z.coerce.number().int().min(1).max(90).default(14),
});

/**
 * N4: pohledy „Dnes“ a „Nadcházející“, N27: „Bez termínu“, F3: štítek, N5: vyhledávání (N24: jen
 * otevřené, F3: filtry štítku, priority a termínu).
 */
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

  // Nadcházející = od zítřka na `days` dní dopředu. F1: delší rozsah než tarif účtu → 403.
  app.get('/api/views/upcoming', guarded, async (request) => {
    const query = parseInputWith(upcomingQuery, request.query);
    const limit = request.features.upcomingDays;
    if (query.days > limit) throw planRequired('upcomingRange', { limit });
    const day = query.today ?? localDateString();
    const until = addDays(day, query.days);
    const result = await dueTasks(db, { ownerId: request.userId, after: day, until });
    return { today: day, until, ...result };
  });

  // N27: otevřené úkoly bez termínu (nezávisí na dnešním datu).
  app.get('/api/views/no-due', guarded, async (request) =>
    noDueTasks(db, { ownerId: request.userId }),
  );

  // F3: otevřené úkoly se štítkem (`name`, normalizuje se jako ve vstupu příkazu).
  app.get('/api/views/label', guarded, async (request) => {
    const { name } = parseInputWith(z.object({ name: labelSchema }), request.query);
    return { label: name, ...(await labelTasks(db, { ownerId: request.userId, label: name })) };
  });

  app.get(
    '/api/search',
    {
      // Hledání bez indexu prochází úkoly uživatele; hledá se při psaní, proto štědrý limit.
      preHandler: [app.requireUser, app.userLimit({ name: 'search', max: 120, windowMs: 60_000 })],
    },
    async (request) => {
      const query = parseInputWith(
        z.object({
          q: z
            .string()
            .max(SEARCH_LIMITS.queryLength * 2)
            .default(''),
          // N24: `open=1` = jen otevřené úkoly.
          open: z.enum(['0', '1']).default('0'),
          // F3: filtry (prázdná hodnota = bez filtru).
          label: z.union([z.literal(''), labelSchema]).optional(),
          priority: z.enum(['', ...PRIORITIES]).optional(),
          due: z.enum(['', ...SEARCH_DUE_FILTERS]).optional(),
          today,
        }),
        request.query,
      );
      return searchTasks(db, {
        ownerId: request.userId,
        query: query.q,
        open: query.open === '1',
        label: query.label || undefined,
        priority: query.priority || undefined,
        due: query.due || undefined,
        today: query.today ?? localDateString(),
      });
    },
  );
}
