import { create } from 'zustand';

/** Přechodný stav rozhraní, který sdílí víc obrazovek (dialogy D1/D4, výsuvný panel). */
export const useUiStore = create((set) => ({
  newProjectOpen: false,
  shortcutsOpen: false,
  sidebarOpen: false,
  openNewProject: () => set({ newProjectOpen: true }),
  closeNewProject: () => set({ newProjectOpen: false }),
  openShortcuts: () => set({ shortcutsOpen: true }),
  closeShortcuts: () => set({ shortcutsOpen: false }),
  setSidebarOpen: (sidebarOpen) => set({ sidebarOpen }),
}));
