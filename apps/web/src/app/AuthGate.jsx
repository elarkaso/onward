import { Navigate, Outlet, useLocation } from 'react-router';
import { useMe } from '../api/queries.js';

/** Pustí dál jen přihlášeného uživatele. */
export function AuthGate() {
  const { data: user, isPending, isError, refetch } = useMe();
  const location = useLocation();

  if (isPending) return <p style={{ padding: 'var(--space-8)' }}>Načítání…</p>;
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
