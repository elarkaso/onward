import { DEFAULT_NAMES } from '@onward/domain';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { useUiStore } from '../../app/uiStore.js';
import { runCommand } from '../../api/useCommand.js';
import { useLocale, useT } from '../../i18n/index.js';
import { NameDialog } from '../../ui/NameDialog.jsx';

/**
 * D1: nový projekt. Enter založí projekt (id projektu i jeho prvního oddílu určuje klient)
 * a otevře S2 s fokusem na „Přidat úkol“ prvního oddílu.
 */
export function NewProjectDialog() {
  const open = useUiStore((s) => s.newProjectOpen);
  const close = useUiStore((s) => s.closeNewProject);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const t = useT();
  const locale = useLocale();

  async function create(name) {
    const id = crypto.randomUUID();
    const sectionId = crypto.randomUUID();
    const pending = runCommand(queryClient, 'project.create', {
      id,
      sectionId,
      name,
      sectionName: DEFAULT_NAMES[locale].section,
    });
    await pending.applied;
    navigate(`/p/${id}`, { state: { focusAdd: sectionId } });
  }

  return (
    <NameDialog
      isOpen={open}
      onClose={close}
      title={t('projects.dialog.title')}
      icon="folder"
      label={t('projects.dialog.label')}
      submitLabel={t('projects.dialog.submit')}
      onSubmit={create}
    />
  );
}
