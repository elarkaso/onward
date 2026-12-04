import { Button as RacButton } from 'react-aria-components';
import styles from './Button.module.css';
import { cx } from './cx.js';
import { Icon } from './Icon.jsx';

/**
 * @param {{ variant?: 'primary'|'secondary'|'ghost'|'danger'|'dangerSolid', icon?: string } & Record<string, any>} props
 */
export function Button({ variant = 'secondary', icon, children, className, ...props }) {
  return (
    <RacButton {...props} className={cx(styles.btn, styles[variant], className)}>
      {icon ? <Icon name={icon} /> : null}
      {children}
    </RacButton>
  );
}

/**
 * Ikonové tlačítko. `label` je povinné: je to `aria-label` i tooltip (se zkratkou).
 * @param {{ label: string, icon: string, shortcut?: string, size?: 'sm'|'md', tone?: 'danger' } & Record<string, any>} props
 */
export function IconButton({ label, icon, shortcut, size = 'md', tone, className, ...props }) {
  return (
    <RacButton
      {...props}
      aria-label={label}
      className={cx(
        styles.icon,
        size === 'sm' && styles.sm,
        tone === 'danger' && styles.toneDanger,
        className,
      )}
      // Nativní tooltip: levný i pro stovky řádků.
      // @ts-ignore title je platný atribut tlačítka
      title={shortcut ? `${label} (${shortcut})` : label}
    >
      <Icon name={icon} />
    </RacButton>
  );
}
