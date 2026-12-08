/* eslint-disable jsx-a11y/no-autofocus -- první pole formuláře na samostatné stránce (jako přihlášení) */
import { useQueryClient } from '@tanstack/react-query';
import { PASSWORD_MIN_LENGTH, registerSchema } from '@onward/domain';
import { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router';
import { api } from '../../api/client.js';
import { useAuthConfig, useMe } from '../../api/queries.js';
import { errorMessage } from '../../errors.js';
import { useT } from '../../i18n/index.js';
import { Button } from '../../ui/Button.jsx';
import { Icon } from '../../ui/Icon.jsx';
import { TextField } from '../../ui/TextField.jsx';
import { LanguageSwitcher } from '../language/LanguageSwitcher.jsx';
import styles from './Login.module.css';
import { finishSignIn } from './session.js';

/** N11: registrace. Po založení účtu je uživatel rovnou přihlášený a začíná s prázdným S1. */
export function Register() {
  const t = useT();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { data: user } = useMe();
  const { data: authConfig } = useAuthConfig();
  const [errors, setErrors] = useState(
    /** @type {{ email?: string | null, password?: string | null, form?: string }} */ ({}),
  );
  const [pending, setPending] = useState(false);

  if (user) return <Navigate to="/" replace />;
  const mode = authConfig?.registration;

  async function submit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const parsed = registerSchema.safeParse({
      email: form.get('email'),
      password: form.get('password'),
      code: mode === 'code' ? String(form.get('code') ?? '') : undefined,
    });
    if (!parsed.success) {
      const fields = new Set(parsed.error.issues.map((issue) => issue.path[0]));
      setErrors({
        email: fields.has('email') ? t('auth.register.invalidEmail') : null,
        password: fields.has('password')
          ? t('auth.register.shortPassword', { min: PASSWORD_MIN_LENGTH })
          : null,
      });
      return;
    }
    setPending(true);
    setErrors({});
    try {
      const data = await api.post('/api/auth/register', parsed.data);
      await finishSignIn(queryClient, data.user);
      navigate('/', { replace: true });
    } catch (e) {
      setErrors(
        e?.code === 'WEAK_PASSWORD' ? { password: errorMessage(e) } : { form: errorMessage(e) },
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
        <h1 className={styles.title}>{t('auth.register.title')}</h1>
        {mode === 'closed' ? (
          <p className={styles.hint}>{t('auth.register.closed')}</p>
        ) : (
          <>
            <TextField
              label={t('auth.email')}
              name="email"
              type="email"
              autoComplete="email"
              autoFocus
              error={errors.email}
            />
            <TextField
              label={t('auth.password')}
              name="password"
              type="password"
              autoComplete="new-password"
              description={t('auth.register.passwordHint', { min: PASSWORD_MIN_LENGTH })}
              error={errors.password}
            />
            {mode === 'code' ? (
              <TextField
                label={t('auth.register.code')}
                name="code"
                autoComplete="off"
                description={t('auth.register.codeHint')}
              />
            ) : null}
            {errors.form ? (
              <div className={styles.error} role="alert">
                <Icon name="alert" />
                <span>{errors.form}</span>
              </div>
            ) : null}
            <Button variant="primary" type="submit" isDisabled={pending || !mode}>
              {t('auth.register.submit')}
            </Button>
          </>
        )}
        <p className={styles.switch}>
          {t('auth.hasAccount')} <Link to="/login">{t('auth.toLogin')}</Link>
        </p>
        <div className={styles.language}>
          <LanguageSwitcher />
        </div>
      </form>
    </main>
  );
}
