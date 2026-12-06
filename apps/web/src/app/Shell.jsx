import { Outlet, useNavigate } from 'react-router';
import { useT } from '../i18n/index.js';
import { NewProjectDialog } from '../features/projects/NewProjectDialog.jsx';
import { ShortcutsDialog } from '../features/shortcuts/ShortcutsDialog.jsx';
import { TransferDialog } from '../features/transfer/TransferDialog.jsx';
import { useShortcuts } from '../features/shortcuts/useShortcuts.js';
import { ToastHost } from '../features/undo/ToastHost.jsx';
import { useUndo } from '../features/undo/undo.js';
import { ConnectionStatus } from './ConnectionStatus.jsx';
import styles from './Shell.module.css';
import { Sidebar } from './Sidebar.jsx';
import { useUiStore } from './uiStore.js';

/** Rozvržení aplikace: postranní panel + obsah, toasty a globální dialogy a zkratky. */
export function Shell() {
  const t = useT();
  const undo = useUndo();
  const navigate = useNavigate();
  useShortcuts({
    // N5: „/“ otevře hledání (běžná zkratka webových aplikací).
    '[Shift]+/': () => {
      if (window.location.pathname === '/hledat') {
        /** @type {HTMLElement | null} */
        const input = document.querySelector('main input[type="search"]');
        input?.focus();
      } else navigate('/hledat');
    },
    p: () => useUiStore.getState().openNewProject(),
    '[Shift]+?': () => useUiStore.getState().openShortcuts(),
    '$mod+z': () => undo(),
  });

  return (
    <div className={styles.shell}>
      <a href="#main" className={styles.skip}>
        {t('app.skipToContent')}
      </a>
      <Sidebar />
      <div className={styles.content} id="main" tabIndex={-1}>
        <ConnectionStatus />
        <Outlet />
      </div>
      <ToastHost />
      <NewProjectDialog />
      <ShortcutsDialog />
      <TransferDialog />
    </div>
  );
}
