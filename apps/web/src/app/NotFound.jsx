import { Link } from 'react-router';
import { EmptyState } from '../ui/EmptyState.jsx';

export function NotFound() {
  return (
    <main style={{ padding: 'var(--space-8)' }}>
      <EmptyState icon="folder" title="Stránka neexistuje">
        Odkaz je neplatný nebo položka už byla smazána.{' '}
        <Link to="/" style={{ color: 'var(--color-text-accent)', textDecoration: 'underline' }}>
          Zpět na všechny projekty
        </Link>
      </EmptyState>
    </main>
  );
}
