import { Navigate, Outlet, useLocation } from 'react-router';
import { useMe } from '../api/queries.js';
import { useT } from '../i18n/index.js';
import { LoadingMessage } from './LoadingMessage.jsx';

/** Pustí dál jen přihlášeného uživatele. */
export function AuthGate() {
  const t = useT();
  const query = useMe();
  const { data: user, isPending, isError, refetch } = query;
  const location = useLocation();

  if (isPending) {
    return (
      <LoadingMessage
        query={query}
        label={t('app.loading')}
        style={{ padding: 'var(--space-8)' }}
      />
    );
  }
  if (isError) {
    return (
      <div
        style={{ padding: 'var(--space-8)', display: 'grid', gap: 'var(--space-3)' }}
        role="alert"
      >
        <p>{t('app.authError')}</p>
        <button type="button" onClick={() => refetch()}>
          {t('app.retry')}
        </button>
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  return <Outlet />;
}
