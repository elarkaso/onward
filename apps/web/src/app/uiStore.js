import { create } from 'zustand';

/** Přechodný stav rozhraní, který sdílí víc obrazovek (dialogy D1/D4/D5, výsuvný panel). */
export const useUiStore = create((set) => ({
  newProjectOpen: false,
  shortcutsOpen: false,
  transferOpen: false,
  /** N17: paleta příkazů (Ctrl+K). */
  paletteOpen: false,
  sidebarOpen: false,
  /** TS3: přihlášení na tomto zařízení odvolala změna hesla nebo jiné zařízení (text na /login). */
  sessionRevoked: false,
  openNewProject: () => set({ newProjectOpen: true }),
  closeNewProject: () => set({ newProjectOpen: false }),
  openShortcuts: () => set({ shortcutsOpen: true }),
  closeShortcuts: () => set({ shortcutsOpen: false }),
  openTransfer: () => set({ transferOpen: true, sidebarOpen: false }),
  closeTransfer: () => set({ transferOpen: false }),
  openPalette: () => set({ paletteOpen: true, sidebarOpen: false }),
  closePalette: () => set({ paletteOpen: false }),
  setSidebarOpen: (sidebarOpen) => set({ sidebarOpen }),
}));
