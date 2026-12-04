import { IconButton } from '../ui/Button.jsx';
import styles from './SidebarToggle.module.css';
import { useUiStore } from './uiStore.js';

/** Hamburger pro výsuvný postranní panel (viditelný jen pod 1200 px). */
export function SidebarToggle() {
  const setOpen = useUiStore((s) => s.setSidebarOpen);
  return (
    <IconButton
      label="Otevřít navigaci"
      icon="menu"
      className={styles.toggle}
      onPress={() => setOpen(true)}
    />
  );
}
