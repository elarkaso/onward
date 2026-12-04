import { Label, Radio, RadioGroup } from 'react-aria-components';
import { THEME_OPTIONS, useThemeStore } from './theme.js';
import styles from './ThemeSwitcher.module.css';

/**
 * Segmentový přepínač Systém / Světlé / Tmavé. Sémanticky je to skupina
 * přepínačů (`radiogroup`): šipky mění volbu, Tab skočí na další prvek.
 */
export function ThemeSwitcher() {
  const preference = useThemeStore((s) => s.preference);
  const setPreference = useThemeStore((s) => s.setPreference);
  return (
    <RadioGroup
      value={preference}
      onChange={setPreference}
      orientation="horizontal"
      className={styles.group}
    >
      <Label className={styles.label}>Vzhled</Label>
      <div className={styles.segments}>
        {THEME_OPTIONS.map((option) => (
          <Radio key={option.id} value={option.id} className={styles.segment}>
            {option.label}
          </Radio>
        ))}
      </div>
    </RadioGroup>
  );
}
