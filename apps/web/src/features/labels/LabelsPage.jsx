/* eslint-disable jsx-a11y/no-autofocus -- fokus v dialogu: pole názvu, potvrzení nevratné akce začíná na „Zrušit“ (D2) */
import { LABEL_LIMITS, normalizeLabel } from '@onward/domain';
import { useState } from 'react';
import { Link } from 'react-router';
import { useLabels } from '../../api/queries.js';
import { useOnline } from '../../app/ConnectionStatus.jsx';
import { LoadingMessage } from '../../app/LoadingMessage.jsx';
import { PageHeader } from '../../app/PageHeader.jsx';
import { count } from '../../format.js';
import { useT } from '../../i18n/index.js';
import { Button } from '../../ui/Button.jsx';
import { AppDialog, DialogButtons } from '../../ui/Dialog.jsx';
import { EmptyState } from '../../ui/EmptyState.jsx';
import { Icon } from '../../ui/Icon.jsx';
import { TextField } from '../../ui/TextField.jsx';
import styles from './LabelsPage.module.css';
import { useLabelActions } from './useLabelActions.js';

/**
 * Obsah dialogu přejmenování: pole s kontrolou štítku (jedno slovo, `normalizeLabel`) a upozornění,
 * že přejmenování na existující štítek je sloučení (tlačítko se pak jmenuje „Sloučit“).
 * @param {{ label: { name: string }, known: Set<string>, onSubmit: (newName: string, merge: boolean) => void,
 *   onClose: () => void }} props
 */
function RenameForm({ label, known, onSubmit, onClose }) {
  const t = useT();
  const [value, setValue] = useState(label.name);
  const [error, setError] = useState(/** @type {string | null} */ (null));
  const next = normalizeLabel(value);
  const unchanged = next === label.name;
  const merge = next !== null && !unchanged && known.has(next);

  /** @param {React.FormEvent} event */
  function submit(event) {
    event.preventDefault();
    if (next === null) {
      setError(t('labels.error.invalid', { max: LABEL_LIMITS.length }));
      return;
    }
    if (unchanged) {
      onClose();
      return;
    }
    onSubmit(next, merge);
  }

  return (
    <form onSubmit={submit} noValidate className={styles.dialogForm}>
      <TextField
        label={t('labels.rename.field')}
        value={value}
        autoFocus
        error={error ?? undefined}
        maxLength={LABEL_LIMITS.length + 1}
        autoComplete="off"
        onChange={(event) => {
          setValue(event.target.value);
          setError(null);
        }}
        onFocus={(event) => event.target.select()}
      />
      {merge ? (
        <p className={styles.dialogText} role="status">
          {t('labels.rename.merge', { newName: next })}
        </p>
      ) : (
        <p className={styles.dialogText}>{t('labels.rename.hint')}</p>
      )}
      <DialogButtons>
        <Button variant="secondary" onPress={onClose}>
          {t('ui.cancel')}
        </Button>
        <Button variant="primary" type="submit" isDisabled={unchanged}>
          {t(merge ? 'labels.rename.mergeSubmit' : 'labels.rename.submit')}
        </Button>
      </DialogButtons>
    </form>
  );
}

/**
 * F3 · Štítky (`/stitky`): všechny štítky účtu s počtem otevřených úkolů, odkaz na pohled
 * štítku, přejmenování (na existující štítek = sloučení) a smazání. Obojí jde jen online.
 */
export function LabelsPage() {
  const t = useT();
  const online = useOnline();
  const query = useLabels();
  const actions = useLabelActions();
  const [renaming, setRenaming] = useState(/** @type {{ name: string } | null} */ (null));
  const [deleting, setDeleting] = useState(
    /** @type {{ name: string, total: number } | null} */ (null),
  );
  const [busy, setBusy] = useState(false);
  const labels = query.data ?? [];
  const known = new Set(labels.map((label) => label.name));

  /** @param {() => Promise<boolean>} run */
  async function perform(run) {
    setBusy(true);
    try {
      await run();
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader
        title={t('labels.page.title')}
        subtitle={
          query.data ? t('labels.page.subtitle', { labels: count('labels', labels.length) }) : null
        }
      />
      <main className={styles.body}>
        <div className={styles.narrow}>
          {!online ? (
            <p className={styles.note} role="status">
              {t('labels.offline')}
            </p>
          ) : null}
          {query.isPending ? (
            <LoadingMessage query={query} label={t('labels.loading')} className={styles.state} />
          ) : query.isError && query.data === undefined ? (
            <div className={styles.state} role="alert">
              <p>{t('labels.loadFailed')}</p>
              <Button onPress={() => query.refetch()}>{t('labels.retry')}</Button>
            </div>
          ) : labels.length === 0 ? (
            <EmptyState icon="tag" title={t('labels.emptyTitle')}>
              {t('labels.emptyText')}
            </EmptyState>
          ) : (
            <ul className={styles.list}>
              {labels.map((label) => (
                <li key={label.name} className={styles.row}>
                  <div className={styles.info}>
                    <Link to={`/stitky/${encodeURIComponent(label.name)}`} className={styles.name}>
                      <Icon name="tag" />
                      {label.name}
                    </Link>
                    <small>
                      {t('labels.counts', {
                        open: count('openTasks', label.open),
                        total: count('tasks', label.total),
                      })}
                    </small>
                  </div>
                  <div className={styles.actions}>
                    <Button
                      icon="edit"
                      aria-label={t('labels.renameLabel', { name: label.name })}
                      isDisabled={!online || busy}
                      onPress={() => setRenaming(label)}
                    >
                      {t('labels.rename')}
                    </Button>
                    <Button
                      variant="danger"
                      icon="trash"
                      aria-label={t('labels.deleteLabel', { name: label.name })}
                      isDisabled={!online || busy}
                      onPress={() => setDeleting(label)}
                    >
                      {t('labels.delete')}
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </main>

      <AppDialog
        isOpen={renaming !== null}
        onOpenChange={(open) => !open && setRenaming(null)}
        title={t('labels.rename.title', { name: renaming?.name ?? '' })}
        icon="edit"
        sheet
      >
        {renaming ? (
          <RenameForm
            label={renaming}
            known={known}
            onClose={() => setRenaming(null)}
            onSubmit={(newName, merge) => {
              const { name } = renaming;
              setRenaming(null);
              void perform(() => actions.rename(name, newName, merge));
            }}
          />
        ) : null}
      </AppDialog>

      <AppDialog
        isOpen={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={t('labels.delete.title', { name: deleting?.name ?? '' })}
        icon="alert"
        iconTone="danger"
        alert
      >
        <p>
          {t('labels.delete.body', { tasks: count('tasks', deleting?.total ?? 0) })}{' '}
          {t('labels.delete.undo')}
        </p>
        <DialogButtons>
          <Button variant="secondary" onPress={() => setDeleting(null)} autoFocus>
            {t('ui.cancel')}
          </Button>
          <Button
            variant="dangerSolid"
            icon="trash"
            onPress={() => {
              const name = deleting?.name;
              setDeleting(null);
              if (name) void perform(() => actions.remove(name));
            }}
          >
            {t('labels.delete')}
          </Button>
        </DialogButtons>
      </AppDialog>
    </>
  );
}
