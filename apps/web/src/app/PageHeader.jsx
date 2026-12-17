import { Link } from 'react-router';
import { useT } from '../i18n/index.js';
import { Icon } from '../ui/Icon.jsx';
import styles from './PageHeader.module.css';
import { SidebarToggle } from './SidebarToggle.jsx';

/** Drobeček „Projekty ›“; na mobilu se z něj stane tlačítko zpět „‹ Projekty“. */
export function ProjectsCrumb() {
  const t = useT();
  return (
    <nav aria-label={t('app.breadcrumb')} className={styles.crumb}>
      <Link to="/" className={styles.crumbLink}>
        <Icon name="chev-l" size="lg" className={styles.onlyMobile} />
        {t('app.projects')}
        <Icon name="chev-r" size="xs" className={styles.onlyDesktop} />
      </Link>
    </nav>
  );
}

/** F3: drobeček „Štítky ›“ nad pohledem jednoho štítku (na mobilu tlačítko zpět). */
export function LabelsCrumb() {
  const t = useT();
  return (
    <nav aria-label={t('app.breadcrumb')} className={styles.crumb}>
      <Link to="/stitky" className={styles.crumbLink}>
        <Icon name="chev-l" size="lg" className={styles.onlyMobile} />
        {t('labels.page.title')}
        <Icon name="chev-r" size="xs" className={styles.onlyDesktop} />
      </Link>
    </nav>
  );
}

/**
 * Hlavička obrazovky: hamburger (tablet a mobil), drobeček, nadpis, podnadpis a akce.
 * @param {{ title: React.ReactNode, subtitle?: React.ReactNode, crumb?: React.ReactNode,
 *   actions?: React.ReactNode, titleExtra?: React.ReactNode }} props
 */
export function PageHeader({ title, subtitle, crumb, actions, titleExtra }) {
  return (
    <header className={styles.header}>
      <div className={styles.titleBlock}>
        <div className={styles.topline}>
          <SidebarToggle />
          {crumb}
        </div>
        <div className={styles.titleRow}>
          <h1 className={styles.title}>{title}</h1>
          {titleExtra}
        </div>
        {subtitle ? <div className={styles.sub}>{subtitle}</div> : null}
      </div>
      <div className={styles.actions}>{actions}</div>
    </header>
  );
}
