import { useEffect, useId, useRef, useState } from 'react';
import { nameError } from '../../errors.js';
import { useT } from '../../i18n/index.js';
import { Icon } from '../../ui/Icon.jsx';
import { cx } from '../../ui/cx.js';
import styles from './AddRow.module.css';
import { QuickParseHint } from './QuickParseHint.jsx';
import { useQuickParse } from './useQuickParse.js';

/** Pole pro název. Existuje jen dokud je řádek otevřený, takže se text i chyba po zavření samy zahodí. */
function AddField({
  ariaLabel,
  context,
  depth,
  className,
  quickParse,
  onClose,
  onSubmit,
  onIndent,
  onOutdent,
}) {
  const [value, setValue] = useState('');
  const [error, setError] = useState(null);
  const inputRef = useRef(null);
  const errorId = useId();
  const hintId = useId();
  const t = useT();
  const quick = useQuickParse(value, quickParse);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  function submit() {
    // Rozpoznaný termín a priorita se z názvu odřežou; kontrola platí pro výsledný název.
    const fields = quick.resolve(value);
    const problem = nameError(fields.title, { max: 500, escHint: true });
    if (problem) {
      setError(problem);
      return;
    }
    onSubmit(fields);
    setValue('');
    setError(null);
    quick.reset();
  }

  function onKeyDown(event) {
    if (event.key === 'Enter') {
      event.preventDefault();
      submit();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onClose();
    } else if (event.key === 'Tab' && (onIndent || onOutdent)) {
      const handler = event.shiftKey ? onOutdent : onIndent;
      // Tab / Shift+Tab zanořují jen tehdy, když je kam; jinak se fokus chová běžně.
      if (handler) {
        event.preventDefault();
        handler();
      }
    }
  }

  const describedBy = [error ? errorId : null, quickParse ? hintId : null]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      className={cx(styles.addRow, styles.adding, className)}
      style={/** @type {React.CSSProperties} */ ({ '--lvl': Math.min(depth, 3) })}
    >
      <Icon name="plus" />
      <div className={styles.fieldWrap}>
        <input
          ref={inputRef}
          className={cx(styles.field, error && styles.invalid)}
          aria-label={ariaLabel}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy || undefined}
          value={value}
          maxLength={500}
          placeholder={context}
          onChange={(event) => {
            setValue(event.target.value);
            setError(null);
            quick.track(event.target.value);
          }}
          onKeyDown={onKeyDown}
        />
        {error ? (
          <div className={styles.error} id={errorId} role="alert">
            <Icon name="alert" />
            {error}
          </div>
        ) : null}
        {quickParse ? (
          <QuickParseHint
            id={hintId}
            result={quick.recognized}
            onKeep={() => {
              quick.keepInTitle();
              inputRef.current?.focus();
            }}
          />
        ) : null}
      </div>
      <span className={styles.hint}>
        <kbd>Enter</kbd> {t('project.addRow.save')} · <kbd>Esc</kbd> {t('project.addRow.close')}
      </span>
    </div>
  );
}

/**
 * Řádek přidání: „+ Přidat úkol“ → inline pole. Enter uloží a pole zůstane otevřené, Esc ho zavře,
 * prázdný název ukáže ⚠ chybu. Je-li zadáno `onIndent` / `onOutdent`, zanořuje je Tab / Shift+Tab.
 * `onSubmit` dostane `{ title, due, priority, repeat, labels }`; s `quickParse` (N10) se termín, priorita, opakování
 * rozpoznají na konci názvu (podle nastavení), jinak je `due: null` a `priority: 'none'`.
 *
 * @param {{ label: string, ariaLabel: string, open: boolean, depth?: number,
 *   onOpen: () => void, onClose: () => void, onSubmit: (fields: { title: string, due: string | null, priority: string,
 *     repeat: import('@onward/domain').Task['repeat'], labels: string[] }) => void,
 *   onIndent?: () => void, onOutdent?: () => void, context?: string, className?: string,
 *   quickParse?: boolean }} props
 */
export function AddRow({
  label,
  ariaLabel,
  open,
  depth = 0,
  onOpen,
  onClose,
  onSubmit,
  onIndent,
  onOutdent,
  context,
  className,
  quickParse = false,
}) {
  const triggerRef = useRef(null);
  const wasOpen = useRef(false);

  // Po zavření (Esc) se fokus vrátí na „+ Přidat úkol“.
  useEffect(() => {
    if (!open && wasOpen.current) triggerRef.current?.focus();
    wasOpen.current = open;
  }, [open]);

  if (!open) {
    return (
      <button
        type="button"
        ref={triggerRef}
        className={cx(styles.addRow, className)}
        onClick={onOpen}
      >
        <Icon name="plus" />
        {label}
      </button>
    );
  }
  return (
    <AddField
      ariaLabel={ariaLabel}
      context={context}
      depth={depth}
      className={className}
      quickParse={quickParse}
      onClose={onClose}
      onSubmit={onSubmit}
      onIndent={onIndent}
      onOutdent={onOutdent}
    />
  );
}
