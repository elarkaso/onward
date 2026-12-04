/* eslint-disable jsx-a11y/no-autofocus -- fokus v dialogu a v přihlášení se řídí záměrně (D2: začíná na „Zrušit“) */
import { TRASH_RETENTION_DAYS } from '@onward/domain';
import { count, describeDeletion } from '../format.js';
import { useT } from '../i18n/index.js';
import { Button } from './Button.jsx';
import { AppDialog, DialogButtons } from './Dialog.jsx';

/**
 * D2: potvrzení smazání oddílu nebo projektu. Ukáže počty a kam smazané položky jdou (koš),
 * u projektu nabídne bezpečnější „Archivovat“. Fokus začíná na „Zrušit“.
 *
 * @param {{ isOpen: boolean, onClose: () => void, kind: 'project' | 'section', name: string,
 *   counts: { sections?: number, tasks?: number, subtasks?: number },
 *   onConfirm: () => void, onArchive?: () => void }} props
 */
export function DeleteDialog({ isOpen, onClose, kind, name, counts, onConfirm, onArchive }) {
  const t = useT();
  const isProject = kind === 'project';
  return (
    <AppDialog
      isOpen={isOpen}
      onOpenChange={(next) => !next && onClose()}
      title={t(isProject ? 'ui.delete.titleProject' : 'ui.delete.titleSection', { name })}
      icon="alert"
      iconTone="danger"
      alert
    >
      <p>
        {t(isProject ? 'ui.delete.leadProject' : 'ui.delete.leadSection')}{' '}
        <b>{describeDeletion(counts, kind)}</b>.{' '}
        {t('ui.delete.trash', { days: count('days', TRASH_RETENTION_DAYS) })}{' '}
        {isProject ? (onArchive ? t('ui.delete.hintProject') : '') : t('ui.delete.hintSection')}
      </p>
      <DialogButtons>
        <Button variant="secondary" onPress={onClose} autoFocus>
          {t('ui.cancel')}
        </Button>
        {isProject && onArchive ? (
          <Button
            variant="secondary"
            icon="archive"
            onPress={() => {
              onClose();
              onArchive();
            }}
          >
            {t('ui.archive')}
          </Button>
        ) : null}
        <Button
          variant="dangerSolid"
          icon="trash"
          onPress={() => {
            onClose();
            onConfirm();
          }}
        >
          {t(isProject ? 'ui.delete.project' : 'ui.delete.section')}
        </Button>
      </DialogButtons>
    </AppDialog>
  );
}
