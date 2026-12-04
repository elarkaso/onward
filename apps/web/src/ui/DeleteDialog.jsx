/* eslint-disable jsx-a11y/no-autofocus -- fokus v dialogu a v přihlášení se řídí záměrně (D2: začíná na „Zrušit“) */
import { TRASH_RETENTION_DAYS } from '@onward/domain';
import { describeDeletion } from '../format.js';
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
  const isProject = kind === 'project';
  return (
    <AppDialog
      isOpen={isOpen}
      onOpenChange={(next) => !next && onClose()}
      title={`Smazat ${isProject ? 'projekt' : 'oddíl'} „${name}“?`}
      icon="alert"
      iconTone="danger"
      alert
    >
      <p>
        {isProject ? 'Smažou se ' : 'Smažou se i '}
        <b>{describeDeletion(counts, kind)}</b>. Smazané položky najdete {TRASH_RETENTION_DAYS} dní
        v koši.{' '}
        {isProject
          ? onArchive
            ? 'Pokud projekt jen chcete schovat, archivujte ho.'
            : ''
          : 'Pokud je chcete jen schovat, archivujte celý projekt.'}
      </p>
      <DialogButtons>
        <Button variant="secondary" onPress={onClose} autoFocus>
          Zrušit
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
            Archivovat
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
          {isProject ? 'Smazat projekt' : 'Smazat oddíl'}
        </Button>
      </DialogButtons>
    </AppDialog>
  );
}
