import { useQueryClient } from '@tanstack/react-query';
import { request } from '../../api/client.js';
import { keys } from '../../api/keys.js';
import { useSessions } from '../../api/queries.js';
import { errorMessage } from '../../errors.js';
import { formatDate, formatTime } from '../../i18n/dates.js';
import { useLocale, useT } from '../../i18n/index.js';
import { Button } from '../../ui/Button.jsx';
import { showToast } from '../undo/store.js';
import styles from './AccountPage.module.css';

/** „Firefox, Linux“; co server nepoznal, vynechá. */
function deviceName(session, t) {
  const parts = [session.browser, session.os].filter(Boolean);
  return parts.length ? parts.join(', ') : t('account.sessions.unknown');
}

/**
 * TS7: přihlášená zařízení. Toto zařízení je první a odhlásit se dá jen tlačítkem
 * Odhlásit v menu; ostatní jednotlivě nebo všechna najednou.
 */
export function Devices() {
  const t = useT();
  const locale = useLocale();
  const queryClient = useQueryClient();
  const { data: sessions } = useSessions();

  async function signOut(path, method, message) {
    try {
      await request(method, path);
      showToast({ message });
    } catch (e) {
      showToast({ message: errorMessage(e), tone: 'error' });
    } finally {
      queryClient.invalidateQueries({ queryKey: keys.sessions });
    }
  }

  return (
    <section className={styles.card} aria-labelledby="account-sessions">
      <h2 id="account-sessions" className={styles.heading}>
        {t('account.sessions.title')}
      </h2>
      <p className={styles.text}>{t('account.sessions.text')}</p>
      {sessions?.length ? (
        <ul className={styles.devices}>
          {sessions.map((session) => {
            const name = deviceName(session, t);
            return (
              <li key={session.id} className={styles.device}>
                <div className={styles.deviceText}>
                  <span className={styles.deviceName}>{name}</span>
                  <small className={styles.text}>
                    {session.current
                      ? t('account.sessions.current')
                      : t('account.sessions.lastSeen', {
                          date: formatDate(session.lastSeenAt, locale),
                          time: formatTime(session.lastSeenAt, locale),
                          since: formatDate(session.createdAt, locale),
                        })}
                  </small>
                </div>
                {session.current ? null : (
                  <Button
                    variant="ghost"
                    aria-label={t('account.sessions.signOutDevice', { device: name })}
                    onPress={() =>
                      signOut(
                        `/api/auth/sessions/${session.id}`,
                        'DELETE',
                        t('account.sessions.signedOut', { device: name }),
                      )
                    }
                  >
                    {t('account.sessions.signOut')}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      ) : null}
      <div className={styles.actions}>
        <Button
          icon="logout"
          onPress={() => signOut('/api/auth/sessions/revoke', 'POST', t('account.sessions.done'))}
        >
          {t('account.sessions.button')}
        </Button>
      </div>
    </section>
  );
}
