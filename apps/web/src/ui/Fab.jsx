import { Button as RacButton } from 'react-aria-components';
import { Icon } from './Icon.jsx';
import styles from './Fab.module.css';

/**
 * Plovoucí akce na mobilu (viditelná jen pod 768 px).
 * @param {{ label: string, onPress: () => void }} props
 */
export function Fab({ label, onPress }) {
  return (
    <RacButton className={styles.fab} aria-label={label} onPress={onPress}>
      <Icon name="plus" />
    </RacButton>
  );
}
