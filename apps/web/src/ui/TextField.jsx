import { useId } from 'react';
import { Alert } from './Dialog.jsx';
import styles from './TextField.module.css';
import { cx } from './cx.js';

/**
 * Textové pole s popiskem, volitelnou nápovědou (např. požadavky na heslo) a ⚠ chybou
 * (ikona + věta s řešením).
 * `describedBy` = id dalších popisů mimo pole (např. nápověda rychlého zadání).
 * @param {{ label: string, error?: string, description?: string, describedBy?: string,
 *   hideLabel?: boolean, inputRef?: any } & Record<string, any>} props
 */
export function TextField({
  label,
  error,
  description,
  describedBy: extraDescribedBy,
  hideLabel = false,
  inputRef,
  className,
  ...props
}) {
  const id = useId();
  const errorId = `${id}-error`;
  const descriptionId = `${id}-description`;
  const describedBy = [description && descriptionId, extraDescribedBy, error && errorId]
    .filter(Boolean)
    .join(' ');
  return (
    <div className={styles.field}>
      <label htmlFor={id} className={cx(styles.label, hideLabel && 'sr-only')}>
        {label}
      </label>
      <input
        {...props}
        id={id}
        ref={inputRef}
        className={cx(styles.input, error && styles.invalid, className)}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy || undefined}
      />
      {description ? (
        <p id={descriptionId} className={styles.description}>
          {description}
        </p>
      ) : null}
      {error ? <Alert id={errorId}>{error}</Alert> : null}
    </div>
  );
}
