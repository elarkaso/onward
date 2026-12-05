import { sectionOpenCount } from '@onward/domain';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useCommand } from '../../api/useCommand.js';
import { useT } from '../../i18n/index.js';
import { EmptyState } from '../../ui/EmptyState.jsx';
import { cx } from '../../ui/cx.js';
import { AddRow } from './AddRow.jsx';
import { useProjectContext } from './ProjectContext.js';
import styles from './ProjectPage.module.css';
import { SectionCard } from './SectionCard.jsx';
import { ProjectDnd } from './dnd.jsx';
import { useViewStore } from './viewStore.js';

/**
 * Tělo stránky S2. Seznam a nástěnka (N14) sdílejí oddíly (`SectionCard`), tažení
 * (`ProjectDnd`), řádek „+ Oddíl“ i prázdný stav; liší se jen rozložením.
 * @typedef {{ state: any, sections: any[], sectionIds: string[],
 *   rowsBySection: Map<string, any>, onLongPress: (taskId: string) => void }} BodyProps
 */

/** @param {BodyProps} props */
export function ProjectList({ state, sections, sectionIds, rowsBySection, onLongPress }) {
  const ctx = useProjectContext();
  return (
    <div className={styles.narrow} data-tree-root="list">
      <EmptyProject />
      <ProjectDnd
        state={state}
        sectionIds={sectionIds}
        rowsBySection={rowsBySection}
        indentable={!ctx.mobile}
        onLongPress={onLongPress}
      >
        <Sections state={state} sections={sections} rowsBySection={rowsBySection} />
      </ProjectDnd>
      {!ctx.readOnly ? <AddSection className={styles.addSection} /> : null}
    </div>
  );
}

/**
 * N14: nástěnka. Sloupec = oddíl, karty = úkoly nejvyšší úrovně. Na mobilu je sloupec široký
 * jako obrazovka (`scroll-snap`) a nad ním jsou záložky oddílů.
 * @param {BodyProps} props
 */
export function ProjectBoard({ state, sections, sectionIds, rowsBySection, onLongPress }) {
  const ctx = useProjectContext();
  const t = useT();
  const scroller = useRef(null);
  const [current, setCurrent] = useState(0);

  // Záložka podle sloupce, který je právě u levého okraje.
  const onScroll = useCallback(() => {
    const left = scroller.current?.scrollLeft ?? 0;
    const offsets = columnsOf(scroller.current).map((column) => Math.abs(column.offsetLeft - left));
    if (offsets.length) setCurrent(offsets.indexOf(Math.min(...offsets)));
  }, []);
  useEffect(() => {
    if (ctx.mobile) onScroll();
  }, [ctx.mobile, sections.length, onScroll]);

  const showColumn = (index) => {
    const column = columnsOf(scroller.current)[index];
    column?.scrollIntoView({ behavior: 'smooth', inline: 'start', block: 'nearest' });
    setCurrent(index);
  };

  return (
    <div className={styles.boardWrap}>
      <EmptyProject />
      {ctx.mobile && sections.length > 1 ? (
        <nav className={styles.boardTabs} aria-label={t('board.tabs')}>
          {sections.map((section, index) => (
            <button
              key={section._id}
              type="button"
              className={cx(styles.boardTab, index === current && styles.boardTabCurrent)}
              aria-current={index === current ? 'true' : undefined}
              onClick={() => showColumn(index)}
            >
              {section.name}
            </button>
          ))}
        </nav>
      ) : null}
      <div
        ref={scroller}
        className={styles.board}
        role="group"
        aria-label={t('board.label')}
        onScroll={ctx.mobile ? onScroll : undefined}
      >
        <ProjectDnd
          state={state}
          sectionIds={sectionIds}
          rowsBySection={rowsBySection}
          indentable={false}
          horizontal
          onLongPress={onLongPress}
        >
          <Sections state={state} sections={sections} rowsBySection={rowsBySection} />
        </ProjectDnd>
        {!ctx.readOnly ? <AddSection className={styles.boardAdd} /> : null}
      </div>
    </div>
  );
}

/** Sloupce nástěnky = přímé potomky posuvného kontejneru s `data-section-id`. */
const columnsOf = (element) => [...(element?.querySelectorAll(':scope > [data-section-id]') ?? [])];

function Sections({ state, sections, rowsBySection }) {
  return sections.map((section, index) => (
    <SectionCard
      key={section._id}
      section={section}
      rows={rowsBySection.get(section._id)}
      openCount={sectionOpenCount(state, section._id)}
      index={index}
      total={sections.length}
    />
  ));
}

/** E2: prázdný projekt (jen když jde přidávat). */
function EmptyProject() {
  const ctx = useProjectContext();
  const t = useT();
  if (!ctx.projectEmpty || ctx.readOnly) return null;
  return (
    <div className={styles.e2}>
      <EmptyState icon="list" title={t('project.empty.title')} hint={t('project.empty.hint')}>
        {t('project.empty.body')}
      </EmptyState>
    </div>
  );
}

function AddSection({ className }) {
  const ctx = useProjectContext();
  const t = useT();
  const run = useCommand();
  const addingSection = useViewStore((s) => s.addingSection);
  return (
    <div className={className}>
      <AddRow
        label={t('project.addSection')}
        ariaLabel={t('project.newSectionName')}
        open={addingSection}
        onOpen={() => useViewStore.getState().setAddingSection(true)}
        onClose={() => useViewStore.getState().setAddingSection(false)}
        onSubmit={({ title }) =>
          run('section.create', { id: crypto.randomUUID(), projectId: ctx.projectId, name: title })
        }
      />
    </div>
  );
}
