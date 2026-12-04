/* eslint-disable jsx-a11y/no-autofocus -- fokus v dialogu a v přihlášení se řídí záměrně (D2: začíná na „Zrušit“) */
import { useId, useRef, useState } from 'react';
import { useCommand } from '../../api/useCommand.js';
import { nameError } from '../../errors.js';
import { useT } from '../../i18n/index.js';
import { Button } from '../../ui/Button.jsx';
import { AppDialog, DialogButtons } from '../../ui/Dialog.jsx';
import { TextField } from '../../ui/TextField.jsx';
import styles from './QuickAdd.module.css';
import { QuickParseHint } from './QuickParseHint.jsx';
import { useQuickParse } from './useQuickParse.js';

function QuickAddForm({ sections, initialSectionId, onClose, onSection }) {
  const run = useCommand();
  const t = useT();
  const [title, setTitle] = useState('');
  const [error, setError] = useState(null);
  const [sectionId, setSectionId] = useState(initialSectionId);
  const quick = useQuickParse(title);
  const hintId = useId();
  const inputRef = useRef(null);

  function submit(event) {
    event.preventDefault();
    const fields = quick.resolve(title);
    const problem = nameError(fields.title, { max: 500, escHint: true });
    if (problem) {
      setError(problem);
      return;
    }
    run('task.create', { id: crypto.randomUUID(), sectionId, parentId: null, ...fields });
    onSection(sectionId);
    setTitle('');
    setError(null);
    quick.reset();
  }

  return (
    <form onSubmit={submit} noValidate className={styles.form}>
      <TextField
        label={t('project.taskTitle')}
        value={title}
        autoFocus
        error={error}
        maxLength={500}
        inputRef={inputRef}
        describedBy={hintId}
        onChange={(event) => {
          setTitle(event.target.value);
          setError(null);
          quick.track(event.target.value);
        }}
      />
      <QuickParseHint
        id={hintId}
        className={styles.hintSlot}
        result={quick.recognized}
        onKeep={() => {
          quick.keepInTitle();
          inputRef.current?.focus();
        }}
      />
      <label className={styles.select}>
        <span>{t('project.section')}</span>
        <select value={sectionId} onChange={(event) => setSectionId(event.target.value)}>
          {sections.map((section) => (
            <option key={section._id} value={section._id}>
              {section.name}
            </option>
          ))}
        </select>
      </label>
      <DialogButtons>
        <Button onPress={onClose}>{t('project.done')}</Button>
        <Button variant="primary" type="submit">
          {t('project.addTask')}
        </Button>
      </DialogButtons>
    </form>
  );
}

/** Mobilní „Přidat úkol“ (FAB): sheet s názvem a volbou oddílu, Enter přidá a nechá sheet otevřený. */
export function QuickAdd({ open, onClose, sections, defaultSectionId, onSection }) {
  const t = useT();
  const fallback = sections.some((s) => s._id === defaultSectionId)
    ? defaultSectionId
    : sections[0]?._id;
  return (
    <AppDialog
      isOpen={open}
      onOpenChange={(next) => !next && onClose()}
      title={t('project.addTask')}
      icon="plus"
      sheet
    >
      {fallback ? (
        <QuickAddForm
          sections={sections}
          initialSectionId={fallback}
          onClose={onClose}
          onSection={onSection}
        />
      ) : null}
    </AppDialog>
  );
}
