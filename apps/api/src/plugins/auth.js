import { randomUUID } from 'node:crypto';
import secureSession from '@fastify/secure-session';
import { DomainError } from '@onward/domain';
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
 * Odhlášení, odvolání jednoho zařízení, změna hesla i smazání účtu záznam smažou, takže
 * zkopírovaná cookie přestane platit hned. Bez záznamu v DB nepomůže ani uniklý klíč.
 *
 * Klíč cookie může být pole (`[nový, starý, …]`): šifruje se prvním, dešifruje kterýmkoli
 * a cookie se starým klíčem dostane v odpovědi novou podobu (rotace klíče, config.js).
 *
 * @param {import('fastify').FastifyInstance} app
 * @param {{ sessionKey: Buffer | Buffer[], cookieSecure?: boolean, cookieMigrationUntil?: number,
 *   userRateLimit?: number }} options
 */
export async function registerAuth(
  app,
  { sessionKey, cookieSecure, cookieMigrationUntil = 0, userRateLimit = 600 },
) {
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
  // TS6: požadavků za minutu na přihlášeného uživatele (všechny trasy s `requireUser`).
  const userRequests = attemptLimiter({ name: 'user', max: userRateLimit, windowMs: 60_000 });

  /**
   * preHandler pro chráněné trasy: bez platného přihlášení 401. Odvolané přihlášení (TS3)
   * má vlastní kód `SESSION_REVOKED`: klient podle něj smaže data uložená v zařízení
   * stejně jako u jiné 401, jen na přihlášení vysvětlí proč.
   */
  app.decorate('requireUser', async (request) => {
    const sid = request.session.get('sid') ?? (await upgradeLegacySession(request));
    const session = await sessions.findOne({ _id: sid });
    if (!session) {
      // TS12: odhlášené nebo odvolané zařízení, nebo kopie cookie po odhlášení.
      audit(request, 'auth.session_rejected', { reason: 'revoked' });
      request.session.delete();
      throw new DomainError('SESSION_REVOKED', 'session revoked');
    }
    request.userId = session.userId;
    request.sessionId = sid;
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
      { projection: { sessionVersion: 1, legacySessionsDisabled: 1 } },
    );
    if (
      !user ||
      user.legacySessionsDisabled ||
      (user.sessionVersion ?? 0) !== (request.session.get('sv') ?? 0)
    ) {
      audit(request, 'auth.session_rejected', { reason: 'legacy_revoked', userId });
      request.session.delete();
      throw new DomainError('SESSION_REVOKED', 'session revoked');
    }
    return signIn(app, request, user);
  }
}

/**
 * Přihlásí uživatele v tomto zařízení (přihlášení, registrace): nový záznam v `sessions`
 * a jeho id v cookie. Obsah předchozí cookie (jiný účet, starý formát) se zahodí.
 * @returns {Promise<string>} id přihlášení
 */
export async function signIn(app, request, user) {
  const now = new Date();
  const sid = randomUUID();
  await app.mongo.db.collection('sessions').insertOne({
    _id: sid,
    userId: user._id,
    ...describeDevice(request.headers['user-agent']),
    createdAt: now,
    lastSeenAt: now,
    // Stejná doba jako platnost cookie; TTL index záznam potom smaže.
    expiresAt: new Date(now.getTime() + THIRTY_DAYS * 1000),
  });
  request.session.regenerate();
  request.session.set('sid', sid);
  return sid;
}
