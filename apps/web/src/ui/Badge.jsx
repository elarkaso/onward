import styles from './Badge.module.css';
import { cx } from './cx.js';

/**
 * Štítek (meta). `tone`: muted (výchozí), high, medium, low, overdue, done, today.
 * @param {{ tone?: string, children: any, className?: string } & Record<string, any>} props
 */
export function Badge({ tone = 'muted', children, className, ...rest }) {
  return (
    <span className={cx(styles.badge, styles[tone], className)} {...rest}>
      {children}
    </span>
  );
}
