import { PROJECT_TEMPLATES, projectFromTemplate } from '@onward/domain';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Label, Radio, RadioGroup, Text } from 'react-aria-components';
import { useNavigate } from 'react-router';
import { useUiStore } from '../../app/uiStore.js';
import { runCommand } from '../../api/useCommand.js';
import { useLocale, useT } from '../../i18n/index.js';
import { NameDialog } from '../../ui/NameDialog.jsx';
import styles from './NewProjectDialog.module.css';

/**
 * D1: nový projekt. Enter založí projekt (id projektu i jeho oddílů určuje klient)
 * a otevře S2 s fokusem na „Přidat úkol“ prvního oddílu.
 *
 * N15: šablona oddílů (Prázdný = „Úkoly“, Kanban = Backlog · Tento týden · Hotovo s nástěnkou
 * a oddílem pro dokončené). Názvy oddílů jsou v jazyce uživatele.
 */
export function NewProjectDialog() {
  const open = useUiStore((s) => s.newProjectOpen);
  const closeDialog = useUiStore((s) => s.closeNewProject);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const t = useT();
  const locale = useLocale();
  const [template, setTemplate] = useState(/** @type {keyof typeof PROJECT_TEMPLATES} */ ('empty'));

  function close() {
    closeDialog();
    setTemplate('empty');
  }

  async function create(name) {
    const input = projectFromTemplate(template, {
      id: crypto.randomUUID(),
      name,
      locale,
      newId: () => crypto.randomUUID(),
    });
    const pending = runCommand(queryClient, 'project.create', input);
    await pending.applied;
    navigate(`/p/${input.id}`, { state: { focusAdd: input.sections[0].id } });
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
    >
      <RadioGroup
        value={template}
        onChange={(value) => setTemplate(/** @type {any} */ (value))}
        className={styles.group}
      >
        <Label className={styles.label}>{t('projects.template.label')}</Label>
        {Object.keys(PROJECT_TEMPLATES).map((id) => (
          <Radio key={id} value={id} className={styles.option}>
            <span className={styles.mark} aria-hidden="true" />
            <span className={styles.text}>
              <span className={styles.name}>{t(`projects.template.${id}`)}</span>
              <Text slot="description" className={styles.hint}>
                {t(`projects.template.${id}Hint`)}
              </Text>
            </span>
          </Radio>
        ))}
      </RadioGroup>
    </NameDialog>
  );
}
