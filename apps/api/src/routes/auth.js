import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { hash, verify } from '@node-rs/argon2';
import {
  changePasswordSchema,
  deleteAccountSchema,
  loginSchema,
  registerSchema,
} from '@onward/domain';
import { z } from 'zod';
import { attemptLimiter, clientKey } from '../http/attempts.js';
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
 * TS7: přihlášená zařízení (seznam, odhlášení jednoho i ostatních).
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
  const sessions = db.collection('sessions');
  // Neznámá hodnota nebo `code` bez kódu (pustil by každého s prázdným kódem) = zavřeno.
  const registrationMode =
    registration === 'open' || (registration === 'code' && registrationCode)
      ? registration
      : 'closed';

  // Limity pokusů podle klienta (TS6: IPv6 po sítích /64, `clientKey`).
  const FIFTEEN_MINUTES = 15 * 60 * 1000;
  // Hádání hesla jednoho účtu: dvojice klient + e-mail. Útočník tak nezamkne cizí účet.
  const loginAttempts = attemptLimiter({ max: loginRateLimit, windowMs: FIFTEEN_MINUTES });
  // Jedno heslo zkoušené na mnoho e-mailů z jednoho klienta (limit výše to nezachytí).
  const loginAttemptsPerClient = attemptLimiter({
    max: loginRateLimit * 5,
    windowMs: FIFTEEN_MINUTES,
  });
  // Málo registrací z jednoho klienta: brzdí hromadné zakládání účtů i zjišťování e-mailů.
  const registrations = attemptLimiter({ max: registerRateLimit, windowMs: 60 * 60 * 1000 });

  /** Ověří heslo přihlášeného uživatele (změna hesla, smazání účtu). */
  async function verifyCurrentUser(request, password) {
    const user = await users.findOne({ _id: request.userId });
    if (!user) throw new DomainError('UNAUTHORIZED');
    if (!(await verify(user.passwordHash, password))) {
      throw new DomainError('WRONG_PASSWORD', 'wrong password');
    }
    return user;
  }

  // Hádání hesla přihlášeného uživatele (po krádeži session): změna hesla a smazání účtu
  // sdílejí jedno počítadlo.
  const passwordCheck = {
    preHandler: [
      app.requireUser,
      app.userLimit({ max: loginRateLimit, windowMs: FIFTEEN_MINUTES }),
    ],
  };
  const guarded = { preHandler: app.requireUser };

  /**
   * TS7: odhlásí ostatní zařízení (záznamy v `sessions`). Zvýšená verze přihlášení
   * zneplatní i cookie z doby před TS7 (`upgradeLegacySession` v plugins/auth.js).
   */
  async function revokeOtherSessions(request) {
    const { deletedCount } = await sessions.deleteMany({
      userId: request.userId,
      _id: { $ne: request.sessionId },
    });
    await users.updateOne({ _id: request.userId }, { $inc: { sessionVersion: 1 } });
    return deletedCount;
  }

  // TS5: `backupRetentionDays` = jak dlouho zálohy drží data smazaného účtu (text u smazání účtu).
  app.get('/api/auth/config', async () => ({
    registration: registrationMode,
    backupRetentionDays,
  }));

  app.post('/api/auth/login', async (request) => {
    const who = clientKey(request.ip);
    loginAttemptsPerClient.hit(who);
    // E-mail zkrácený na nejdelší platnou délku: obří klíče by zaplnily paměť limitu.
    const email = String(request.body?.email ?? '')
      .slice(0, 254)
      .trim()
      .toLowerCase();
    loginAttempts.hit(`${who}:${email}`);
    const input = parseInputWith(loginSchema, request.body);
    const user = await users.findOne({ email: input.email });
    const ok = await verify(user?.passwordHash ?? DUMMY_HASH, input.password);
    if (!user || !ok) throw new DomainError('UNAUTHORIZED', 'bad credentials');
    await signIn(app, request, user);
    return { user: publicUser(user) };
  });

  app.post('/api/auth/register', async (request) => {
    registrations.hit(clientKey(request.ip));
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
      createdAt: new Date(),
    };
    try {
      await users.insertOne(user);
    } catch (error) {
      // Unikátní index na e-mail; souběžná registrace stejného e-mailu skončí tady.
      if (error?.code === 11000) throw new DomainError('EMAIL_TAKEN');
      throw error;
    }
    await signIn(app, request, user);
    return { user: publicUser(user) };
  });

  // TS7: odhlášení smaže i záznam přihlášení, kopie cookie pak nikde neplatí.
  app.post('/api/auth/logout', async (request, reply) => {
    const sid = request.session.get('sid');
    if (sid) await sessions.deleteOne({ _id: sid });
    request.session.delete();
    return reply.code(204).send();
  });

  app.get('/api/auth/me', guarded, async (request) => {
    const user = await users.findOne({ _id: request.userId });
    if (!user) throw new DomainError('UNAUTHORIZED');
    return { user: publicUser(user) };
  });

  /** Změna hesla: ostatní zařízení se odhlásí, toto zůstane. */
  app.post('/api/auth/password', passwordCheck, async (request) => {
    const { currentPassword, newPassword } = parseInputWith(changePasswordSchema, request.body);
    const user = await verifyCurrentUser(request, currentPassword);
    assertStrongPassword(newPassword, user.email);
    await users.updateOne({ _id: user._id }, { $set: { passwordHash: await hash(newPassword) } });
    await revokeOtherSessions(request);
    return { user: publicUser(user) };
  });

  /** TS7: přihlášená zařízení, toto první, ostatní od naposledy aktivního. */
  app.get('/api/auth/sessions', guarded, async (request) => {
    const found = await sessions
      .find({ userId: request.userId })
      .sort({ lastSeenAt: -1 })
      .limit(200)
      .toArray();
    const list = found.map((session) => ({
      id: session._id,
      current: session._id === request.sessionId,
      browser: session.browser ?? null,
      os: session.os ?? null,
      createdAt: session.createdAt.toISOString(),
      lastSeenAt: session.lastSeenAt.toISOString(),
    }));
    return { sessions: list.sort((a, b) => Number(b.current) - Number(a.current)) };
  });

  /** TS7: odhlásí jedno zařízení. Vlastní přihlášení = odhlášení i tady. */
  const sessionParams = z.object({ id: z.uuid() });
  app.delete('/api/auth/sessions/:id', guarded, async (request, reply) => {
    const { id } = parseInputWith(sessionParams, request.params);
    const { deletedCount } = await sessions.deleteOne({ _id: id, userId: request.userId });
    if (deletedCount === 0) throw new DomainError('NOT_FOUND');
    if (id === request.sessionId) request.session.delete();
    return reply.code(204).send();
  });

  /** Odhlásit ostatní zařízení (např. po přihlášení na cizím počítači); toto zůstane. */
  app.post('/api/auth/sessions/revoke', guarded, async (request) => ({
    revoked: await revokeOtherSessions(request),
  }));

  /** Smazání účtu i se všemi daty. Jedna transakce: buď zmizí všechno, nebo nic. */
  app.delete('/api/auth/account', passwordCheck, async (request, reply) => {
    const { password } = parseInputWith(deleteAccountSchema, request.body);
    const user = await verifyCurrentUser(request, password);
    await client.withSession((session) =>
      session.withTransaction(async () => {
        // Postupně: transakce MongoDB nedovolí souběžné operace v jedné session.
        for (const name of OWNED_COLLECTIONS) {
          await db.collection(name).deleteMany({ ownerId: user._id }, { session });
        }
        await sessions.deleteMany({ userId: user._id }, { session });
        await users.deleteOne({ _id: user._id }, { session });
      }),
    );
    request.session.delete();
    return reply.code(204).send();
  });
}
