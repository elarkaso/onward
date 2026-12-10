/* eslint-disable jsx-a11y/no-autofocus -- potvrzení nevratné akce začíná na „Zrušit“ (vize, D2) */
import { TRASH_RETENTION_DAYS, localDateString } from '@onward/domain';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { LoadingMessage } from '../../app/LoadingMessage.jsx';
import { PageHeader } from '../../app/PageHeader.jsx';
import { api } from '../../api/client.js';
import { invalidateDerived, keys } from '../../api/keys.js';
import { useTrash } from '../../api/queries.js';
import { useToday } from '../../api/today.js';
import { errorMessage } from '../../errors.js';
import { count, describeDeletion } from '../../format.js';
import { formatDate, formatTime } from '../../i18n/dates.js';
import { getLocale, t as translate, useLocale, useT } from '../../i18n/index.js';
import { AppDialog, Button, DialogButtons } from '../../ui/Dialog.jsx';
import { EmptyState } from '../../ui/EmptyState.jsx';
import { Icon } from '../../ui/Icon.jsx';
import { showToast, useUndoStore } from '../undo/store.js';
import styles from './TrashPage.module.css';

const KIND_ICON = { task: 'check-c', tasks: 'check-c', section: 'list', project: 'folder' };

/** Název položky; F4 hromadné smazání: „Mléko a 2 další úkoly“. */
export function itemTitle(item, t = translate) {
  return item.kind === 'tasks'
    ? t('trash.manyTitle', { title: item.title, count: item.counts.tasks - 1 })
    : item.title;
}

/** „dnes 10:14“, „včera 18:02“, jinak „2. 12. 2026“ (v jazyce uživatele). */
export function deletedWhen(iso, now = new Date(), locale = getLocale()) {
  const day = localDateString(new Date(iso));
  if (day === localDateString(now)) {
    return translate('trash.deletedToday', { time: formatTime(iso, locale) });
  }
  if (day === localDateString(new Date(now.getTime() - 86_400_000))) {
    return translate('trash.deletedYesterday', { time: formatTime(iso, locale) });
  }
  return formatDate(iso, locale);
}

/** „trvale se smaže za 27 dní“ / „trvale se smaže do zítřka“ (v jazyce uživatele). */
export function expiresIn(iso, now = new Date()) {
  const days = Math.max(0, Math.ceil((Date.parse(iso) - now.getTime()) / 86_400_000));
  if (days <= 1) return translate('trash.expiresSoon');
  return translate('trash.expiresIn', { count: days });
}

/** Popis položky: „Úkol · Byt › Backlog · 2 pod-úkoly“. */
function describeItem(item, t) {
  const parts = [t(`trash.kind.${item.kind}`)];
  if (item.kind !== 'project') {
    parts.push(
      item.projectName
        ? [item.projectName, item.sectionName].filter(Boolean).join(' › ')
        : t('trash.projectDeleted'),
    );
  }
  if (item.kind === 'task' && item.counts.subtasks)
    parts.push(count('subtasks', item.counts.subtasks));
  if (item.kind !== 'task') parts.push(describeDeletion(item.counts, item.kind));
  return parts.join(' · ');
}

/**
 * N6 · Koš: smazané úkoly, oddíly a projekty posledních 30 dní.
 * Obnovení je běžná operace (jde vrátit „Zpět“), trvalé smazání se potvrzuje.
 */
export function TrashPage() {
  const t = useT();
  const locale = useLocale();
  const queryClient = useQueryClient();
  const query = useTrash();
  useToday(); // „dnes“ / „včera“ v popisech se po půlnoci přepočítají (TS53)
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
      showToast({
        message: t('trash.toast.restored', { title: itemTitle(item, t) }),
        opId: result.opId,
      });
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
      showToast({ message: t(target === 'all' ? 'trash.toast.emptied' : 'trash.toast.purged') });
    } catch (error) {
      showToast({ message: errorMessage(error), tone: 'error' });
    }
    queryClient.invalidateQueries({ queryKey: keys.trash });
  }

  return (
    <>
      <PageHeader
        title={t('trash.title')}
        subtitle={
          data
            ? t('trash.subtitle', {
                items: count('items', items.length),
                days: TRASH_RETENTION_DAYS,
              })
            : undefined
        }
        actions={
          items.length ? (
            <Button variant="danger" icon="trash" onPress={() => setConfirm('all')}>
              {t('trash.emptyAll')}
            </Button>
          ) : null
        }
      />
      <main className={styles.body}>
        {isPending ? (
          <LoadingMessage query={query} label={t('trash.loading')} className={styles.state} />
        ) : isError ? (
          <div className={styles.state} role="alert">
            <p>{t('trash.loadFailed')}</p>
            <Button onPress={() => refetch()}>{t('trash.retry')}</Button>
          </div>
        ) : items.length === 0 ? (
          <EmptyState icon="trash" title={t('trash.emptyTitle')}>
            {t('trash.emptyText', { days: TRASH_RETENTION_DAYS })}
          </EmptyState>
        ) : (
          <ul className={styles.list}>
            {items.map((item) => (
              <li key={item.opId} className={styles.row}>
                <span className={styles.icon} aria-hidden="true">
                  <Icon name={KIND_ICON[item.kind]} />
                </span>
                <div className={styles.info}>
                  <b className={styles.name}>{itemTitle(item, t)}</b>
                  <small>{describeItem(item, t)}</small>
                  <small className={styles.when}>
                    {t('trash.when', {
                      when: deletedWhen(item.deletedAt, new Date(), locale),
                      expires: expiresIn(item.expiresAt),
                    })}
                  </small>
                </div>
                <div className={styles.actions}>
                  <Button
                    icon="restore"
                    aria-label={t('trash.restoreLabel', { title: itemTitle(item, t) })}
                    isDisabled={busy === item.opId}
                    onPress={() => restore(item)}
                  >
                    {t('trash.restore')}
                  </Button>
                  <Button
                    variant="danger"
                    icon="trash"
                    aria-label={t('trash.purgeLabel', { title: itemTitle(item, t) })}
                    onPress={() => setConfirm(item)}
                  >
                    {t('trash.purge')}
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
        title={
          confirm === 'all'
            ? t('trash.confirm.titleAll')
            : t('trash.confirm.titleOne', { title: confirm ? itemTitle(confirm, t) : '' })
        }
        icon="alert"
        iconTone="danger"
        alert
      >
        <p>
          {confirm === 'all'
            ? t('trash.confirm.bodyAll', { count: items.length })
            : t('trash.confirm.bodyOne')}{' '}
          {t('trash.confirm.irreversible')}
        </p>
        <DialogButtons>
          <Button variant="secondary" onPress={() => setConfirm(null)} autoFocus>
            {t('trash.confirm.cancel')}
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
            {confirm === 'all' ? t('trash.emptyAll') : t('trash.purge')}
          </Button>
        </DialogButtons>
      </AppDialog>
    </>
  );
}
