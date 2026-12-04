import secureSession from '@fastify/secure-session';
import { DomainError } from '@onward/domain';

const THIRTY_DAYS = 30 * 24 * 60 * 60;

/**
 * Šifrovaná session cookie. Obsah (id uživatele) je zašifrovaný klíčem
 * serveru, takže ho klient nepřečte ani nezfalšuje. Server si nic nepamatuje.
 *
 * - HttpOnly: JavaScript stránky cookie nevidí (ochrana proti XSS krádeži),
 * - SameSite=Strict: prohlížeč ji nepošle z cizího webu (ochrana proti CSRF),
 * - Secure: jen přes HTTPS (v produkci).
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

  /** preHandler pro chráněné trasy: bez přihlášení 401. */
  app.decorate('requireUser', async (request) => {
    const userId = request.session.get('userId');
    if (!userId) throw new DomainError('UNAUTHORIZED');
    request.userId = userId;
  });
}
