import { DndContext, DragOverlay } from '@dnd-kit/core';
import {
  SortableContext,
  horizontalListSortingStrategy,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { TaskRow } from './TaskRow.jsx';
import styles from './dnd.module.css';
import { DragStateContext, sectionSortId, useProjectDrag } from './useProjectDnd.js';

/**
 * Tažení (dnd-kit) pro celý projekt: řádky úkolů (v rámci oddílu i mezi oddíly; N13: posun
 * doprava / doleva mění zanoření), hlavičky oddílů. Myš, klávesnice a dotyk (dlouhý stisk 300 ms).
 * @param {{ state: any, sectionIds: string[], rowsBySection: Map<string, any>,
 *   indentable: boolean, horizontal?: boolean, onLongPress?: (taskId: string) => void,
 *   children: any }} props
 *   `indentable` = vodorovný posun mění hloubku (na mobilu a nástěnce ne: jen nejvyšší úroveň),
 *   `horizontal` = oddíly jsou sloupce vedle sebe (N14 nástěnka)
 */
export function ProjectDnd({
  state,
  sectionIds,
  rowsBySection,
  indentable,
  horizontal = false,
  onLongPress,
  children,
}) {
  const { drag, overlayTask, dndProps } = useProjectDrag({
    state,
    sectionIds,
    rowsBySection,
    indentable,
    onLongPress,
  });

  return (
    <DndContext {...dndProps}>
      <DragStateContext.Provider value={drag}>
        <SortableContext
          items={sectionIds.map(sectionSortId)}
          strategy={horizontal ? horizontalListSortingStrategy : verticalListSortingStrategy}
        >
          {children}
        </SortableContext>
      </DragStateContext.Provider>
      <DragOverlay dropAnimation={null}>
        {overlayTask ? (
          <div className={styles.overlay} aria-hidden="true">
            <TaskRow task={overlayTask} depth={0} hasChildren={false} readOnly />
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}
