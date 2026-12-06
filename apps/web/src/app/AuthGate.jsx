import { useIsRestoring, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router';
import { useMe } from '../api/queries.js';
import { subscribeLiveChanges } from '../api/liveSync.js';
import { useT } from '../i18n/index.js';
import { LoadingMessage } from './LoadingMessage.jsx';
import { useUiStore } from './uiStore.js';

/** Pustí dál jen přihlášeného uživatele. */
export function AuthGate() {
  const t = useT();
  const query = useMe();
  const { data: user, isPending, isError, refetch } = query;
  const location = useLocation();
  const revoked = useUiStore((s) => s.sessionRevoked);
  const queryClient = useQueryClient();
  const restoring = useIsRestoring();
  const userId = user?.id;
  useEffect(() => {
    if (userId && !restoring) return subscribeLiveChanges(queryClient);
  }, [queryClient, restoring, userId]);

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
  if (!user) {
    // TS3: odvolané přihlášení vysvětlí přihlašovací obrazovka (data v zařízení jsou smazaná).
    const notice = revoked ? { notice: t('auth.revoked'), noticeTone: 'warning' } : {};
    return <Navigate to="/login" replace state={{ from: location.pathname, ...notice }} />;
  }
  return <Outlet />;
}
