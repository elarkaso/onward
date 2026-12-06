import { sectionOpenCount } from '@onward/domain';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useCommand } from '../../api/useCommand.js';
import { useT } from '../../i18n/index.js';
import { EmptyState } from '../../ui/EmptyState.jsx';
import { AddRow } from './AddRow.jsx';
import { BoardSectionPicker } from './BoardSectionPicker.jsx';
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
 * jako obrazovka (`scroll-snap`) a nad ním je přepínač oddílů (N19).
 * @param {BodyProps} props
 */
export function ProjectBoard({ state, sections, sectionIds, rowsBySection, onLongPress }) {
  const ctx = useProjectContext();
  const t = useT();
  const scroller = useRef(null);
  const [current, setCurrent] = useState(0);
  // Cíl posunu po výběru z nabídky: hladký posun jinak proběhne přes všechny oddíly mezi nimi.
  const pending = useRef(/** @type {{ index: number, timer: any } | null} */ (null));
  const settle = useCallback(() => {
    if (pending.current) clearTimeout(pending.current.timer);
    pending.current = null;
  }, []);

  // Přepínač podle sloupce, který je právě u levého okraje (na konci posunu poslední sloupec).
  const onScroll = useCallback(() => {
    const element = scroller.current;
    const columns = columnsOf(element);
    if (!element || !columns.length) return;
    const left = element.scrollLeft;
    let index = 0;
    if (left > 0 && left + element.clientWidth >= element.scrollWidth - 1) {
      index = columns.length - 1;
    } else {
      let distance = Math.abs(columns[0].offsetLeft - left);
      for (let i = 1; i < columns.length; i++) {
        const next = Math.abs(columns[i].offsetLeft - left);
        if (next < distance) {
          distance = next;
          index = i;
        }
      }
    }
    if (pending.current) {
      if (index !== pending.current.index) return;
      settle();
    }
    setCurrent(index);
  }, [settle]);
  useEffect(() => {
    if (ctx.mobile) onScroll();
    return settle;
  }, [ctx.mobile, sections.length, onScroll, settle]);

  const showColumn = (index) => {
    const column = columnsOf(scroller.current)[index];
    if (!column) return;
    settle();
    // Kdyby se sloupec nedal posunout až k okraji, přepínač se po chvíli vrátí k poloze posunu.
    pending.current = { index, timer: setTimeout(() => (settle(), onScroll()), 800) };
    column.scrollIntoView({ behavior: 'smooth', inline: 'start', block: 'nearest' });
    setCurrent(index);
  };

  const showPicker = ctx.mobile && sections.length > 1;
  const counts = useMemo(() => {
    if (!showPicker) return undefined;
    const result = new Map();
    for (const section of sections) {
      const n = sectionOpenCount(state, section._id);
      result.set(section._id, { count: n, label: t('count.openTasks', { count: n }) });
    }
    return result;
  }, [sections, showPicker, state, t]);

  return (
    <div className={styles.boardWrap}>
      <EmptyProject />
      {counts ? (
        <BoardSectionPicker
          sections={sections}
          counts={counts}
          current={Math.min(current, sections.length - 1)}
          onSelect={showColumn}
        />
      ) : null}
      <div
        ref={scroller}
        className={styles.board}
        role="group"
        aria-label={t('board.label')}
        onScroll={ctx.mobile ? onScroll : undefined}
        onTouchStart={ctx.mobile ? settle : undefined}
      >
        <ProjectDnd
          state={state}
          sectionIds={sectionIds}
          rowsBySection={rowsBySection}
          indentable={false}
          horizontal
          onLongPress={onLongPress}
        >
          <Sections
            state={state}
            sections={sections}
            rowsBySection={rowsBySection}
            counts={counts}
          />
        </ProjectDnd>
        {!ctx.readOnly ? <AddSection className={styles.boardAdd} /> : null}
      </div>
    </div>
  );
}

/** Sloupce nástěnky = přímé potomky posuvného kontejneru s `data-section-id`. */
const columnsOf = (element) => element?.querySelectorAll(':scope > [data-section-id]') ?? [];

function Sections({ state, sections, rowsBySection, counts = undefined }) {
  return sections.map((section, index) => (
    <SectionCard
      key={section._id}
      section={section}
      rows={rowsBySection.get(section._id)}
      openCount={counts?.get(section._id)?.count ?? sectionOpenCount(state, section._id)}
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
