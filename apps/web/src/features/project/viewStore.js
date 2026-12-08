import { create } from 'zustand';

const withToggled = (set, id, force) => {
  const next = new Set(set);
  const on = force ?? !next.has(id);
  if (on) next.add(id);
  else next.delete(id);
  return next;
};

/**
 * Stav zobrazení S2, který se neukládá na server: rozbalené úkoly, otevřené skupiny
 * „Dokončené“, řádek přidání (oddíl + rodič), „+ Oddíl“ a N25 úprava názvu v řádku.
 */
export const useViewStore = create((set) => ({
  /** @type {Set<string>} id rozbalených úkolů */
  expanded: new Set(),
  /** @type {Set<string>} id oddílů s rozbalenými „Dokončené“ */
  doneOpen: new Set(),
  /** @type {{ sectionId: string, parentId: string | null } | null} */
  adding: null,
  addingSection: false,
  /** Poslední oddíl, do kterého se přidávalo (výchozí pro N a mobilní sheet). */
  lastSectionId: null,
  /** N25: id úkolu, jehož název se právě upravuje v řádku. */
  renaming: null,

  setExpanded: (id, force) => set((s) => ({ expanded: withToggled(s.expanded, id, force) })),
  setDoneOpen: (sectionId, force) =>
    set((s) => ({ doneOpen: withToggled(s.doneOpen, sectionId, force) })),
  startAdding: (sectionId, parentId = null) =>
    set({ adding: { sectionId, parentId }, lastSectionId: sectionId }),
  setAddParent: (parentId) => set((s) => (s.adding ? { adding: { ...s.adding, parentId } } : s)),
  stopAdding: () => set({ adding: null }),
  setAddingSection: (addingSection) => set({ addingSection }),
  /** @param {string | null} renaming */
  setRenaming: (renaming) => set({ renaming }),
}));
