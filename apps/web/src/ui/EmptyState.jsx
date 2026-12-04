import styles from './EmptyState.module.css';
import { cx } from './cx.js';
import { Icon } from './Icon.jsx';

/** Prázdný stav: ikona v jemném akcentovém čtverci, nadpis, věta, jedna akce. */
export function EmptyState({
  icon,
  title,
  children,
  action,
  hint,
  compact = false,
  headingLevel = 2,
}) {
  const Heading = `h${headingLevel}`;
  return (
    <div className={cx(styles.empty, compact && styles.compact)}>
      {!compact && icon ? (
        <div className={styles.ill}>
          <Icon name={icon} />
        </div>
      ) : null}
      {compact ? (
        <p className={styles.compactTitle}>{title}</p>
      ) : (
        <Heading className={styles.title}>{title}</Heading>
      )}
      {children ? <p className={styles.text}>{children}</p> : null}
      {action}
      {hint ? <p className={cx(styles.text, styles.hint)}>{hint}</p> : null}
    </div>
  );
}
