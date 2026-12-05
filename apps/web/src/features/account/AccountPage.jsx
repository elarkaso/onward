/* eslint-disable jsx-a11y/no-autofocus -- v potvrzovacím dialogu jde fokus rovnou do pole s heslem */
import { useQueryClient } from '@tanstack/react-query';
import { PASSWORD_MIN_LENGTH, changePasswordSchema } from '@onward/domain';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { request } from '../../api/client.js';
import { useAuthConfig, useMe } from '../../api/queries.js';
import { PageHeader } from '../../app/PageHeader.jsx';
import { useUiStore } from '../../app/uiStore.js';
import { errorMessage } from '../../errors.js';
import { useT } from '../../i18n/index.js';
import { Button } from '../../ui/Button.jsx';
import { Alert, AppDialog, DialogButtons } from '../../ui/Dialog.jsx';
import { TextField } from '../../ui/TextField.jsx';
import { showToast } from '../undo/store.js';
import { finishSignOut } from '../auth/session.js';
import styles from './AccountPage.module.css';

/** N11: účet. Změna hesla a smazání účtu i se všemi daty. */
export function AccountPage() {
  const t = useT();
  const { data: user } = useMe();
  const [deleting, setDeleting] = useState(false);

  async function revokeOtherSessions() {
    try {
      await request('POST', '/api/auth/sessions/revoke');
      showToast({ message: t('account.sessions.done') });
    } catch (e) {
      showToast({ message: errorMessage(e), tone: 'error' });
    }
  }

  return (
    <>
      <PageHeader
        title={t('account.title')}
        subtitle={user ? t('account.signedInAs', { email: user.email }) : undefined}
      />
      <main className={styles.body}>
        <ChangePassword />
        <section className={styles.card} aria-labelledby="account-sessions">
          <h2 id="account-sessions" className={styles.heading}>
            {t('account.sessions.title')}
          </h2>
          <p className={styles.text}>{t('account.sessions.text')}</p>
          <div className={styles.actions}>
            <Button icon="logout" onPress={revokeOtherSessions}>
              {t('account.sessions.button')}
            </Button>
          </div>
        </section>
        <section className={styles.card} aria-labelledby="account-delete">
          <h2 id="account-delete" className={styles.heading}>
            {t('account.delete.title')}
          </h2>
          <p className={styles.text}>{t('account.delete.text')}</p>
          <div className={styles.actions}>
            <Button icon="download" onPress={() => useUiStore.getState().openTransfer()}>
              {t('account.delete.backup')}
            </Button>
            <Button variant="danger" icon="trash" onPress={() => setDeleting(true)}>
              {t('account.delete.button')}
            </Button>
          </div>
        </section>
      </main>
      {user ? (
        <DeleteAccountDialog
          email={user.email}
          open={deleting}
          onClose={() => setDeleting(false)}
        />
      ) : null}
    </>
  );
}

function ChangePassword() {
  const t = useT();
  const [errors, setErrors] = useState({});
  const [pending, setPending] = useState(false);

  async function submit(event) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const parsed = changePasswordSchema.safeParse({
      currentPassword: form.get('currentPassword'),
      newPassword: form.get('newPassword'),
    });
    if (!parsed.success) {
      const fields = new Set(parsed.error.issues.map((issue) => issue.path[0]));
      setErrors({
        currentPassword: fields.has('currentPassword') ? t('validation.passwordRequired') : null,
        newPassword: fields.has('newPassword')
          ? t('auth.register.shortPassword', { min: PASSWORD_MIN_LENGTH })
          : null,
      });
      return;
    }
    setPending(true);
    setErrors({});
    try {
      await request('POST', '/api/auth/password', { body: parsed.data });
      formElement.reset();
      showToast({ message: t('account.password.done') });
    } catch (e) {
      setErrors(
        e?.code === 'WRONG_PASSWORD'
          ? { currentPassword: errorMessage(e) }
          : e?.code === 'WEAK_PASSWORD'
            ? { newPassword: errorMessage(e) }
            : { form: errorMessage(e) },
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <section className={styles.card} aria-labelledby="account-password">
      <h2 id="account-password" className={styles.heading}>
        {t('account.password.title')}
      </h2>
      <form className={styles.form} onSubmit={submit} noValidate>
        {/* Správce hesel pozná, ke kterému účtu heslo patří. */}
        <input type="hidden" name="username" autoComplete="username" />
        <TextField
          label={t('account.password.current')}
          name="currentPassword"
          type="password"
          autoComplete="current-password"
          error={errors.currentPassword}
        />
        <TextField
          label={t('account.password.new')}
          name="newPassword"
          type="password"
          autoComplete="new-password"
          description={t('account.password.hint', { min: PASSWORD_MIN_LENGTH })}
          error={errors.newPassword}
        />
        {errors.form ? <Alert>{errors.form}</Alert> : null}
        <div className={styles.actions}>
          <Button variant="primary" type="submit" isDisabled={pending}>
            {t('account.password.submit')}
          </Button>
        </div>
      </form>
    </section>
  );
}

/** Potvrzení heslem: smazání je nevratné a týká se všech zařízení. */
function DeleteAccountDialog({ email, open, onClose }) {
  const t = useT();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [error, setError] = useState(null);
  const [pending, setPending] = useState(false);
  // TS5: data smazaného účtu zůstanou ještě v zálohách serveru (lhůtu zná API z BACKUP_KEEP_DAYS).
  const retentionDays = useAuthConfig().data?.backupRetentionDays;

  async function submit(event) {
    event.preventDefault();
    const password = String(new FormData(event.currentTarget).get('password') ?? '');
    if (!password) {
      setError(t('validation.passwordRequired'));
      return;
    }
    setPending(true);
    setError(null);
    try {
      await request('DELETE', '/api/auth/account', { body: { password } });
      await finishSignOut(queryClient, { forget: true });
      // Přihlášení nemá toasty (ty patří aplikaci); zpráva jde jako stav navigace.
      navigate('/login', { replace: true, state: { notice: t('account.delete.done') } });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setPending(false);
    }
  }

  return (
    <AppDialog
      isOpen={open}
      onOpenChange={(next) => {
        if (!next) {
          setError(null);
          onClose();
        }
      }}
      title={t('account.delete.dialogTitle', { email })}
      icon="alert"
      iconTone="danger"
      alert
    >
      {({ close }) => (
        <form onSubmit={submit} noValidate className={styles.form}>
          <p className={styles.text}>
            {t('account.delete.dialogText')}
            {retentionDays ? ` ${t('account.delete.retention', { count: retentionDays })}` : null}
          </p>
          <TextField
            label={t('account.delete.password')}
            name="password"
            type="password"
            autoComplete="current-password"
            autoFocus
            error={error}
          />
          <DialogButtons>
            <Button onPress={close}>{t('account.cancel')}</Button>
            <Button variant="dangerSolid" type="submit" isDisabled={pending}>
              {t('account.delete.confirm')}
            </Button>
          </DialogButtons>
        </form>
      )}
    </AppDialog>
  );
}
