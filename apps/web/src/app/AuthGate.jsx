import { Navigate, Outlet, useLocation } from 'react-router';
import { useMe } from '../api/queries.js';
import { LoadingMessage } from './LoadingMessage.jsx';

/** Pustí dál jen přihlášeného uživatele. */
export function AuthGate() {
  const query = useMe();
  const { data: user, isPending, isError, refetch } = query;
  const location = useLocation();

  if (isPending) {
    return <LoadingMessage query={query} label="Načítání…" style={{ padding: 'var(--space-8)' }} />;
  }
  if (isError) {
    return (
      <div
        style={{ padding: 'var(--space-8)', display: 'grid', gap: 'var(--space-3)' }}
        role="alert"
      >
        <p>Nepodařilo se načíst přihlášení. Zkontrolujte připojení a zkuste to znovu.</p>
        <button type="button" onClick={() => refetch()}>
          Zkusit znovu
        </button>
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  return <Outlet />;
}
