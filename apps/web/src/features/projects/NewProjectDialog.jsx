import {
  MAX_NEW_SECTIONS,
  PROJECT_TEMPLATES,
  copyableSections,
  projectFromSource,
  projectFromTemplate,
} from '@onward/domain';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { Label, Radio, RadioGroup, Text } from 'react-aria-components';
import { useNavigate } from 'react-router';
import { useUiStore } from '../../app/uiStore.js';
import { LoadingMessage } from '../../app/LoadingMessage.jsx';
import { runCommand } from '../../api/useCommand.js';
import { projectsQueryOptions } from '../../api/queries.js';
import { useLocale, useT } from '../../i18n/index.js';
import { NameDialog } from '../../ui/NameDialog.jsx';
import styles from './NewProjectDialog.module.css';

/** Hodnota volby „podle existujícího projektu“ (N22); ostatní jsou klíče `PROJECT_TEMPLATES`. */
const FROM_PROJECT = 'project';

/**
 * N22: výběr zdrojového projektu a náhled toho, co se převezme. Projekty chodí z dotazu na
 * aktivní projekty (stejného jako navigace, tedy i offline z cache), archivované oddíly v nich
 * nejsou. Víc než `MAX_NEW_SECTIONS` oddílů se nikdy neořezává, vysvětlí se a potvrzení zůstane zakázané.
 * @param {{ query: import('@tanstack/react-query').UseQueryResult<any[]>, source: any, sections: any[],
 *   onSelect: (id: string) => void, noteId: string, note: string | null }} props
 */
function SourcePanel({ query, source, sections, onSelect, noteId, note }) {
  const t = useT();
  const selectId = useId();
  const listId = useId();
  const projects = query.data ?? [];

  if (query.isPending) {
    return (
      <div id={noteId}>
        <LoadingMessage
          query={query}
          label={t('projects.source.loading')}
          className={styles.note}
        />
      </div>
    );
  }
  if (query.isError) {
    return (
      <p id={noteId} role="alert" className={styles.problem}>
        {t('projects.source.loadFailed')}
      </p>
    );
  }
  if (projects.length === 0) {
    return (
      <p id={noteId} className={styles.note}>
        {t('projects.template.projectNone')}
      </p>
    );
  }

  const view = source.view ?? 'list';
  return (
    <div className={styles.source}>
      <div className={styles.field}>
        <label htmlFor={selectId} className={styles.label}>
          {t('projects.source.label')}
        </label>
        <select
          id={selectId}
          className={styles.select}
          value={source._id}
          onChange={(event) => onSelect(event.target.value)}
        >
          {projects.map((project) => (
            <option key={project._id} value={project._id}>
              {project.name}
            </option>
          ))}
        </select>
      </div>
      {note ? (
        <p id={noteId} role="alert" className={styles.problem}>
          {note}
        </p>
      ) : null}
      {sections.length > 0 && sections.length <= MAX_NEW_SECTIONS ? (
        <div className={styles.preview}>
          <p id={listId} className={styles.summary}>
            {t('projects.source.summary', { count: sections.length })}
            {' · '}
            {t('projects.source.layout', { view: t(`projects.source.view.${view}`) })}
          </p>
          <ol aria-labelledby={listId} className={styles.sections}>
            {sections.map((section) => (
              <li key={section._id} className={styles.section}>
                {section.name}
                {section._id === source.doneSectionId ? (
                  <span className={styles.done}> ({t('projects.source.done')})</span>
                ) : null}
              </li>
            ))}
          </ol>
        </div>
      ) : null}
    </div>
  );
}

/**
 * D1: nový projekt. Enter založí projekt (id projektu i jeho oddílů určuje klient)
 * a otevře S2 s fokusem na „Přidat úkol“ prvního oddílu.
 *
 * N15: šablona oddílů (Prázdný = „Úkoly“, Kanban = Backlog · Tento týden · Hotovo s nástěnkou
 * a oddílem pro dokončené). Názvy oddílů jsou v jazyce uživatele.
 *
 * N22: místo šablony lze vyjít z aktivního projektu: převezmou se nearchivované oddíly
 * (názvy, pořadí), rozvržení a oddíl pro dokončené, všechno s novými ID; úkoly ne.
 */
export function NewProjectDialog() {
  const open = useUiStore((s) => s.newProjectOpen);
  const closeDialog = useUiStore((s) => s.closeNewProject);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const t = useT();
  const locale = useLocale();
  const noteId = useId();
  const [template, setTemplate] = useState(
    /** @type {keyof typeof PROJECT_TEMPLATES | typeof FROM_PROJECT} */ ('empty'),
  );
  const fromProject = template === FROM_PROJECT;
  // Aktivní projekty se načtou až při volbě zdroje (v aplikaci je stejně drží navigace v cache).
  const projectsQuery = useQuery({ ...projectsQueryOptions('active'), enabled: fromProject });
  const [sourceId, setSourceId] = useState(/** @type {string | null} */ (null));

  const projects = projectsQuery.data ?? [];
  const noSource = !projectsQuery.isPending && !projectsQuery.isError && projects.length === 0;
  // Dokud uživatel nevybral, platí první projekt (jako ve výchozím `<select>`).
  const source = projects.find((p) => p._id === sourceId) ?? projects[0] ?? null;
  const sections = source ? copyableSections(source) : [];

  /** Proč nejde potvrdit (zobrazí se, popisuje tlačítko), nebo `null`. */
  let note = null;
  if (source && sections.length === 0) {
    note = t('projects.source.none', { name: source.name });
  } else if (source && sections.length > MAX_NEW_SECTIONS) {
    note = t('projects.source.tooMany', {
      name: source.name,
      count: sections.length,
      max: MAX_NEW_SECTIONS,
    });
  }
  const submitDisabled = fromProject && (!source || note !== null);

  function close() {
    closeDialog();
    setTemplate('empty');
    setSourceId(null);
  }

  async function create(name) {
    const params = { id: crypto.randomUUID(), name, newId: () => crypto.randomUUID() };
    const input =
      fromProject && source
        ? projectFromSource(source, params)
        : projectFromTemplate(/** @type {keyof typeof PROJECT_TEMPLATES} */ (template), {
            ...params,
            locale,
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
      submitDisabled={submitDisabled}
      submitDescribedBy={submitDisabled ? noteId : undefined}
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
        <Radio value={FROM_PROJECT} className={styles.option} isDisabled={noSource}>
          <span className={styles.mark} aria-hidden="true" />
          <span className={styles.text}>
            <span className={styles.name}>{t('projects.template.project')}</span>
            <Text slot="description" className={styles.hint}>
              {noSource ? t('projects.template.projectNone') : t('projects.template.projectHint')}
            </Text>
          </span>
        </Radio>
      </RadioGroup>
      {fromProject ? (
        <SourcePanel
          query={projectsQuery}
          source={source}
          sections={sections}
          onSelect={setSourceId}
          noteId={noteId}
          note={note}
        />
      ) : null}
    </NameDialog>
  );
}
