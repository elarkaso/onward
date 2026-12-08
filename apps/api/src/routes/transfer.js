import { Readable, addAbortSignal } from 'node:stream';
import {
  BACKUP_MEDIA_TYPE,
  DEFAULT_NAMES,
  IMPORT_LIMITS,
  planFromCsv,
  planFromJson,
  projectToCsv,
} from '@onward/domain';
import { z } from 'zod';
import { importBackup, streamBackup } from '../db/backup-transfer.js';
import { loadProjectState } from '../db/project-state.js';
import { READ_OPTIONS } from '../db/mongo.js';
import { importPlan, streamExport } from '../db/transfer.js';
import { audit } from '../http/audit.js';
import { clientIdOf } from '../http/client-id.js';
import { DomainError, parseInputWith } from '../http/parse.js';
import { CSV_EXPORT_LIMIT } from '../http/read-limits.js';

// `locale` (N8): v jakém jazyce pojmenovat to, co import doplní sám („Úkoly“ / „Tasks“).
const locale = z.enum(['cs', 'en']).default('cs');
const importBody = z.discriminatedUnion('format', [
  z.object({ format: z.literal('json'), data: z.unknown(), locale }),
  // F2: `today` = místní dnešek uživatele; opakování bez data („every monday“) od něj dostane termín.
  z.object({
    format: z.literal('csv'),
    name: z.string().max(500),
    content: z.string(),
    locale,
    today: z.iso.date().optional(),
  }),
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
  const importing = new Set();
  const importGuard = [
    app.requireUser,
    app.userLimit({ name: 'import', max: 20, windowMs: 60 * 60 * 1000 }),
  ];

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
    const asBackup = /** @type {{ format?: string }} */ (request.query).format === 'jsonl';
    const source = (asBackup ? streamBackup : streamExport)(app.mongo, ownerId, exportedAt, signal);
    const stream = Readable.from(source, {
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
    audit(request, 'data.export', { format: asBackup ? 'jsonl' : 'json' });
    return reply
      .header(
        'content-disposition',
        attachment(`onward-zaloha-${date}.${asBackup ? 'jsonl' : 'json'}`),
      )
      .type(`${asBackup ? BACKUP_MEDIA_TYPE : 'application/json'}; charset=utf-8`)
      .send(stream);
  });

  // TS47: CSV načte a převede celý projekt, proto vlastní limit a `maxTimeMS`.
  const csvExport = { preHandler: [app.requireUser, app.userLimit(CSV_EXPORT_LIMIT)] };
  app.get('/api/projects/:id/export.csv', csvExport, async (request, reply) => {
    const { id } = request.params;
    const state = await loadProjectState(
      db,
      request.userId,
      { projectIds: [id] },
      undefined,
      READ_OPTIONS,
    );
    const project = state.projects.get(id);
    if (!project) throw new DomainError('NOT_FOUND');
    const name = project.name.replace(/[\\/:*?"<>|]+/g, '-');
    audit(request, 'data.export', { format: 'csv', projectId: id });
    return reply
      .header('content-disposition', attachment(`${name}.csv`))
      .type('text/csv; charset=utf-8')
      .send(projectToCsv(state, id));
  });

  app.post(
    '/api/import',
    {
      // TS23: CSRF a session hooky běží před tímto onRequest, parser těla až po něm.
      onRequest: importGuard,
      bodyLimit: IMPORT_LIMITS.bytes + 64 * 1024,
    },
    async (request) => {
      const body = parseInputWith(importBody, request.body);
      // Rozbor souboru je čistá doménová funkce: chyby (400 IMPORT_INVALID) vzniknou ještě před DB.
      const names = DEFAULT_NAMES[body.locale];
      const { plan, warnings } =
        body.format === 'json'
          ? planFromJson(body.data, { names })
          : planFromCsv(body.content, {
              projectName: body.name,
              names,
              ...(body.today ? { today: body.today } : {}),
            });
      const result = await importPlan(app.mongo, {
        ownerId: request.userId,
        plan,
        names,
        quotas: request.quotas,
        events: app.events,
        clientId: clientIdOf(request),
      });
      audit(request, 'data.import', {
        format: body.format,
        opId: result.opId,
        projects: result.projectIds.length,
      });
      return { ...result, warnings: [...warnings, ...result.warnings] };
    },
  );

  await app.register(async (upload) => {
    upload.addContentTypeParser(BACKUP_MEDIA_TYPE, (_request, payload, done) =>
      done(null, payload),
    );
    upload.post('/api/import/backup', { onRequest: importGuard }, async (request, reply) => {
      if (!(request.body instanceof Readable)) throw new DomainError('VALIDATION');
      const ownerId = request.userId;
      if (importing.has(ownerId) || importing.size >= 2) {
        reply.header('retry-after', '5').header('connection', 'close');
        throw new DomainError('RATE_LIMITED');
      }
      importing.add(ownerId);
      const controller = new AbortController();
      const disconnect = () => controller.abort();
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(EXPORT_TIMEOUT_MS)]);
      reply.raw.once('close', disconnect);
      try {
        const result = await importBackup(app.mongo, {
          ownerId,
          source: addAbortSignal(signal, request.body),
          quotas: request.quotas,
          signal,
          events: app.events,
          clientId: clientIdOf(request),
        });
        audit(request, 'data.import', { format: 'jsonl', opId: result.opId, ...result.counts });
        return result;
      } catch (error) {
        reply.header('connection', 'close');
        throw error;
      } finally {
        importing.delete(ownerId);
        reply.raw.off('close', disconnect);
      }
    });
  });
}
