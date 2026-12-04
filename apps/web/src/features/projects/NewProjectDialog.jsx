import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { useUiStore } from '../../app/uiStore.js';
import { runCommand } from '../../api/useCommand.js';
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

  async function create(name) {
    const id = crypto.randomUUID();
    const sectionId = crypto.randomUUID();
    const pending = runCommand(queryClient, 'project.create', { id, sectionId, name });
    await pending.applied;
    navigate(`/p/${id}`, { state: { focusAdd: sectionId } });
  }

  return (
    <NameDialog
      isOpen={open}
      onClose={close}
      title="Nový projekt"
      icon="folder"
      label="Název projektu"
      submitLabel="Vytvořit projekt"
      onSubmit={create}
    />
  );
}
