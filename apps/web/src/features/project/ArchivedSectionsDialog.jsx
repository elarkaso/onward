import { archivedSectionsOf, deleteCounts, topLevelOf } from '@onward/domain';
import { useId, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useToday } from '../../api/today.js';
import { useCommand } from '../../api/useCommand.js';
import { count } from '../../format.js';
import { useT } from '../../i18n/index.js';
import { Button } from '../../ui/Button.jsx';
import { DeleteDialog } from '../../ui/DeleteDialog.jsx';
import { AppDialog, DialogButtons } from '../../ui/Dialog.jsx';
import { EmptyState } from '../../ui/EmptyState.jsx';
import styles from './ArchivedSectionsDialog.module.css';
import { sectionRows } from './model.js';
import { TaskRow } from './TaskRow.jsx';

/** N30: v archivovaném oddílu nic „nedohasíná“, dokončené úkoly jsou jen součástí stromu. */
const NO_LINGERING = new Set();

/**
 * N30: úkoly archivovaného oddílu jen pro čtení. Strom má stejnou sémantiku jako aktivní oddíl
 * (`role=tree`, úrovně, rozbalení, jedna zastávka Tab). Klávesové zkratky projektu jsou při
 * otevřeném dialogu zablokované, proto se strom ovládá lokálně. Nic tu úkoly nemění.
 *
 * @param {{ state: any, section: any, labelledBy: string, today: string,
 *   onOpen: (task: any) => void }} props
 */
function ArchivedTree({ state, section, labelledBy, today, onOpen }) {
  const treeRef = useRef(/** @type {HTMLDivElement | null} */ (null));
  const [expanded, setExpanded] = useState(() => new Set());
  const [roving, setRoving] = useState(/** @type {string | null} */ (null));
  const { open: rows } = useMemo(
    () =>
      sectionRows(state, section._id, {
        expanded,
        lingering: NO_LINGERING,
        doneSection: true,
      }),
    [state, section._id, expanded],
  );
  const tabbable = rows.some((row) => row.task._id === roving) ? roving : rows[0]?.task._id;

  const toggle = (task) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (!next.delete(task._id)) next.add(task._id);
      return next;
    });

  const focusRow = (id) => {
    const rowEls = treeRef.current?.querySelectorAll('[role="treeitem"]') ?? [];
    for (const el of rowEls) if (el instanceof HTMLElement && el.dataset.rowId === id) el.focus();
  };

  /** @param {React.KeyboardEvent<HTMLDivElement>} event */
  const onKeyDown = (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const id = event.target instanceof HTMLElement ? event.target.dataset.rowId : undefined;
    const index = rows.findIndex((row) => row.task._id === id);
    if (index < 0) return;
    const row = rows[index];
    const isOpen = expanded.has(row.task._id);
    let handled = true;
    switch (event.key) {
      case 'ArrowDown':
        focusRow(rows[Math.min(index + 1, rows.length - 1)].task._id);
        break;
      case 'ArrowUp':
        focusRow(rows[Math.max(index - 1, 0)].task._id);
        break;
      case 'Home':
        focusRow(rows[0].task._id);
        break;
      case 'End':
        focusRow(rows[rows.length - 1].task._id);
        break;
      case 'ArrowRight':
        if (!row.hasChildren) break;
        if (!isOpen) toggle(row.task);
        else focusRow(rows[index + 1].task._id);
        break;
      case 'ArrowLeft': {
        if (row.hasChildren && isOpen) {
          toggle(row.task);
          break;
        }
        for (let i = index - 1; i >= 0 && row.depth > 0; i--) {
          if (rows[i].depth < row.depth) {
            focusRow(rows[i].task._id);
            break;
          }
        }
        break;
      }
      case 'Enter':
        onOpen(row.task);
        break;
      default:
        handled = false;
    }
    if (handled) event.preventDefault();
  };

  return (
    <div className={styles.tree}>
      {/* Klávesnice jedná na úrovni řádků (roving tabindex); strom sám fokus nedostává. */}
      {/* eslint-disable-next-line jsx-a11y/interactive-supports-focus */}
      <div
        ref={treeRef}
        role="tree"
        aria-labelledby={labelledBy}
        data-tree-root="archived"
        onKeyDown={onKeyDown}
      >
        {rows.map((row) => (
          <TaskRow
            key={row.task._id}
            {...row}
            expanded={expanded.has(row.task._id)}
            tabbable={tabbable === row.task._id}
            readOnly
            today={today}
            onToggleExpanded={toggle}
            onOpen={onOpen}
            onFocusRow={(task) => setRoving(task._id)}
          />
        ))}
      </div>
    </div>
  );
}

/**
 * Jeden archivovaný oddíl: název, počet, zobrazení úkolů (jen čtení), obnovení a smazání do koše.
 * @param {{ state: any, section: any, readOnly: boolean, today: string,
 *   onOpenTask: (task: any) => void, onDelete: (section: any) => void }} props
 */
function ArchivedItem({ state, section, readOnly, today, onOpenTask, onDelete }) {
  const t = useT();
  const run = useCommand();
  const [shown, setShown] = useState(false);
  const nameId = useId();
  const treeId = useId();
  const total = topLevelOf(state, section._id).length;

  return (
    <li className={styles.archivedItem}>
      <div className={styles.archivedHead}>
        <span className={styles.archivedName} id={nameId}>
          {section.name}
        </span>
        <span className={styles.archivedCount}>{count('tasks', total)}</span>
        {total > 0 ? (
          <Button
            icon={shown ? 'chev-d' : 'chev-r'}
            aria-expanded={shown}
            aria-controls={treeId}
            aria-label={t(
              shown ? 'project.archivedSections.hideLabel' : 'project.archivedSections.showLabel',
              { name: section.name },
            )}
            onPress={() => setShown((value) => !value)}
          >
            {t(shown ? 'project.archivedSections.hide' : 'project.archivedSections.show')}
          </Button>
        ) : null}
        {!readOnly ? (
          <>
            <Button
              icon="restore"
              aria-label={t('project.archivedSections.restoreLabel', { name: section.name })}
              onPress={() =>
                run(
                  'section.restore',
                  { id: section._id },
                  { message: t('project.toast.sectionRestored', { name: section.name }) },
                )
              }
            >
              {t('project.archivedSections.restore')}
            </Button>
            <Button
              variant="danger"
              icon="trash"
              aria-label={t('project.archivedSections.deleteLabel', { name: section.name })}
              onPress={() => onDelete(section)}
            >
              {t('project.archivedSections.delete')}
            </Button>
          </>
        ) : null}
      </div>
      <div id={treeId}>
        {shown ? (
          <ArchivedTree
            state={state}
            section={section}
            labelledBy={nameId}
            today={today}
            onOpen={onOpenTask}
          />
        ) : null}
      </div>
    </li>
  );
}

/**
 * N16: archivované oddíly projektu s počtem úkolů a obnovením. N30: úkoly oddílu jde
 * prohlížet (jen pro čtení, Enter / klik otevře detail bez úprav) a oddíl smazat do koše.
 */
export function ArchivedSectionsDialog({ isOpen, onClose, state, projectId, readOnly }) {
  const t = useT();
  const run = useCommand();
  const navigate = useNavigate();
  const today = useToday();
  const archived = archivedSectionsOf(state, projectId);
  const [deleting, setDeleting] = useState(/** @type {any} */ (null));

  /** Detail úkolu je pro archivovaný oddíl jen pro čtení (`detailReadOnly`). */
  const openTask = (task) => {
    onClose();
    navigate(`/p/${projectId}/u/${task._id}`);
  };

  return (
    <>
      <AppDialog
        isOpen={isOpen}
        onOpenChange={(next) => !next && onClose()}
        title={t('project.archivedSections.title')}
        icon="archive"
        sheet
      >
        {({ close }) => (
          <div className={styles.archived}>
            {archived.length === 0 ? (
              <EmptyState compact title={t('project.archivedSections.empty')} />
            ) : (
              <ul className={styles.archivedList}>
                {archived.map((section) => (
                  <ArchivedItem
                    key={section._id}
                    state={state}
                    section={section}
                    readOnly={readOnly}
                    today={today}
                    onOpenTask={openTask}
                    onDelete={setDeleting}
                  />
                ))}
              </ul>
            )}
            <p className={styles.archivedHint}>{t('project.archivedSections.hint')}</p>
            <DialogButtons>
              <Button variant="secondary" onPress={close}>
                {t('project.archivedSections.close')}
              </Button>
            </DialogButtons>
          </div>
        )}
      </AppDialog>

      {deleting ? (
        <DeleteDialog
          isOpen
          kind="section"
          name={deleting.name}
          counts={deleteCounts(state, { sectionId: deleting._id })}
          onClose={() => setDeleting(null)}
          onConfirm={() =>
            run(
              'section.delete',
              { id: deleting._id },
              { message: t('project.toast.sectionDeleted') },
            )
          }
        />
      ) : null}
    </>
  );
}
