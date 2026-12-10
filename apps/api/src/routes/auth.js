import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { hash, verify } from '@node-rs/argon2';
import {
  changePasswordSchema,
  deleteAccountSchema,
  loginSchema,
  registerSchema,
} from '@onward/domain';
import { z } from 'zod';
import { SESSION_LIST_LIMIT } from '../config.js';
import { countLabels, measureUsage } from '../db/usage.js';
import { LOGIN_CLIENT_MULTIPLIER, attemptLimiter, clientKey } from '../http/attempts.js';
import { audit } from '../http/audit.js';
import { DomainError, parseInputWith } from '../http/parse.js';
import { newAccountPlan, planSummary } from '../plans.js';
import { signIn } from '../plugins/auth.js';
import { describeDevice } from '../security/device.js';
import { isWeakPassword } from '../security/passwords.js';

/** Hash pro neexistující účet: ověření trvá stejně dlouho, takže čas neprozradí, zda e-mail existuje. */
const DUMMY_HASH = await hash('onward-dummy-password');

/** Kolekce s daty uživatele (`ownerId`), které smazání účtu odstraní (N18: i výstupní fronta změn). */
export const OWNED_COLLECTIONS = [
  'projects',
  'sections',
  'tasks',
  'ops',
  'opChunks',
  'commandReceipts',
  'changeEvents',
];

/** F1: `plan` = tarif účtu (`planSummary`), web podle něj zapíná placené funkce. */
const publicUser = (user) => ({ id: user._id, email: user.email, plan: planSummary(user) });

/** F1: kvóty, které stránka Účet ukazuje (potvrzení příkazů jsou technický limit). */
const PLAN_QUOTA_FIELDS = [
  'projects',
  'sections',
  'tasks',
  'tasksPerProject',
  'noteBytes',
  'retainedBytes',
  // F3: různé štítky (čerpání se měří z úkolů, `countLabels`).
  'labels',
];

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
 *   backupRetentionDays?: number | null, emailHash: (email: string) => string }} options
 *   TS4: bez výslovné volby je registrace zavřená; TS12: `emailHash` = pseudonym e-mailu do logu
 */
export default async function authRoutes(
  app,
  {
    loginRateLimit = 10,
    registerRateLimit = 5,
    registration = 'closed',
    registrationCode = null,
    backupRetentionDays = null,
    emailHash,
  },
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
  const loginAttempts = attemptLimiter({
    name: 'login',
    max: loginRateLimit,
    windowMs: FIFTEEN_MINUTES,
  });
  // Jedno heslo zkoušené na mnoho e-mailů z jednoho klienta (limit výše to nezachytí).
  const loginAttemptsPerClient = attemptLimiter({
    name: 'login_client',
    max: loginRateLimit * LOGIN_CLIENT_MULTIPLIER,
    windowMs: FIFTEEN_MINUTES,
  });
  // Málo registrací z jednoho klienta: brzdí hromadné zakládání účtů i zjišťování e-mailů.
  const registrations = attemptLimiter({
    name: 'register',
    max: registerRateLimit,
    windowMs: 60 * 60 * 1000,
  });

  /**
   * Ověří heslo přihlášeného uživatele (změna hesla, smazání účtu). TS12: špatné heslo
   * u přihlášeného uživatele může znamenat ukradenou cookie, proto jde do logu.
   * @param {'password' | 'account_delete'} action
   */
  async function verifyCurrentUser(request, password, action) {
    const user = await users.findOne({ _id: request.userId });
    if (!user) throw new DomainError('UNAUTHORIZED');
    if (!(await verify(user.passwordHash, password))) {
      audit(request, 'auth.password_check_failed', { action });
      throw new DomainError('WRONG_PASSWORD', 'wrong password');
    }
    return user;
  }

  // Hádání hesla přihlášeného uživatele (po krádeži session): změna hesla a smazání účtu
  // sdílejí jedno počítadlo.
  const passwordCheck = {
    preHandler: [
      app.requireUser,
      app.userLimit({ name: 'password', max: loginRateLimit, windowMs: FIFTEEN_MINUTES }),
    ],
  };
  const guarded = { preHandler: app.requireUser };

  // Staré účty i relace před TS37 mají implicitně verzi 0, nezávisle na verzi staré cookie.
  const atVersion = (version) => (version === 0 ? { $in: [null, 0] } : version);

  /** Přepne účet a zachované zařízení atomicky. Reset ani jiná změna nemohou oživit relaci. */
  async function revokeOtherSessions(request, passwordHash = undefined) {
    const version = request.credentialVersion ?? 0;
    const revoked = await client.withSession((session) =>
      session.withTransaction(async () => {
        const changed = await users.updateOne(
          { _id: request.userId, credentialVersion: atVersion(version) },
          {
            $inc: { credentialVersion: 1 },
            ...(passwordHash === undefined ? {} : { $set: { passwordHash } }),
          },
          { session },
        );
        if (!changed.matchedCount) throw new DomainError('SESSION_REVOKED');
        const kept = await sessions.updateOne(
          { _id: request.sessionId, userId: request.userId, credentialVersion: atVersion(version) },
          { $set: { credentialVersion: version + 1 } },
          { session },
        );
        if (!kept.matchedCount) throw new DomainError('SESSION_REVOKED');
        const { deletedCount } = await sessions.deleteMany(
          { userId: request.userId, _id: { $ne: request.sessionId } },
          { session },
        );
        return deletedCount;
      }),
    );
    // N18: živá spojení odvolaných zařízení skončí hned, ne až při další kontrole.
    app.events.revokeOwner(request.userId, request.sessionId);
    return revoked;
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
    // Parser JSON pouští jen objekty (app.js), validace přijde až po započtení pokusu.
    const body = /** @type {Record<string, unknown>} */ (request.body ?? {});
    const email = String(body.email ?? '')
      .slice(0, 254)
      .trim()
      .toLowerCase();
    loginAttempts.hit(`${who}:${email}`);
    const input = parseInputWith(loginSchema, request.body);
    const user = await users.findOne({ email: input.email });
    const ok = await verify(user?.passwordHash ?? DUMMY_HASH, input.password);
    if (!user?.passwordHash || !ok) {
      // TS12: neznámý e-mail i špatné heslo; e-mail jen jako pseudonym (stejný účet = stejný hash).
      audit(request, 'auth.login_failed', {
        reason: user ? 'wrong_password' : 'unknown_email',
        emailHash: emailHash(input.email),
        ...(user ? { userId: user._id } : {}),
      });
      throw new DomainError('UNAUTHORIZED', 'bad credentials');
    }
    if (!(await signIn(app, request, user)))
      throw new DomainError('UNAUTHORIZED', 'bad credentials');
    audit(request, 'auth.login', {
      userId: user._id,
      ...describeDevice(request.headers['user-agent']),
    });
    return { user: publicUser(user) };
  });

  app.post('/api/auth/register', async (request) => {
    registrations.hit(clientKey(request.ip));
    if (registrationMode === 'closed') {
      audit(request, 'auth.register_failed', { reason: 'closed' });
      throw new DomainError('REGISTRATION_CLOSED');
    }
    const { email, password, code } = parseInputWith(registerSchema, request.body);
    if (registrationMode === 'code' && !sameCode(code ?? '', registrationCode)) {
      audit(request, 'auth.register_failed', { reason: 'invalid_code' });
      throw new DomainError('INVALID_CODE');
    }
    assertStrongPassword(password, email);
    const now = new Date();
    const user = {
      _id: randomUUID(),
      email,
      passwordHash: await hash(password),
      opSeq: 0,
      createdAt: now,
      // F1: nový účet má tarif free se zkušební dobou placeného tarifu.
      ...newAccountPlan(now),
    };
    try {
      await users.insertOne(user);
    } catch (error) {
      // Unikátní index na e-mail; souběžná registrace stejného e-mailu skončí tady.
      if (error?.code === 11000) {
        audit(request, 'auth.register_failed', {
          reason: 'email_taken',
          emailHash: emailHash(email),
        });
        throw new DomainError('EMAIL_TAKEN');
      }
      throw error;
    }
    if (!(await signIn(app, request, user))) throw new DomainError('UNAUTHORIZED');
    audit(request, 'auth.register', { userId: user._id });
    return { user: publicUser(user) };
  });

  // TS7: odhlášení smaže i záznam přihlášení, kopie cookie pak nikde neplatí.
  app.post('/api/auth/logout', async (request, reply) => {
    const sid = request.session.get('sid');
    const ended = sid ? await sessions.findOneAndDelete({ _id: sid }) : null;
    if (sid) app.events.revokeSession(sid);
    if (ended) audit(request, 'auth.logout', { userId: ended.userId });
    request.session.delete();
    return reply.code(204).send();
  });

  app.get('/api/auth/me', guarded, async (request) => {
    const user = await users.findOne({ _id: request.userId });
    if (!user) throw new DomainError('UNAUTHORIZED');
    return { user: publicUser(user) };
  });

  /**
   * F1: tarif účtu, jeho kvóty a čerpání (stránka Účet). Účet bez počítadel (z doby před TS6)
   * se změří z dat.
   */
  app.get('/api/auth/plan', guarded, async (request) => {
    const user = await users.findOne(
      { _id: request.userId },
      { projection: { plan: 1, planUntil: 1, trialUntil: 1, usage: 1 } },
    );
    if (!user) throw new DomainError('UNAUTHORIZED');
    const plan = planSummary(user);
    const quotas = app.quotasByPlan[plan.id];
    const usage = {
      ...(user.usage ?? (await measureUsage(db, user._id))),
      labels: await countLabels(db, user._id),
    };
    return {
      plan,
      quotas: Object.fromEntries(PLAN_QUOTA_FIELDS.map((field) => [field, quotas[field]])),
      usage: Object.fromEntries(
        PLAN_QUOTA_FIELDS.filter((field) => field !== 'tasksPerProject').map((field) => [
          field,
          usage[field] ?? 0,
        ]),
      ),
    };
  });

  /** Změna hesla: ostatní zařízení se odhlásí, toto zůstane. */
  app.post('/api/auth/password', passwordCheck, async (request) => {
    const { currentPassword, newPassword } = parseInputWith(changePasswordSchema, request.body);
    const user = await verifyCurrentUser(request, currentPassword, 'password');
    assertStrongPassword(newPassword, user.email);
    const revoked = await revokeOtherSessions(request, await hash(newPassword));
    audit(request, 'auth.password_changed', { revokedSessions: revoked });
    return { user: publicUser(user) };
  });

  /** TS7: přihlášená zařízení, toto první, ostatní od naposledy aktivního. */
  app.get('/api/auth/sessions', guarded, async (request) => {
    const found = await sessions
      .find({
        userId: request.userId,
        credentialVersion: atVersion(request.credentialVersion ?? 0),
        // Záznam po `expiresAt` už neplatí, i když ho TTL index ještě neuklidil.
        expiresAt: { $gt: new Date() },
      })
      .sort({ lastSeenAt: -1 })
      .limit(SESSION_LIST_LIMIT)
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
    app.events.revokeSession(id);
    audit(request, 'auth.sessions_revoked', {
      revokedSessions: 1,
      current: id === request.sessionId,
    });
    if (id === request.sessionId) request.session.delete();
    return reply.code(204).send();
  });

  /** Odhlásit ostatní zařízení (např. po přihlášení na cizím počítači); toto zůstane. */
  app.post('/api/auth/sessions/revoke', guarded, async (request) => {
    const revoked = await revokeOtherSessions(request);
    audit(request, 'auth.sessions_revoked', { revokedSessions: revoked, current: false });
    return { revoked };
  });

  /** Smazání účtu i se všemi daty. Jedna transakce: buď zmizí všechno, nebo nic. */
  app.delete('/api/auth/account', passwordCheck, async (request, reply) => {
    const { password } = parseInputWith(deleteAccountSchema, request.body);
    const user = await verifyCurrentUser(request, password, 'account_delete');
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
    app.events.revokeOwner(user._id);
    audit(request, 'auth.account_deleted');
    request.session.delete();
    return reply.code(204).send();
  });
}
