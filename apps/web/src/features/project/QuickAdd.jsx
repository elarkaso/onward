/* eslint-disable jsx-a11y/no-autofocus -- fokus v dialogu a v přihlášení se řídí záměrně (D2: začíná na „Zrušit“) */
import { useState } from 'react';
import { useCommand } from '../../api/useCommand.js';
import { TITLE_REQUIRED, nameError } from '../../errors.js';
import { Button } from '../../ui/Button.jsx';
import { AppDialog, DialogButtons } from '../../ui/Dialog.jsx';
import { TextField } from '../../ui/TextField.jsx';
import styles from './QuickAdd.module.css';

function QuickAddForm({ sections, initialSectionId, onClose, onSection }) {
  const run = useCommand();
  const [title, setTitle] = useState('');
  const [error, setError] = useState(null);
  const [sectionId, setSectionId] = useState(initialSectionId);

  function submit(event) {
    event.preventDefault();
    const problem = nameError(title, { max: 500 });
    if (problem) {
      setError(title.trim() ? problem : TITLE_REQUIRED);
      return;
    }
    run('task.create', { id: crypto.randomUUID(), sectionId, parentId: null, title: title.trim() });
    onSection(sectionId);
    setTitle('');
    setError(null);
  }

  return (
    <form onSubmit={submit} noValidate className={styles.form}>
      <TextField
        label="Název úkolu"
        value={title}
        autoFocus
        error={error}
        maxLength={500}
        onChange={(event) => {
          setTitle(event.target.value);
          setError(null);
        }}
      />
      <label className={styles.select}>
        <span>Oddíl</span>
        <select value={sectionId} onChange={(event) => setSectionId(event.target.value)}>
          {sections.map((section) => (
            <option key={section._id} value={section._id}>
              {section.name}
            </option>
          ))}
        </select>
      </label>
      <DialogButtons>
        <Button onPress={onClose}>Hotovo</Button>
        <Button variant="primary" type="submit">
          Přidat úkol
        </Button>
      </DialogButtons>
    </form>
  );
}

/** Mobilní „Přidat úkol“ (FAB): sheet s názvem a volbou oddílu, Enter přidá a nechá sheet otevřený. */
export function QuickAdd({ open, onClose, sections, defaultSectionId, onSection }) {
  const fallback = sections.some((s) => s._id === defaultSectionId)
    ? defaultSectionId
    : sections[0]?._id;
  return (
    <AppDialog
      isOpen={open}
      onOpenChange={(next) => !next && onClose()}
      title="Přidat úkol"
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
