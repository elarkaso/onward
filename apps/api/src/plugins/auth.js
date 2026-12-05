import secureSession from '@fastify/secure-session';
import { DomainError } from '@onward/domain';

const THIRTY_DAYS = 30 * 24 * 60 * 60;

/**
 * Šifrovaná session cookie. Obsah (id uživatele) je zašifrovaný klíčem
 * serveru, takže ho klient nepřečte ani nezfalšuje.
 *
 * - HttpOnly: JavaScript stránky cookie nevidí (ochrana proti XSS krádeži),
 * - SameSite=Strict: prohlížeč ji nepošle z cizího webu (ochrana proti CSRF),
 * - Secure: jen přes HTTPS (v produkci).
 *
 * N11: cookie nese i verzi přihlášení (`sv`). Změna hesla verzi zvýší a smazání účtu
 * odstraní uživatele, takže cookie ostatních zařízení přestanou platit. Bezstavová
 * cookie se jinak odvolat nedá.
 */
export async function registerAuth(app, { sessionKey, cookieSecure }) {
  await app.register(secureSession, {
    key: sessionKey,
    cookieName: 'onward_session',
    expiry: THIRTY_DAYS,
    cookie: {
      path: '/',
      httpOnly: true,
      sameSite: 'strict',
      secure: cookieSecure,
      maxAge: THIRTY_DAYS,
    },
  });

  const users = app.mongo.db.collection('users');

  /**
   * preHandler pro chráněné trasy: bez platného přihlášení 401. Odvolané přihlášení (TS3)
   * má vlastní kód `SESSION_REVOKED`: klient podle něj smaže data uložená v zařízení
   * stejně jako u jiné 401, jen na přihlášení vysvětlí proč.
   */
  app.decorate('requireUser', async (request) => {
    const userId = request.session.get('userId');
    if (!userId) throw new DomainError('UNAUTHORIZED');
    const user = await users.findOne({ _id: userId }, { projection: { sessionVersion: 1 } });
    if (!user || (user.sessionVersion ?? 0) !== (request.session.get('sv') ?? 0)) {
      request.session.delete();
      throw new DomainError('SESSION_REVOKED', 'session revoked');
    }
    request.userId = userId;
  });
}

/** Přihlásí uživatele v této session (po přihlášení, registraci i změně hesla). */
export function signIn(request, user) {
  request.session.set('userId', user._id);
  request.session.set('sv', user.sessionVersion ?? 0);
}
