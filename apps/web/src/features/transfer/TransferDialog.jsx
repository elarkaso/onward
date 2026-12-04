import { LIMITS } from '@onward/domain';
import { useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { useNavigate } from 'react-router';
import { useUiStore } from '../../app/uiStore.js';
import { api } from '../../api/client.js';
import { keys } from '../../api/keys.js';
import { errorMessage, importWarningText, nameError } from '../../errors.js';
import { oddilu, projektu, ukolu } from '../../format.js';
import { Button } from '../../ui/Button.jsx';
import { Alert, AppDialog, DialogButtons } from '../../ui/Dialog.jsx';
import { Icon } from '../../ui/Icon.jsx';
import { TextField } from '../../ui/TextField.jsx';
import { showToast, useUndoStore } from '../undo/store.js';
import { downloadFile, prepareImport } from './prepare.js';
import styles from './TransferDialog.module.css';

/** Kolik upozornění ukázat v náhledu, zbytek se sečte. */
const MAX_WARNINGS = 5;

export const describeCounts = ({ projects, sections, tasks }) =>
  `${projektu(projects)}, ${oddilu(sections)} a ${ukolu(tasks)}`;

/**
 * D5 Import a export (N2).
 * - Export: záloha všech dat (JSON). CSV jednoho projektu je v nabídce projektu.
 * - Import: JSON záloha z Onwardu, nebo CSV (Todoist a podobné) jako nový projekt.
 *   Import vždy zakládá NOVÉ projekty, nic nepřepíše a jde vrátit („Zpět“).
 */
export function TransferDialog() {
  const open = useUiStore((s) => s.transferOpen);
  const close = useUiStore((s) => s.closeTransfer);
  return (
    <AppDialog
      isOpen={open}
      onOpenChange={(next) => !next && close()}
      title="Import a export"
      icon="transfer"
      width={520}
    >
      {open ? <TransferContent onClose={close} /> : null}
    </AppDialog>
  );
}

function TransferContent({ onClose }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const fileId = useId();
  const [prepared, setPrepared] = useState(null);
  const [projectName, setProjectName] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  async function onFile(event) {
    const file = event.target.files?.[0];
    setPrepared(null);
    setError(null);
    if (!file) return;
    try {
      const result = await prepareImport(file);
      setPrepared(result);
      if (result.format === 'csv') setProjectName(result.body.name);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  const nameProblem =
    prepared?.format === 'csv' ? nameError(projectName, { max: LIMITS.name }) : null;

  async function onImport() {
    if (!prepared || nameProblem) return;
    setBusy(true);
    setError(null);
    const body =
      prepared.format === 'csv' ? { ...prepared.body, name: projectName.trim() } : prepared.body;
    try {
      const result = await api.post('/api/import', body);
      await queryClient.invalidateQueries({ queryKey: keys.allProjects });
      useUndoStore.getState().setLastOpId(result.opId);
      showToast({ message: `Importováno: ${describeCounts(prepared.counts)}`, opId: result.opId });
      onClose();
      if (result.projectIds.length === 1) navigate(`/p/${result.projectIds[0]}`);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const hiddenWarnings = (prepared?.warnings.length ?? 0) - MAX_WARNINGS;

  return (
    <>
      <section className={styles.block} aria-labelledby={`${fileId}-export`}>
        <h3 id={`${fileId}-export`} className={styles.heading}>
          Export
        </h3>
        <p className={styles.text}>
          Záloha všech projektů včetně archivu, oddílů a úkolů v souboru JSON. Jeden projekt do CSV
          (pro jiné aplikace) exportujete z nabídky projektu.
        </p>
        <div>
          <Button icon="download" onPress={() => downloadFile('/api/export')}>
            Stáhnout zálohu (JSON)
          </Button>
        </div>
      </section>

      <section className={styles.block} aria-labelledby={`${fileId}-import`}>
        <h3 id={`${fileId}-import`} className={styles.heading}>
          Import
        </h3>
        <p className={styles.text}>
          Záloha z Onwardu (.json) nebo projekt z jiné aplikace (.csv, např. export z Todoistu).
          Import vždy založí nové projekty, stávající data nezmění.
        </p>
        <label htmlFor={fileId} className={styles.fileLabel}>
          Soubor k importu
        </label>
        <input
          id={fileId}
          type="file"
          accept=".json,.csv,.tsv,.txt,application/json,text/csv"
          className={styles.file}
          onChange={onFile}
        />

        {prepared ? (
          <div className={styles.preview} role="status">
            {prepared.format === 'csv' ? (
              <TextField
                label="Název nového projektu"
                value={projectName}
                maxLength={LIMITS.name + 20}
                onChange={(event) => setProjectName(event.target.value)}
                error={nameProblem ?? undefined}
              />
            ) : null}
            <p className={styles.summary}>Naimportuje se {describeCounts(prepared.counts)}.</p>
            {prepared.warnings.length ? (
              <div className={styles.warnings}>
                <p className={styles.warningsTitle}>
                  <Icon name="alert" />
                  Upozornění ({prepared.warnings.length}):
                </p>
                <ul>
                  {prepared.warnings.slice(0, MAX_WARNINGS).map((warning, index) => (
                    <li key={index}>{importWarningText(warning)}</li>
                  ))}
                  {hiddenWarnings > 0 ? <li>… a {hiddenWarnings} dalších</li> : null}
                </ul>
              </div>
            ) : null}
          </div>
        ) : null}
        {error ? <Alert>{error}</Alert> : null}
      </section>

      <DialogButtons>
        <Button variant="secondary" onPress={onClose}>
          Zavřít
        </Button>
        <Button
          variant="primary"
          isDisabled={!prepared || busy || Boolean(nameProblem)}
          onPress={onImport}
        >
          {busy ? 'Importuji…' : 'Importovat'}
        </Button>
      </DialogButtons>
    </>
  );
}
