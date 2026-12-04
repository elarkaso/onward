/* eslint-disable jsx-a11y/no-autofocus -- potvrzení nevratné akce začíná na „Zrušit“ (vize, D2) */
import { TRASH_RETENTION_DAYS, localDateString } from '@onward/domain';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { LoadingMessage } from '../../app/LoadingMessage.jsx';
import { PageHeader } from '../../app/PageHeader.jsx';
import { api } from '../../api/client.js';
import { invalidateDerived, keys } from '../../api/keys.js';
import { useTrash } from '../../api/queries.js';
import { errorMessage } from '../../errors.js';
import { describeDeletion, plural, podukolu } from '../../format.js';
import { AppDialog, Button, DialogButtons } from '../../ui/Dialog.jsx';
import { EmptyState } from '../../ui/EmptyState.jsx';
import { Icon } from '../../ui/Icon.jsx';
import { showToast, useUndoStore } from '../undo/store.js';
import styles from './TrashPage.module.css';

const KIND_LABEL = { task: 'Úkol', section: 'Oddíl', project: 'Projekt' };
const KIND_ICON = { task: 'check-c', section: 'list', project: 'folder' };

/** „dnes 10:14“, „včera 18:02“, jinak „2. 12. 2026“. */
export function deletedWhen(iso, now = new Date()) {
  const date = new Date(iso);
  const day = localDateString(date);
  const time = `${date.getHours()}:${String(date.getMinutes()).padStart(2, '0')}`;
  if (day === localDateString(now)) return `dnes ${time}`;
  if (day === localDateString(new Date(now.getTime() - 86_400_000))) return `včera ${time}`;
  return `${date.getDate()}. ${date.getMonth() + 1}. ${date.getFullYear()}`;
}

/** „smaže se za 27 dní“ / „smaže se zítra“. */
export function expiresIn(iso, now = new Date()) {
  const days = Math.max(0, Math.ceil((Date.parse(iso) - now.getTime()) / 86_400_000));
  if (days <= 1) return 'trvale se smaže do zítřka';
  return `trvale se smaže za ${days} ${plural(days, 'den', 'dny', 'dní')}`;
}

/** Popis položky: „Úkol · Byt › Backlog · 2 pod-úkoly“. */
function describeItem(item) {
  const parts = [KIND_LABEL[item.kind]];
  if (item.kind !== 'project') {
    parts.push(
      item.projectName
        ? [item.projectName, item.sectionName].filter(Boolean).join(' › ')
        : 'projekt je smazaný',
    );
  }
  if (item.kind === 'task' && item.counts.subtasks) parts.push(podukolu(item.counts.subtasks));
  if (item.kind !== 'task') parts.push(describeDeletion(item.counts, item.kind));
  return parts.join(' · ');
}

/**
 * N6 · Koš: smazané úkoly, oddíly a projekty posledních 30 dní.
 * Obnovení je běžná operace (jde vrátit „Zpět“), trvalé smazání se potvrzuje.
 */
export function TrashPage() {
  const queryClient = useQueryClient();
  const query = useTrash();
  const { data, isPending, isError, refetch } = query;
  const [busy, setBusy] = useState(null);
  const [confirm, setConfirm] = useState(null); // položka, nebo 'all'
  const items = data?.items ?? [];

  async function restore(item) {
    setBusy(item.opId);
    try {
      const result = await api.post(`/api/trash/${item.opId}/restore`);
      for (const projectId of result.projectIds) {
        queryClient.invalidateQueries({ queryKey: keys.project(projectId) });
      }
      invalidateDerived(queryClient);
      useUndoStore.getState().setLastOpId(result.opId);
      showToast({ message: `Obnoveno: ${item.title}`, opId: result.opId });
    } catch (error) {
      showToast({ message: errorMessage(error), tone: 'error' });
      refetch();
    } finally {
      setBusy(null);
    }
  }

  async function purge(target) {
    try {
      if (target === 'all') await api.delete('/api/trash');
      else await api.delete(`/api/trash/${target.opId}`);
      showToast({ message: target === 'all' ? 'Koš je prázdný' : 'Trvale smazáno' });
    } catch (error) {
      showToast({ message: errorMessage(error), tone: 'error' });
    }
    queryClient.invalidateQueries({ queryKey: keys.trash });
  }

  return (
    <>
      <PageHeader
        title="Koš"
        subtitle={
          data
            ? `${items.length} ${plural(items.length, 'položka', 'položky', 'položek')} · smazané zůstávají ${TRASH_RETENTION_DAYS} dní`
            : undefined
        }
        actions={
          items.length ? (
            <Button variant="danger" icon="trash" onPress={() => setConfirm('all')}>
              Vysypat koš
            </Button>
          ) : null
        }
      />
      <main className={styles.body}>
        {isPending ? (
          <LoadingMessage query={query} label="Načítání koše…" className={styles.state} />
        ) : isError ? (
          <div className={styles.state} role="alert">
            <p>Koš se nepodařilo načíst. Zkontrolujte připojení a zkuste to znovu.</p>
            <Button onPress={() => refetch()}>Zkusit znovu</Button>
          </div>
        ) : items.length === 0 ? (
          <EmptyState icon="trash" title="Koš je prázdný">
            Smazané úkoly, oddíly a projekty tu zůstanou {TRASH_RETENTION_DAYS} dní a půjde je
            obnovit.
          </EmptyState>
        ) : (
          <ul className={styles.list}>
            {items.map((item) => (
              <li key={item.opId} className={styles.row}>
                <span className={styles.icon} aria-hidden="true">
                  <Icon name={KIND_ICON[item.kind]} />
                </span>
                <div className={styles.info}>
                  <b className={styles.name}>{item.title}</b>
                  <small>{describeItem(item)}</small>
                  <small className={styles.when}>
                    Smazáno {deletedWhen(item.deletedAt)} · {expiresIn(item.expiresAt)}
                  </small>
                </div>
                <div className={styles.actions}>
                  <Button
                    icon="restore"
                    aria-label={`Obnovit: ${item.title}`}
                    isDisabled={busy === item.opId}
                    onPress={() => restore(item)}
                  >
                    Obnovit
                  </Button>
                  <Button
                    variant="danger"
                    icon="trash"
                    aria-label={`Smazat trvale: ${item.title}`}
                    onPress={() => setConfirm(item)}
                  >
                    Smazat trvale
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </main>

      <AppDialog
        isOpen={confirm !== null}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={confirm === 'all' ? 'Vysypat koš?' : `Smazat trvale „${confirm?.title ?? ''}“?`}
        icon="alert"
        iconTone="danger"
        alert
      >
        <p>
          {confirm === 'all'
            ? `Trvale se smaže ${items.length} ${plural(items.length, 'položka', 'položky', 'položek')}.`
            : 'Položka se trvale smaže.'}{' '}
          Tuto akci už nejde vrátit.
        </p>
        <DialogButtons>
          <Button variant="secondary" onPress={() => setConfirm(null)} autoFocus>
            Zrušit
          </Button>
          <Button
            variant="dangerSolid"
            icon="trash"
            onPress={() => {
              const target = confirm;
              setConfirm(null);
              purge(target);
            }}
          >
            {confirm === 'all' ? 'Vysypat koš' : 'Smazat trvale'}
          </Button>
        </DialogButtons>
      </AppDialog>
    </>
  );
}
