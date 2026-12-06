import { BACKUP_MEDIA_TYPE, LIMITS } from '@onward/domain';
import { useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { useNavigate } from 'react-router';
import { useUiStore } from '../../app/uiStore.js';
import { api } from '../../api/client.js';
import { invalidateDerived } from '../../api/keys.js';
import { errorMessage, importWarningText, nameError } from '../../errors.js';
import { count } from '../../format.js';
import { t as translate, useLocale, useT } from '../../i18n/index.js';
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
  translate('transfer.counts', {
    projects: count('projects', projects),
    sections: count('sections', sections),
    tasks: count('tasks', tasks),
  });

/**
 * D5 Import a export (N2).
 * - Export: záloha všech dat (JSON). CSV jednoho projektu je v nabídce projektu.
 * - Import: JSON záloha z Onwardu, nebo CSV (Todoist a podobné) jako nový projekt.
 *   Import vždy zakládá NOVÉ projekty, nic nepřepíše a jde vrátit („Zpět“).
 */
export function TransferDialog() {
  const t = useT();
  const open = useUiStore((s) => s.transferOpen);
  const close = useUiStore((s) => s.closeTransfer);
  return (
    <AppDialog
      isOpen={open}
      onOpenChange={(next) => !next && close()}
      title={t('transfer.title')}
      icon="transfer"
      width={520}
    >
      {open ? <TransferContent onClose={close} /> : null}
    </AppDialog>
  );
}

function TransferContent({ onClose }) {
  const t = useT();
  const locale = useLocale();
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
      const result = await prepareImport(file, locale);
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
    try {
      const result =
        prepared.format === 'backup'
          ? await api.post('/api/import/backup', prepared.file, { contentType: BACKUP_MEDIA_TYPE })
          : await api.post(
              '/api/import',
              prepared.format === 'csv'
                ? { ...prepared.body, name: projectName.trim() }
                : prepared.body,
            );
      invalidateDerived(queryClient);
      useUndoStore.getState().setLastOpId(result.opId);
      showToast({
        message: t('transfer.import.done', {
          counts: describeCounts(result.counts ?? prepared.counts),
        }),
        opId: result.opId,
      });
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
          {t('transfer.export.heading')}
        </h3>
        <p className={styles.text}>{t('transfer.export.text')}</p>
        <div>
          <Button icon="download" onPress={() => downloadFile('/api/export?format=jsonl')}>
            {t('transfer.export.button')}
          </Button>
        </div>
      </section>

      <section className={styles.block} aria-labelledby={`${fileId}-import`}>
        <h3 id={`${fileId}-import`} className={styles.heading}>
          {t('transfer.import.heading')}
        </h3>
        <p className={styles.text}>{t('transfer.import.text')}</p>
        <label htmlFor={fileId} className={styles.fileLabel}>
          {t('transfer.import.file')}
        </label>
        <input
          id={fileId}
          type="file"
          accept=".jsonl,.json,.csv,.tsv,.txt,application/json,application/x-ndjson,text/csv"
          className={styles.file}
          onChange={onFile}
        />

        {prepared ? (
          <div className={styles.preview} role="status">
            {prepared.format === 'csv' ? (
              <TextField
                label={t('transfer.import.projectName')}
                value={projectName}
                maxLength={LIMITS.name + 20}
                onChange={(event) => setProjectName(event.target.value)}
                error={nameProblem ?? undefined}
              />
            ) : null}
            <p className={styles.summary}>
              {prepared.format === 'backup'
                ? t('transfer.import.backupReady')
                : t('transfer.import.summary', { counts: describeCounts(prepared.counts) })}
            </p>
            {prepared.warnings.length ? (
              <div className={styles.warnings}>
                <p className={styles.warningsTitle}>
                  <Icon name="alert" />
                  {t('transfer.import.warnings', { count: prepared.warnings.length })}
                </p>
                <ul>
                  {prepared.warnings.slice(0, MAX_WARNINGS).map((warning, index) => (
                    <li key={index}>{importWarningText(warning)}</li>
                  ))}
                  {hiddenWarnings > 0 ? (
                    <li>{t('transfer.import.moreWarnings', { count: hiddenWarnings })}</li>
                  ) : null}
                </ul>
              </div>
            ) : null}
          </div>
        ) : null}
        {error ? <Alert>{error}</Alert> : null}
      </section>

      <DialogButtons>
        <Button variant="secondary" onPress={onClose}>
          {t('transfer.close')}
        </Button>
        <Button
          variant="primary"
          isDisabled={!prepared || busy || Boolean(nameProblem)}
          onPress={onImport}
        >
          {busy ? t('transfer.importing') : t('transfer.importAction')}
        </Button>
      </DialogButtons>
    </>
  );
}
