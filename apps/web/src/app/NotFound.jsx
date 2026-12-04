import { Link } from 'react-router';
import { useT } from '../i18n/index.js';
import { EmptyState } from '../ui/EmptyState.jsx';

export function NotFound() {
  const t = useT();
  return (
    <main style={{ padding: 'var(--space-8)' }}>
      <EmptyState icon="folder" title={t('app.notFound.title')}>
        {t('app.notFound.text')}{' '}
        <Link to="/" style={{ color: 'var(--color-text-accent)', textDecoration: 'underline' }}>
          {t('app.notFound.back')}
        </Link>
      </EmptyState>
    </main>
  );
}
