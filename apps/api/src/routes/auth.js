import { hash, verify } from '@node-rs/argon2';
import { DomainError, parseInputWith } from '../http/parse.js';
import { loginSchema } from '@onward/domain';

/** Hash pro neexistující účet: ověření trvá stejně dlouho, takže čas neprozradí, zda e-mail existuje. */
const DUMMY_HASH = await hash('onward-dummy-password');

/** UC-15: přihlášení a odhlášení. */
export default async function authRoutes(app, { loginRateLimit = 10 } = {}) {
  const users = app.mongo.db.collection('users');

  app.post(
    '/api/auth/login',
    // Omezení počtu pokusů proti hádání hesla: 10 pokusů (výchozí) za 15 minut pro dvojici IP + e-mail.
    {
      config: {
        rateLimit: {
          max: loginRateLimit,
          timeWindow: '15 minutes',
          // Až po načtení těla, aby klíč mohl obsahovat e-mail.
          hook: 'preHandler',
          keyGenerator: (request) =>
            `${request.ip}:${String(request.body?.email ?? '')
              .trim()
              .toLowerCase()}`,
        },
      },
    },
    async (request) => {
      const { email, password } = parseInputWith(loginSchema, request.body);
      const user = await users.findOne({ email });
      const ok = await verify(user?.passwordHash ?? DUMMY_HASH, password);
      if (!user || !ok) throw new DomainError('UNAUTHORIZED', 'bad credentials');
      request.session.set('userId', user._id);
      return { user: { id: user._id, email: user.email } };
    },
  );

  app.post('/api/auth/logout', async (request, reply) => {
    request.session.delete();
    return reply.code(204).send();
  });

  app.get('/api/auth/me', { preHandler: app.requireUser }, async (request) => {
    const user = await users.findOne({ _id: request.userId });
    if (!user) throw new DomainError('UNAUTHORIZED');
    return { user: { id: user._id, email: user.email } };
  });
}
