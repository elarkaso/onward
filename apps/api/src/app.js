import helmet from '@fastify/helmet';
import { DomainError } from '@onward/domain';
import Fastify from 'fastify';
import { DEFAULT_QUOTAS } from './db/usage.js';
import { EventHub } from './events/hub.js';
import { emailHasher } from './http/audit.js';
import { rejectCrossSite } from './http/csrf.js';
import { registerErrorHandling } from './http/errors.js';
import { registerAuth } from './plugins/auth.js';
import { PLAN_IDS, planQuotas } from './plans.js';
import authRoutes from './routes/auth.js';
import eventRoutes from './routes/events.js';
import labelRoutes from './routes/labels.js';
import opsRoutes from './routes/ops.js';
import projectRoutes from './routes/projects.js';
import sectionRoutes from './routes/sections.js';
import taskRoutes from './routes/tasks.js';
import transferRoutes from './routes/transfer.js';
import trashRoutes from './routes/trash.js';
import viewRoutes from './routes/views.js';

/**
 * TS45: Fastify má `requestTimeout` i `connectionTimeout` ve výchozím stavu vypnuté, pomalý klient
 * by držel spojení donekonečna. `requestTimeout` omezuje příjem celého požadavku (hlavičky i tělo;
 * import má až ~10 MiB, tedy dost i pro pomalou linku) a odpovědi se netýká, takže stream
 * SSE (N18) ani export tím nekončí. Musí být větší než `headersTimeout` Node (výchozí 60 s),
 * jinak ho Node neuplatní. `connectionTimeout` zavře spojení bez jakéhokoli provozu;
 * je delší než nejdelší běh exportu / importu (120 s) a než srdeční tep SSE (25 s), který
 * provoz na spojení udržuje. Node meze kontroluje jen v intervalu `connectionsCheckingInterval`
 * (výchozí 30 s), skutečné ukončení tedy může přijít o tento interval později.
 */
export const HTTP_TIMEOUTS = {
  requestTimeout: 120_000,
  connectionTimeout: 150_000,
};

/**
 * Sestaví Fastify aplikaci. Připojení k DB dostane zvenku, takže testy mohou
 * podstrčit vlastní MongoDB (Testcontainers) a volat `app.inject()` bez sítě.
 *
 * @param {{ mongo: { client: import('mongodb').MongoClient, db: import('mongodb').Db },
 *   config: Omit<Partial<ReturnType<typeof import('./config.js').loadConfig>>, 'sessionKey' | 'events'> &
 *     { events?: Partial<typeof import('./events/hub.js').EVENT_DEFAULTS> } &
 *     { timeouts?: Partial<typeof HTTP_TIMEOUTS> & { http?: import('node:http').ServerOptions } } &
 *     { sessionKey: Buffer | Buffer[] }, logger?: any }} deps
 *   `config`: testy předávají jen to, co potřebují (ostatní má výchozí hodnotu)
 */
export async function buildApp({ mongo, config, logger = false }) {
  const timeouts = { ...HTTP_TIMEOUTS, ...config.timeouts }; // `http`: jen testy (kratší meze)
  // trustProxy: request.ip = skutečný klient za Caddy (limity pokusů podle IP, N11).
  const app = Fastify({
    logger: logger && {
      ...logger,
      serializers: {
        ...logger.serializers,
        // URL může obsahovat uživatelská data (např. hledaný text); do logu patří jen cesta.
        req(request) {
          const end = request.url.search(/[?#]/);
          return {
            method: request.method,
            url: end === -1 ? request.url : request.url.slice(0, end),
            version: request.headers['accept-version'],
            host: request.host,
            remoteAddress: request.ip,
            remotePort: request.socket?.remotePort,
          };
        },
        // Účet známe až po autentizaci; příchozí řádek se spojí přes reqId.
        res(reply) {
          return { statusCode: reply.statusCode, userId: reply.request?.userId ?? undefined };
        },
      },
    },
    bodyLimit: 256 * 1024,
    ...timeouts,
    trustProxy: config.trustProxy ?? false,
  });
  app.decorate('mongo', mongo);
  // TS6: kvóty na objem dat účtu (příkazy, import, „Zpět“); F1: omezené tarifem účtu.
  const instanceQuotas = { ...DEFAULT_QUOTAS, ...config.quotas };
  app.decorate(
    'quotasByPlan',
    /** @type {Record<import('./plans.js').PlanId, import('./db/usage.js').Quotas>} */ (
      Object.fromEntries(PLAN_IDS.map((plan) => [plan, planQuotas(plan, instanceQuotas)]))
    ),
  );
  // N18: živá synchronizace (SSE). Konec aplikace spojení ukončí dřív, než server čeká na ně.
  const events = new EventHub(mongo.db, { ...config.events, log: app.log });
  app.decorate('events', events);
  app.addHook('preClose', () => events.close());
  app.addHook('onClose', () => events.close());

  // TS9: jediný formát těla je JSON. Výchozí parser `text/plain` by z formuláře cizí stránky
  // udělal „simple request“ bez preflightu; jiný Content-Type teď vrací 415.
  // Prázdné JSON tělo (např. POST …/complete s Content-Type) = prázdný objekt. Neprázdné čte
  // výchozí parser Fastify (secure-json-parse): `__proto__` a `constructor.prototype` → 400 (TS2).
  // Tělo musí být objekt: `commandHandler` a limity přihlášení čtou pole ještě před validací.
  const parseJson = app.getDefaultJsonParser('error', 'error');
  app.removeAllContentTypeParsers();
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (request, body, done) => {
    if (body === '') return done(null, {});
    parseJson(request, /** @type {string} */ (body), (error, value) => {
      if (error) return done(error);
      if (value === null || typeof value !== 'object' || Array.isArray(value)) {
        return done(new DomainError('VALIDATION', 'JSON body must be an object'));
      }
      done(null, value);
    });
  });

  registerErrorHandling(app);
  // TS39: platí i pro chyby z parseru, autentizace a ochrany původu.
  app.addHook('onRequest', async (_request, reply) => {
    reply.header('Cache-Control', 'no-store');
  });
  app.addHook('onRequest', rejectCrossSite);
  // HSTS posílá Caddy (tam končí TLS) a jen pro skutečnou doménu, ne pro localhost (TS1).
  await app.register(helmet, { strictTransportSecurity: false });
  await registerAuth(app, config);

  await app.register(authRoutes, {
    loginRateLimit: config.loginRateLimit,
    registerRateLimit: config.registerRateLimit,
    registration: config.registration,
    registrationCode: config.registrationCode,
    backupRetentionDays: config.backupRetentionDays,
    // TS12: e-mail v logu jen jako pseudonym (HMAC klíčem odvozeným z klíče cookie).
    emailHash: emailHasher(config.sessionKey),
  });
  await app.register(projectRoutes);
  await app.register(sectionRoutes);
  await app.register(taskRoutes);
  await app.register(opsRoutes);
  await app.register(transferRoutes);
  await app.register(viewRoutes);
  await app.register(labelRoutes);
  await app.register(trashRoutes);
  await app.register(eventRoutes);
  await events.start();
  return app;
}
