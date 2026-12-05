import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { hash, verify } from '@node-rs/argon2';
import {
  changePasswordSchema,
  deleteAccountSchema,
  loginSchema,
  registerSchema,
} from '@onward/domain';
import { attemptLimiter } from '../http/attempts.js';
import { DomainError, parseInputWith } from '../http/parse.js';
import { signIn } from '../plugins/auth.js';
import { isWeakPassword } from '../security/passwords.js';

/** Hash pro neexistující účet: ověření trvá stejně dlouho, takže čas neprozradí, zda e-mail existuje. */
const DUMMY_HASH = await hash('onward-dummy-password');

/** Kolekce s daty uživatele (`ownerId`), které smazání účtu odstraní. */
const OWNED_COLLECTIONS = ['projects', 'sections', 'tasks', 'ops'];

const publicUser = (user) => ({ id: user._id, email: user.email });

/** Porovnání kódu v konstantním čase (délka kódu se neprozradí, obsah taky ne). */
const sameCode = (a, b) =>
  timingSafeEqual(
    createHash('sha256').update(String(a)).digest(),
    createHash('sha256').update(String(b)).digest(),
  );

/** TS4: běžné heslo nebo e-mail účtu jako heslo → 400 WEAK_PASSWORD. */
function assertStrongPassword(password, email) {
  if (isWeakPassword(password, email)) throw new DomainError('WEAK_PASSWORD');
}

/**
 * UC-15: přihlášení a odhlášení. N11: registrace, změna hesla, smazání účtu.
 * @param {import('fastify').FastifyInstance} app
 * @param {{ loginRateLimit?: number, registerRateLimit?: number,
 *   registration?: 'open' | 'code' | 'closed', registrationCode?: string | null,
 *   backupRetentionDays?: number | null }} options
 *   TS4: bez výslovné volby je registrace zavřená
 */
export default async function authRoutes(
  app,
  {
    loginRateLimit = 10,
    registerRateLimit = 5,
    registration = 'closed',
    registrationCode = null,
    backupRetentionDays = null,
  } = {},
) {
  const { client, db } = app.mongo;
  const users = db.collection('users');
  // Neznámá hodnota nebo `code` bez kódu (pustil by každého s prázdným kódem) = zavřeno.
  const registrationMode =
    registration === 'open' || (registration === 'code' && registrationCode)
      ? registration
      : 'closed';
  // Jedno heslo zkoušené na mnoho e-mailů z jedné IP (limit IP + e-mail to nezachytí).
  const loginAttemptsPerIp = attemptLimiter({
    max: loginRateLimit * 5,
    windowMs: 15 * 60 * 1000,
  });

  /** Ověří heslo přihlášeného uživatele (změna hesla, smazání účtu). */
  async function verifyCurrentUser(request, password) {
    const user = await users.findOne({ _id: request.userId });
    if (!user) throw new DomainError('UNAUTHORIZED');
    if (!(await verify(user.passwordHash, password))) {
      throw new DomainError('WRONG_PASSWORD', 'wrong password');
    }
    return user;
  }

  // Omezení pokusů o heslo přihlášeného uživatele (hádání po krádeži session).
  const perUserLimit = {
    config: {
      rateLimit: {
        max: loginRateLimit,
        timeWindow: '15 minutes',
        keyGenerator: (request) => `user:${request.session.get('userId') ?? request.ip}`,
      },
    },
    preHandler: app.requireUser,
  };

  // TS5: `backupRetentionDays` = jak dlouho zálohy drží data smazaného účtu (text u smazání účtu).
  app.get('/api/auth/config', async () => ({
    registration: registrationMode,
    backupRetentionDays,
  }));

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
          // E-mail zkrácený na nejdelší platnou délku: obří klíče by zaplnily paměť limitu.
          keyGenerator: (request) =>
            `${request.ip}:${String(request.body?.email ?? '')
              .slice(0, 254)
              .trim()
              .toLowerCase()}`,
        },
      },
    },
    async (request) => {
      loginAttemptsPerIp.hit(request.ip);
      const { email, password } = parseInputWith(loginSchema, request.body);
      const user = await users.findOne({ email });
      const ok = await verify(user?.passwordHash ?? DUMMY_HASH, password);
      if (!user || !ok) throw new DomainError('UNAUTHORIZED', 'bad credentials');
      signIn(request, user);
      return { user: publicUser(user) };
    },
  );

  app.post(
    '/api/auth/register',
    // Málo registrací z jedné IP: brzdí hromadné zakládání účtů i zjišťování, které e-maily existují.
    { config: { rateLimit: { max: registerRateLimit, timeWindow: '1 hour' } } },
    async (request) => {
      if (registrationMode === 'closed') throw new DomainError('REGISTRATION_CLOSED');
      const { email, password, code } = parseInputWith(registerSchema, request.body);
      if (registrationMode === 'code' && !sameCode(code ?? '', registrationCode)) {
        throw new DomainError('INVALID_CODE');
      }
      assertStrongPassword(password, email);
      const user = {
        _id: randomUUID(),
        email,
        passwordHash: await hash(password),
        opSeq: 0,
        sessionVersion: 0,
        createdAt: new Date(),
      };
      try {
        await users.insertOne(user);
      } catch (error) {
        // Unikátní index na e-mail; souběžná registrace stejného e-mailu skončí tady.
        if (error?.code === 11000) throw new DomainError('EMAIL_TAKEN');
        throw error;
      }
      signIn(request, user);
      return { user: publicUser(user) };
    },
  );

  app.post('/api/auth/logout', async (request, reply) => {
    request.session.delete();
    return reply.code(204).send();
  });

  app.get('/api/auth/me', { preHandler: app.requireUser }, async (request) => {
    const user = await users.findOne({ _id: request.userId });
    if (!user) throw new DomainError('UNAUTHORIZED');
    return { user: publicUser(user) };
  });

  /** Změna hesla: ostatní zařízení se odhlásí (nová verze přihlášení), toto zůstane. */
  app.post('/api/auth/password', perUserLimit, async (request) => {
    const { currentPassword, newPassword } = parseInputWith(changePasswordSchema, request.body);
    const user = await verifyCurrentUser(request, currentPassword);
    assertStrongPassword(newPassword, user.email);
    const updated = await users.findOneAndUpdate(
      { _id: user._id },
      { $set: { passwordHash: await hash(newPassword) }, $inc: { sessionVersion: 1 } },
      { returnDocument: 'after' },
    );
    signIn(request, updated);
    return { user: publicUser(updated) };
  });

  /** Odhlásit ostatní zařízení (např. po přihlášení na cizím počítači); toto zůstane. */
  app.post('/api/auth/sessions/revoke', { preHandler: app.requireUser }, async (request) => {
    const updated = await users.findOneAndUpdate(
      { _id: request.userId },
      { $inc: { sessionVersion: 1 } },
      { returnDocument: 'after' },
    );
    if (!updated) throw new DomainError('UNAUTHORIZED');
    signIn(request, updated);
    return { user: publicUser(updated) };
  });

  /** Smazání účtu i se všemi daty. Jedna transakce: buď zmizí všechno, nebo nic. */
  app.delete('/api/auth/account', perUserLimit, async (request, reply) => {
    const { password } = parseInputWith(deleteAccountSchema, request.body);
    const user = await verifyCurrentUser(request, password);
    await client.withSession((session) =>
      session.withTransaction(async () => {
        // Postupně: transakce MongoDB nedovolí souběžné operace v jedné session.
        for (const name of OWNED_COLLECTIONS) {
          await db.collection(name).deleteMany({ ownerId: user._id }, { session });
        }
        await users.deleteOne({ _id: user._id }, { session });
      }),
    );
    request.session.delete();
    return reply.code(204).send();
  });
}
