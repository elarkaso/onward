import { Label, Radio, RadioGroup } from 'react-aria-components';
import { LOCALES, useLocaleStore, useT } from '../../i18n/index.js';
import styles from '../theme/ThemeSwitcher.module.css';

/** Možnosti: „Podle systému“ a jazyky; názvy jazyků jsou v katalogu stejné v obou jazycích. */
const OPTIONS = ['system', ...LOCALES];

/**
 * N8: segmentový přepínač jazyka Podle systému / Čeština / English. Stejný vzor a vzhled
 * jako `ThemeSwitcher` (`radiogroup`). Popisek je dvojjazyčný, aby ho našel i ten, kdo
 * aktuální jazyk nečte.
 */
export function LanguageSwitcher() {
  const t = useT();
  const preference = useLocaleStore((s) => s.preference);
  const setPreference = useLocaleStore((s) => s.setPreference);
  return (
    <RadioGroup
      value={preference}
      onChange={setPreference}
      orientation="horizontal"
      className={styles.group}
    >
      <Label className={styles.label}>{t('language.label')}</Label>
      <div className={styles.segments}>
        {OPTIONS.map((id) => (
          <Radio key={id} value={id} className={styles.segment}>
            {t(`language.${id}`)}
          </Radio>
        ))}
      </div>
    </RadioGroup>
  );
}
