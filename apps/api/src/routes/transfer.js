import {
  DEFAULT_NAMES,
  IMPORT_LIMITS,
  planFromCsv,
  planFromJson,
  projectToCsv,
} from '@onward/domain';
import { z } from 'zod';
import { loadProjectState } from '../db/project-state.js';
import { exportAll, importPlan } from '../db/transfer.js';
import { DomainError, parseInputWith } from '../http/parse.js';

// `locale` (N8): v jakém jazyce pojmenovat to, co import doplní sám („Úkoly“ / „Tasks“).
const locale = z.enum(['cs', 'en']).default('cs');
const importBody = z.discriminatedUnion('format', [
  z.object({ format: z.literal('json'), data: z.unknown(), locale }),
  z.object({ format: z.literal('csv'), name: z.string().max(500), content: z.string(), locale }),
]);

/**
 * Hlavička pro stažení souboru. `filename*` (RFC 5987) nese český název v UTF-8,
 * `filename` je ASCII záloha pro staré klienty.
 */
function attachment(name) {
  const ascii = name
    .normalize('NFKD')
    .replace(/[^\x20-\x7e]/g, '')
    .replace(/["\\/]/g, '')
    .trim();
  return `attachment; filename="${ascii || 'onward'}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}

/** N2: záloha a import dat (JSON) a výměna projektu s jinými aplikacemi (CSV). */
export default async function transferRoutes(app) {
  const { db } = app.mongo;
  const guarded = { preHandler: app.requireUser };

  app.get('/api/export', guarded, async (request, reply) => {
    const data = await exportAll(db, request.userId);
    const date = data.exportedAt.slice(0, 10);
    return reply
      .header('content-disposition', attachment(`onward-zaloha-${date}.json`))
      .header('cache-control', 'no-store')
      .type('application/json; charset=utf-8')
      .send(JSON.stringify(data, null, 2));
  });

  app.get('/api/projects/:id/export.csv', guarded, async (request, reply) => {
    const { id } = request.params;
    const state = await loadProjectState(db, request.userId, { projectIds: [id] });
    const project = state.projects.get(id);
    if (!project) throw new DomainError('NOT_FOUND');
    const name = project.name.replace(/[\\/:*?"<>|]+/g, '-');
    return reply
      .header('content-disposition', attachment(`${name}.csv`))
      .header('cache-control', 'no-store')
      .type('text/csv; charset=utf-8')
      .send(projectToCsv(state, id));
  });

  app.post(
    '/api/import',
    {
      // Import je nejdražší požadavek; s registrací ho nesmí jeden uživatel opakovat donekonečna.
      preHandler: [
        app.requireUser,
        app.userLimit({ name: 'import', max: 20, windowMs: 60 * 60 * 1000 }),
      ],
      bodyLimit: IMPORT_LIMITS.bytes + 64 * 1024,
    },
    async (request) => {
      const body = parseInputWith(importBody, request.body);
      // Rozbor souboru je čistá doménová funkce: chyby (400 IMPORT_INVALID) vzniknou ještě před DB.
      const names = DEFAULT_NAMES[body.locale];
      const { plan, warnings } =
        body.format === 'json'
          ? planFromJson(body.data, { names })
          : planFromCsv(body.content, { projectName: body.name, names });
      const result = await importPlan(app.mongo, {
        ownerId: request.userId,
        plan,
        names,
        quotas: app.quotas,
      });
      return { ...result, warnings: [...warnings, ...result.warnings] };
    },
  );
}
