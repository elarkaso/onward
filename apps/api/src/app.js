import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import Fastify from 'fastify';
import { registerErrorHandling } from './http/errors.js';
import { registerAuth } from './plugins/auth.js';
import authRoutes from './routes/auth.js';
import opsRoutes from './routes/ops.js';
import projectRoutes from './routes/projects.js';
import sectionRoutes from './routes/sections.js';
import taskRoutes from './routes/tasks.js';
import transferRoutes from './routes/transfer.js';
import trashRoutes from './routes/trash.js';
import viewRoutes from './routes/views.js';

/**
 * Sestaví Fastify aplikaci. Připojení k DB dostane zvenku, takže testy mohou
 * podstrčit vlastní MongoDB (Testcontainers) a volat `app.inject()` bez sítě.
 *
 * @param {{ mongo: { client: import('mongodb').MongoClient, db: import('mongodb').Db },
 *   config: ReturnType<typeof import('./config.js').loadConfig>, logger?: any }} deps
 */
export async function buildApp({ mongo, config, logger = false }) {
  // trustProxy: request.ip = skutečný klient za Caddy (limity pokusů podle IP, N11).
  const app = Fastify({ logger, bodyLimit: 256 * 1024, trustProxy: config.trustProxy ?? false });
  app.decorate('mongo', mongo);

  // Prázdné JSON tělo (např. POST …/complete s Content-Type) = prázdný objekt.
  app.removeContentTypeParser('application/json');
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (request, body, done) => {
    if (body === '') return done(null, {});
    try {
      done(null, JSON.parse(body));
    } catch (error) {
      error.statusCode = 400;
      done(error);
    }
  });

  registerErrorHandling(app);
  await app.register(helmet);
  await app.register(rateLimit, { global: false });
  await registerAuth(app, config);

  await app.register(authRoutes, {
    loginRateLimit: config.loginRateLimit,
    registerRateLimit: config.registerRateLimit,
    registration: config.registration,
    registrationCode: config.registrationCode,
  });
  await app.register(projectRoutes);
  await app.register(sectionRoutes);
  await app.register(taskRoutes);
  await app.register(opsRoutes);
  await app.register(transferRoutes);
  await app.register(viewRoutes);
  await app.register(trashRoutes);
  return app;
}
