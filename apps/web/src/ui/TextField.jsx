import { useId } from 'react';
import { Alert } from './Dialog.jsx';
import styles from './TextField.module.css';
import { cx } from './cx.js';

/**
 * Textové pole s popiskem a ⚠ chybou (ikona + věta s řešením).
 * @param {{ label: string, error?: string, hideLabel?: boolean, inputRef?: any } & Record<string, any>} props
 */
export function TextField({ label, error, hideLabel = false, inputRef, className, ...props }) {
  const id = useId();
  const errorId = `${id}-error`;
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
        aria-describedby={error ? errorId : undefined}
      />
      {error ? <Alert id={errorId}>{error}</Alert> : null}
    </div>
  );
}
