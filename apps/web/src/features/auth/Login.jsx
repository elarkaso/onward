/* eslint-disable jsx-a11y/no-autofocus -- fokus v dialogu a v přihlášení se řídí záměrně (D2: začíná na „Zrušit“) */
import { useQueryClient } from '@tanstack/react-query';
import { loginSchema } from '@onward/domain';
import { useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router';
import { api, ApiError } from '../../api/client.js';
import { keys } from '../../api/keys.js';
import { useMe } from '../../api/queries.js';
import { ERROR_MESSAGES } from '../../errors.js';
import { Button } from '../../ui/Button.jsx';
import { Icon } from '../../ui/Icon.jsx';
import { TextField } from '../../ui/TextField.jsx';
import { clearPersistedCache } from '../../app/persist.js';
import styles from './Login.module.css';

/** Id posledního přihlášeného uživatele v tomto zařízení (komu patří uložená cache). */
const LAST_USER_KEY = 'onward.lastUser';

const BAD_CREDENTIALS = 'Nesprávný e-mail nebo heslo. Zkontrolujte údaje a zkuste to znovu.';

export function Login() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const { data: user } = useMe();
  const [error, setError] = useState(null);
  const [pending, setPending] = useState(false);

  if (user) return <Navigate to="/" replace />;

  async function submit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const parsed = loginSchema.safeParse({
      email: form.get('email'),
      password: form.get('password'),
    });
    if (!parsed.success) {
      setError('Zadejte e-mail ve tvaru jmeno@domena.cz a heslo.');
      return;
    }
    setPending(true);
    setError(null);
    try {
      const data = await api.post('/api/auth/login', parsed.data);
      // Uložená cache (N7) patří poslednímu uživateli zařízení; jiný účet začíná načisto.
      if (localStorage.getItem(LAST_USER_KEY) !== data.user.id) {
        await clearPersistedCache(queryClient);
        localStorage.setItem(LAST_USER_KEY, data.user.id);
      }
      queryClient.setQueryData(keys.me, data.user);
      navigate(location.state?.from ?? '/', { replace: true });
    } catch (e) {
      setError(
        e instanceof ApiError && e.status === 401
          ? BAD_CREDENTIALS
          : (ERROR_MESSAGES[e?.code] ?? ERROR_MESSAGES.INTERNAL),
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <main className={styles.page}>
      <form className={styles.card} onSubmit={submit} noValidate>
        <div className={styles.logo}>
          <span className={styles.mark}>
            <Icon name="arrow" />
          </span>
          Onward
        </div>
        <h1 className={styles.title}>Přihlášení</h1>
        <TextField label="E-mail" name="email" type="email" autoComplete="username" autoFocus />
        <TextField label="Heslo" name="password" type="password" autoComplete="current-password" />
        {error ? (
          <div className={styles.error} role="alert">
            <Icon name="alert" />
            <span>{error}</span>
          </div>
        ) : null}
        <Button variant="primary" type="submit" isDisabled={pending}>
          Přihlásit se
        </Button>
      </form>
    </main>
  );
}
