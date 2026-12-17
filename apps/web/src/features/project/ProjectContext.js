import { createContext, useContext } from 'react';

/**
 * Sdílený kontext obrazovky S2: stálé callbacky a údaje, které potřebují řádky a oddíly,
 * aniž by se předávaly přes každou úroveň.
 * @typedef {{
 *   projectId: string, readOnly: boolean, projectEmpty: boolean, mobile: boolean, today: string,
 *   layout: 'list' | 'board', doneSectionId: string | null,
 *   sort: 'manual' | 'due' | 'priority', hideDone: boolean,
 *   selectedId: string | null, tabbableId: string | null,
 *   actions: ReturnType<typeof import('./useTaskActions.js').useTaskActions>,
 *   lingering: Set<string>,
 *   openTask: (task: any) => void, openMenu: (task: any, anchor: HTMLElement) => void,
 *   clickRow: (task: any, event?: import('react').MouseEvent) => void,
 *   openMove: (task: any) => void, setRoving: (task: any) => void,
 *   sectionActions: { rename: (s: any) => void, remove: (s: any) => void,
 *     move: (s: any, dir: 'up' | 'down') => void, toggleCollapsed: (s: any) => void,
 *     archive: (s: any) => void, setDone: (s: any | null) => void }
 * }} ProjectContextValue
 *   F4: `clickRow` = klik na řádek (Ctrl / Shift + klik a režim výběru vybírají, jinak detail).
 */
export const ProjectContext = createContext(/** @type {ProjectContextValue | null} */ (null));

export const useProjectContext = () => useContext(ProjectContext);
