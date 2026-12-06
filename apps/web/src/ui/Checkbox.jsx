import { useT } from '../i18n/index.js';
import styles from './Checkbox.module.css';
import { cx } from './cx.js';

/**
 * Kruhový checkbox (`role=checkbox`). Fajfka je CSS maska v barvě `--color-text-on-primary`.
 * @param {{ checked: boolean, title: string, onChange: (next: boolean) => void, disabled?: boolean, tabIndex?: number, className?: string }} props
 */
export function Checkbox({ checked, title, onChange, disabled = false, tabIndex, className }) {
  const t = useT();
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={t(checked ? 'ui.checkbox.reopen' : 'ui.checkbox.complete', { title })}
      aria-disabled={disabled || undefined}
      disabled={disabled}
      tabIndex={tabIndex}
      className={cx(styles.cb, className)}
      onClick={(event) => {
        // Klik na kruh nesmí otevřít detail řádku.
        event.stopPropagation();
        onChange(!checked);
      }}
      onKeyDown={(event) => {
        if (event.key === ' ' || event.key === 'Enter') event.stopPropagation();
      }}
    />
  );
}
