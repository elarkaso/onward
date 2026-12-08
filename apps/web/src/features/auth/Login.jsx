/* eslint-disable jsx-a11y/no-autofocus -- fokus v dialogu a v přihlášení se řídí záměrně (D2: začíná na „Zrušit“) */
import { useQueryClient } from '@tanstack/react-query';
import { loginSchema } from '@onward/domain';
import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router';
import { api, ApiError } from '../../api/client.js';
import { useAuthConfig, useMe } from '../../api/queries.js';
import { errorMessage } from '../../errors.js';
import { useT } from '../../i18n/index.js';
import { Button } from '../../ui/Button.jsx';
import { Icon } from '../../ui/Icon.jsx';
import { TextField } from '../../ui/TextField.jsx';
import { LanguageSwitcher } from '../language/LanguageSwitcher.jsx';
import styles from './Login.module.css';
import { finishSignIn } from './session.js';

export function Login() {
  const t = useT();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const { data: user } = useMe();
  const { data: authConfig } = useAuthConfig();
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
      setError(t('auth.invalid'));
      return;
    }
    setPending(true);
    setError(null);
    try {
      const data = await api.post('/api/auth/login', parsed.data);
      await finishSignIn(queryClient, data.user);
      navigate(location.state?.from ?? '/', { replace: true });
    } catch (e) {
      setError(
        e instanceof ApiError && e.status === 401 ? t('auth.badCredentials') : errorMessage(e),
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
        <h1 className={styles.title}>{t('auth.title')}</h1>
        {location.state?.notice ? (
          <p className={styles.notice} role="status" data-tone={location.state.noticeTone}>
            <Icon name={location.state.noticeTone === 'warning' ? 'alert' : 'check-c'} />
            <span>{location.state.notice}</span>
          </p>
        ) : null}
        <TextField
          label={t('auth.email')}
          name="email"
          type="email"
          autoComplete="username"
          autoFocus
        />
        <TextField
          label={t('auth.password')}
          name="password"
          type="password"
          autoComplete="current-password"
        />
        {error ? (
          <div className={styles.error} role="alert">
            <Icon name="alert" />
            <span>{error}</span>
          </div>
        ) : null}
        <Button variant="primary" type="submit" isDisabled={pending}>
          {t('auth.submit')}
        </Button>
        {authConfig && authConfig.registration !== 'closed' ? (
          <p className={styles.switch}>
            {t('auth.noAccount')} <Link to="/registrace">{t('auth.toRegister')}</Link>
          </p>
        ) : null}
        <div className={styles.language}>
          <LanguageSwitcher />
        </div>
      </form>
    </main>
  );
}
