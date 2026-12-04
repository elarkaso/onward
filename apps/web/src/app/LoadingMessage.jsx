import { useT } from '../i18n/index.js';

/**
 * „Načítání…“, nebo (N7) vysvětlení, že bez sítě tato data v zařízení zatím nejsou.
 * Dotaz bez sítě TanStack Query pozastaví (`fetchStatus === 'paused'`) a dokončí po připojení.
 * @param {{ query: { fetchStatus: string }, label: string, className?: string, style?: any }} props
 */
export function LoadingMessage({ query, label, className, style }) {
  const t = useT();
  return (
    <p className={className} style={style} role="status">
      {query.fetchStatus === 'paused' ? t('offline.notCached') : label}
    </p>
  );
}
