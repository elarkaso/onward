import { randomUUID } from 'node:crypto';
import secureSession from '@fastify/secure-session';
import { DomainError } from '@onward/domain';
import { DEFAULT_MAX_SESSIONS_PER_USER } from '../config.js';
import { attemptLimiter } from '../http/attempts.js';
import { audit } from '../http/audit.js';
import { describeDevice } from '../security/device.js';

const THIRTY_DAYS = 30 * 24 * 60 * 60;
const LEGACY_COOKIE = 'onward_session';
const HOST_COOKIE = '__Host-onward_session';
/** Jak často se zapisuje „naposledy aktivní“ (zápis při každém požadavku by byl zbytečný). */
const LAST_SEEN_STEP_MS = 5 * 60 * 1000;

/**
 * Šifrovaná session cookie. Obsah je zašifrovaný klíčem serveru, takže ho klient
 * nepřečte ani nezfalšuje.
 *
 * - HttpOnly: JavaScript stránky cookie nevidí (ochrana proti XSS krádeži),
 * - SameSite=Strict: prohlížeč ji nepošle z cizího webu (CSRF; dál viz TS9 v app.js),
 * - Secure: jen přes HTTPS (v produkci).
 *
 * TS7: cookie nese jen id přihlášení (`sid`) a přihlášení samo je záznam v kolekci
 * `sessions` (`userId`, zařízení, `createdAt`, `lastSeenAt`, `expiresAt` s TTL indexem).
 * Odhlášení a odvolání zařízení mažou záznam. TS37: relace navíc platí jen pro verzi
 * přihlašovacích údajů účtu, i když její zápis doběhl až po změně hesla.
 *
 * Klíč cookie může být pole (`[nový, starý, …]`): šifruje se prvním, dešifruje kterýmkoli
 * a cookie se starým klíčem dostane v odpovědi novou podobu (rotace klíče, config.js).
 *
 * @param {import('fastify').FastifyInstance} app
 * @param {{ sessionKey: Buffer | Buffer[], cookieSecure?: boolean, cookieMigrationUntil?: number,
 *   userRateLimit?: number, maxSessionsPerUser?: number }} options
 */
export async function registerAuth(
  app,
  {
    sessionKey,
    cookieSecure,
    cookieMigrationUntil = 0,
    userRateLimit = 600,
    maxSessionsPerUser = DEFAULT_MAX_SESSIONS_PER_USER,
  },
) {
  // TS48: strop současně platných přihlášení jednoho účtu (`signIn` vyřadí nejstarší).
  app.decorate('maxSessionsPerUser', maxSessionsPerUser);
  await app.register(secureSession, {
    key: sessionKey,
    cookieName: cookieSecure ? HOST_COOKIE : LEGACY_COOKIE,
    expiry: THIRTY_DAYS,
    cookie: {
      path: '/',
      httpOnly: true,
      sameSite: 'strict',
      secure: cookieSecure,
      maxAge: THIRTY_DAYS,
    },
  });

  if (cookieSecure && cookieMigrationUntil > Date.now()) {
    // Při přechodu upřednostnit nové jméno i tehdy, když jeho cookie už neplatí.
    app.addHook('onRequest', (request, reply, done) => {
      const oldCookie = request.cookies[LEGACY_COOKIE];
      if (oldCookie !== undefined && Date.now() < cookieMigrationUntil) {
        if (request.cookies[HOST_COOKIE] === undefined) {
          const oldSession = app.decodeSecureSession(oldCookie, request.log);
          if (oldSession?.get('sid') || oldSession?.get('userId')) {
            oldSession.touch();
            request.session = oldSession;
          }
        }
        reply.clearCookie(LEGACY_COOKIE, {
          path: '/',
          secure: true,
          httpOnly: true,
          sameSite: 'strict',
        });
      }
      done();
    });
  }

  const { db } = app.mongo;
  const users = db.collection('users');
  const sessions = db.collection('sessions');

  function rejectSession(request, reason, userId = undefined) {
    audit(request, 'auth.session_rejected', { reason, ...(userId ? { userId } : {}) });
    request.session.delete();
    throw new DomainError('SESSION_REVOKED', 'session revoked');
  }
  // TS6: požadavků za minutu na přihlášeného uživatele (všechny trasy s `requireUser`).
  const userRequests = attemptLimiter({ name: 'user', max: userRateLimit, windowMs: 60_000 });

  /**
   * preHandler pro chráněné trasy: bez platného přihlášení 401. Odvolané přihlášení (TS3)
   * má vlastní kód `SESSION_REVOKED`: klient podle něj smaže data uložená v zařízení
   * stejně jako u jiné 401, jen na přihlášení vysvětlí proč.
   */
  app.decorate('requireUser', async (request) => {
    const sid = request.session.get('sid') ?? (await upgradeLegacySession(request));
    // Jeden snímek: souběžný požadavek zachovaného zařízení nesmí vidět polovinu změny.
    const [session] = await sessions
      .aggregate(
        [
          // Záznam po `expiresAt` platí jen do úklidu TTL indexem (až ~1 min): už neplatí.
          { $match: { _id: sid, expiresAt: { $gt: new Date() } } },
          {
            $lookup: {
              from: 'users',
              localField: 'userId',
              foreignField: '_id',
              pipeline: [{ $project: { _id: 0, credentialVersion: 1 } }],
              as: 'account',
            },
          },
        ],
        { readConcern: { level: 'snapshot' } },
      )
      .toArray();
    const user = session?.account[0];
    if (!user || (session.credentialVersion ?? 0) !== (user.credentialVersion ?? 0)) {
      rejectSession(request, 'revoked');
    }
    request.userId = session.userId;
    request.sessionId = sid;
    request.credentialVersion = session.credentialVersion ?? 0;
    userRequests.hit(session.userId);
    const now = new Date();
    if (now.getTime() - session.lastSeenAt.getTime() > LAST_SEEN_STEP_MS) {
      await sessions.updateOne({ _id: sid }, { $set: { lastSeenAt: now } });
    }
  });

  /**
   * TS6: další limit přihlášeného uživatele pro jednu trasu (drahé nebo citlivé požadavky),
   * použití `preHandler: [app.requireUser, app.userLimit({ … })]`.
   * @param {{ name: string, max: number, windowMs: number }} options `name` = název limitu v logu
   */
  app.decorate('userLimit', (options) => {
    const limiter = attemptLimiter(options);
    return async (request) => limiter.hit(request.userId);
  });

  /**
   * Přechod na TS7: cookie z doby před TS7 nese `userId` a verzi přihlášení `sv` (N11).
   * Platí, dokud verze sedí (změna hesla, „Odhlásit ostatní zařízení“ a CLI ji dál zvyšují),
   * a při prvním požadavku se vymění za záznam v `sessions`. Uživatel se tak po nasazení
   * nemusí znovu přihlašovat a nepřijde o změny čekající v zařízení (TS3 maže data po 401).
   * Starší cookie vyprší nejpozději 30 dní po nasazení TS7; potom jde tahle cesta i pole
   * `users.sessionVersion` odstranit.
   */
  async function upgradeLegacySession(request) {
    const userId = request.session.get('userId');
    if (!userId) throw new DomainError('UNAUTHORIZED');
    const user = await users.findOne(
      { _id: userId },
      { projection: { sessionVersion: 1, legacySessionsDisabled: 1, credentialVersion: 1 } },
    );
    if (
      !user ||
      user.legacySessionsDisabled ||
      (user.sessionVersion ?? 0) !== (request.session.get('sv') ?? 0)
    ) {
      rejectSession(request, 'legacy_revoked', userId);
    }
    return (await signIn(app, request, user)) ?? rejectSession(request, 'legacy_revoked', userId);
  }
}

/**
 * Přihlásí uživatele v tomto zařízení (přihlášení, registrace): nový záznam v `sessions`
 * a jeho id v cookie. Obsah předchozí cookie (jiný účet, starý formát) se zahodí.
 *
 * TS48: účet má nejvýš `app.maxSessionsPerUser` platných přihlášení; nejstarší (`createdAt`,
 * při shodě `_id`) se po vložení nového smažou a jejich SSE spojení skončí. Strop drží i při
 * souběžných přihlášeních: každé nejdřív vloží svůj záznam a potom smaže všechny za prvními N
 * v jednom pevném pořadí, takže poslední z nich vidí všechny vložené záznamy. Slouží-li pořadí
 * nově vydanému přihlášení hůř než N souběžným (vyřadí ho jiné přihlášení dřív, než ho
 * klient dostane), vrací se `null`.
 * @returns {Promise<string | null>} id přihlášení nebo null při změně verze během vydávání
 *   nebo při vyřazení souběžným přihlášením
 */
export async function signIn(app, request, user) {
  const now = new Date();
  const sid = randomUUID();
  const { db } = app.mongo;
  const sessions = db.collection('sessions');
  const credentialVersion = user.credentialVersion ?? 0;
  await sessions.insertOne({
    _id: sid,
    userId: user._id,
    credentialVersion,
    ...describeDevice(request.headers['user-agent']),
    createdAt: now,
    lastSeenAt: now,
    // Stejná doba jako platnost cookie; TTL index záznam potom smaže.
    expiresAt: new Date(now.getTime() + THIRTY_DAYS * 1000),
  });
  const currentUser = await db
    .collection('users')
    .findOne({ _id: user._id }, { projection: { credentialVersion: 1 } });
  if (!currentUser || (currentUser.credentialVersion ?? 0) !== credentialVersion) {
    await sessions.deleteOne({ _id: sid });
    return null;
  }
  await evictOldestSessions(app, request, user._id);
  // Souběžné přihlášení mohlo záznam vyřadit už před dotazem výše; takové cookie se nevydává.
  // Vyřazení až po téhle kontrole je stejné jako vyřazení po vydání: příští požadavek dostane
  // `SESSION_REVOKED`.
  if (!(await sessions.findOne({ _id: sid }, { projection: { _id: 1 } }))) return null;
  request.session.regenerate();
  request.session.set('sid', sid);
  return sid;
}

/** Kolik záznamů se smaže v jednom kole (účet před zavedením stropu může mít tisíce přihlášení). */
const EVICTION_BATCH = 500;

/**
 * TS48: smaže přihlášení účtu nad strop, od nejstaršího, a ukončí jejich SSE spojení. Spojení
 * jiné instance API zavře change stream (smazání záznamu z `sessions`); u `memory` je jediná
 * instance tahle. V paměti je vždy jen jedno kolo.
 * @returns {Promise<number>} kolik záznamů tohle volání skutečně smazalo
 */
async function evictOldestSessions(app, request, userId) {
  const sessions = app.mongo.db.collection('sessions');
  let deleted = 0;
  for (;;) {
    const surplus = await sessions
      .find({ userId, expiresAt: { $gt: new Date() } }, { projection: { _id: 1 } })
      .sort({ createdAt: -1, _id: -1 })
      .skip(app.maxSessionsPerUser)
      .limit(EVICTION_BATCH)
      .toArray();
    if (surplus.length === 0) break;
    const ids = surplus.map((s) => s._id);
    // Souběžné přihlášení mohlo některé z nich smazat dřív: počítá se jen to, co smazalo toto.
    const { deletedCount } = await sessions.deleteMany({ _id: { $in: ids }, userId });
    deleted += deletedCount;
    for (const id of ids) app.events.revokeSession(id);
    if (ids.length < EVICTION_BATCH) break;
  }
  if (deleted > 0) audit(request, 'auth.sessions_evicted', { userId, evictedSessions: deleted });
  return deleted;
}
