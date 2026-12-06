import { Readable } from 'node:stream';
import {
  DEFAULT_NAMES,
  IMPORT_LIMITS,
  planFromCsv,
  planFromJson,
  projectToCsv,
} from '@onward/domain';
import { z } from 'zod';
import { loadProjectState } from '../db/project-state.js';
import { importPlan, streamExport } from '../db/transfer.js';
import { DomainError, parseInputWith } from '../http/parse.js';

// `locale` (N8): v jakém jazyce pojmenovat to, co import doplní sám („Úkoly“ / „Tasks“).
const locale = z.enum(['cs', 'en']).default('cs');
const importBody = z.discriminatedUnion('format', [
  z.object({ format: z.literal('json'), data: z.unknown(), locale }),
  z.object({ format: z.literal('csv'), name: z.string().max(500), content: z.string(), locale }),
]);

const MAX_ACTIVE_EXPORTS = 2;
const EXPORT_TIMEOUT_MS = 120_000;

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
  const exporting = new Set();

  app.get('/api/export', guarded, async (request, reply) => {
    const ownerId = request.userId;
    if (exporting.has(ownerId) || exporting.size >= MAX_ACTIVE_EXPORTS) {
      reply.header('retry-after', '5');
      throw new DomainError('RATE_LIMITED');
    }
    exporting.add(ownerId);
    const controller = new AbortController();
    const disconnect = () => controller.abort();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(EXPORT_TIMEOUT_MS)]);
    const exportedAt = new Date().toISOString();
    const stream = Readable.from(streamExport(app.mongo, ownerId, exportedAt, signal), {
      objectMode: false,
      highWaterMark: 64 * 1024,
      signal,
    });
    reply.raw.once('close', disconnect);
    stream.once('close', () => {
      exporting.delete(ownerId);
      reply.raw.off('close', disconnect);
    });
    const date = exportedAt.slice(0, 10);
    return reply
      .header('content-disposition', attachment(`onward-zaloha-${date}.json`))
      .header('cache-control', 'no-store')
      .type('application/json; charset=utf-8')
      .send(stream);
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
      // TS23: CSRF a session hooky běží před tímto onRequest, parser těla až po něm.
      onRequest: [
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
