/* eslint-disable jsx-a11y/no-autofocus -- fokus v dialogu a v přihlášení se řídí záměrně (D2: začíná na „Zrušit“) */
import { useState } from 'react';
import { nameError } from '../errors.js';
import { useT } from '../i18n/index.js';
import { Button } from './Button.jsx';
import { AppDialog, DialogButtons } from './Dialog.jsx';
import { TextField } from './TextField.jsx';

/**
 * @param {{ label: string, initial: string, submitLabel: string, submitDisabled: boolean,
 *   submitDescribedBy?: string, onSubmit: (name: string) => unknown, onClose: () => void,
 *   children?: React.ReactNode }} props
 */
function NameForm({
  label,
  initial,
  submitLabel,
  submitDisabled,
  submitDescribedBy,
  onSubmit,
  onClose,
  children,
}) {
  const t = useT();
  const [value, setValue] = useState(initial);
  const [error, setError] = useState(/** @type {string | null} */ (null));

  /** @param {React.FormEvent} event */
  function submit(event) {
    event.preventDefault();
    // Enter v poli názvu nesmí obejít zakázané tlačítko.
    if (submitDisabled) return;
    const problem = nameError(value);
    if (problem) {
      setError(problem);
      return;
    }
    onSubmit(value.trim());
    onClose();
  }

  return (
    <form onSubmit={submit} noValidate style={{ display: 'grid', gap: 'var(--space-4)' }}>
      <TextField
        label={label}
        value={value}
        autoFocus
        error={error}
        maxLength={200}
        onChange={(event) => {
          setValue(event.target.value);
          setError(null);
        }}
        onFocus={(event) => event.target.select()}
      />
      {children}
      <DialogButtons>
        <Button variant="secondary" onPress={onClose}>
          {t('ui.cancel')}
        </Button>
        <Button
          variant="primary"
          type="submit"
          isDisabled={submitDisabled}
          aria-describedby={submitDescribedBy}
        >
          {submitLabel}
        </Button>
      </DialogButtons>
    </form>
  );
}

/**
 * Dialog s jedním polem názvu (D1 nový projekt, přejmenování projektu a oddílu).
 * Enter potvrdí. Na mobilu je to spodní panel. `children` = další volby pod polem
 * (D1: šablona oddílů, N15). `submitDisabled` zakáže potvrzení (Enter také); důvod patří
 * do `children` a odkáže na něj `submitDescribedBy` (N22).
 * @param {{ isOpen: boolean, onClose: () => void, title: string, label: string, initial?: string,
 *   submitLabel: string, submitDisabled?: boolean, submitDescribedBy?: string, icon?: string,
 *   onSubmit: (name: string) => unknown, children?: React.ReactNode }} props
 */
export function NameDialog({
  isOpen,
  onClose,
  title,
  label,
  initial = '',
  submitLabel,
  submitDisabled = false,
  submitDescribedBy,
  icon,
  onSubmit,
  children,
}) {
  return (
    <AppDialog
      isOpen={isOpen}
      onOpenChange={(next) => !next && onClose()}
      title={title}
      icon={icon}
      sheet
    >
      <NameForm
        label={label}
        initial={initial}
        submitLabel={submitLabel}
        submitDisabled={submitDisabled}
        submitDescribedBy={submitDescribedBy}
        onSubmit={onSubmit}
        onClose={onClose}
      >
        {children}
      </NameForm>
    </AppDialog>
  );
}
