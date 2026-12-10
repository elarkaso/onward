/* eslint-disable jsx-a11y/no-autofocus -- fokus v dialogu a v přihlášení se řídí záměrně (D2: začíná na „Zrušit“) */
import { useId } from 'react';
import { Switch } from 'react-aria-components';
import { useUiStore } from '../../app/uiStore.js';
import { useT } from '../../i18n/index.js';
import { AppDialog, DialogButtons } from '../../ui/Dialog.jsx';
import { Button } from '../../ui/Button.jsx';
import { LanguageSwitcher } from '../language/LanguageSwitcher.jsx';
import { ThemeSwitcher } from '../theme/ThemeSwitcher.jsx';
import { useShortcutSettings } from './settings.js';
import styles from './ShortcutsDialog.module.css';

/** Klávesa s názvem v katalogu (ostatní se zobrazí tak, jak jsou). */
const SPACE = { t: 'shortcuts.key.space' };

/** @type {[keys: Array<string | { t: string }>, label: string][]} */
export const SHORTCUT_ROWS = [
  [['N'], 'shortcuts.row.newTask'],
  [['P'], 'shortcuts.row.newProject'],
  [['/'], 'shortcuts.row.search'],
  [['↑', '↓'], 'shortcuts.row.move'],
  [['→', '←'], 'shortcuts.row.expand'],
  [[SPACE], 'shortcuts.row.complete'],
  [['Enter'], 'shortcuts.row.open'],
  [['F2'], 'shortcuts.row.rename'],
  [['1 / 2 / 3'], 'shortcuts.row.priority'],
  [['0'], 'shortcuts.row.priorityNone'],
  [['D'], 'shortcuts.row.due'],
  [['Esc'], 'shortcuts.row.close'],
  [['Alt', '↑ / ↓'], 'shortcuts.row.reorder'],
  [['←', '→'], 'shortcuts.row.columns'],
  [['Alt', '← / →'], 'shortcuts.row.shiftColumn'],
  [['Ctrl', ']'], 'shortcuts.row.indent'],
  [['Ctrl', '['], 'shortcuts.row.outdent'],
  [['M'], 'shortcuts.row.moveTo'],
  [['Del'], 'shortcuts.row.delete'],
  [['Shift', '↑ / ↓'], 'shortcuts.row.selectRange'],
  [['Shift', SPACE], 'shortcuts.row.selectToggle'],
  [['Ctrl', 'A'], 'shortcuts.row.selectAll'],
  [['Ctrl', 'Z'], 'shortcuts.row.undo'],
  [['Ctrl', 'K'], 'shortcuts.row.palette'],
  [['?'], 'shortcuts.row.help'],
];

/** D4: vzhled (N1), jazyk (N8), přehled kláves a vypínač jednoklávesových zkratek. */
export function ShortcutsDialog() {
  const t = useT();
  const open = useUiStore((s) => s.shortcutsOpen);
  const close = useUiStore((s) => s.closeShortcuts);
  const singleKeys = useShortcutSettings((s) => s.singleKeys);
  const setSingleKeys = useShortcutSettings((s) => s.setSingleKeys);
  const quickParse = useShortcutSettings((s) => s.quickParse);
  const setQuickParse = useShortcutSettings((s) => s.setQuickParse);
  const quickHintId = useId();

  return (
    <AppDialog
      isOpen={open}
      onOpenChange={(next) => !next && close()}
      title={t('shortcuts.title')}
      icon="keyboard"
      width={520}
    >
      <ThemeSwitcher />
      <LanguageSwitcher />
      <table className={styles.table}>
        <caption className="sr-only">{t('shortcuts.caption')}</caption>
        <tbody>
          {SHORTCUT_ROWS.map(([keys, label]) => (
            <tr key={label}>
              <th scope="row">
                {keys.map((key, index) => (
                  <span key={typeof key === 'string' ? key : key.t}>
                    {index > 0 ? ' + ' : ''}
                    <kbd>{typeof key === 'string' ? key : t(key.t)}</kbd>
                  </span>
                ))}
              </th>
              <td>{t(label)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <Switch isSelected={singleKeys} onChange={setSingleKeys} className={styles.switch}>
        <span className={styles.track} aria-hidden="true">
          <span className={styles.thumb} />
        </span>
        <span>{t(singleKeys ? 'shortcuts.singleKeysOn' : 'shortcuts.singleKeysOff')}</span>
      </Switch>
      <div>
        <Switch
          isSelected={quickParse}
          onChange={setQuickParse}
          className={styles.switch}
          aria-describedby={quickHintId}
        >
          <span className={styles.track} aria-hidden="true">
            <span className={styles.thumb} />
          </span>
          <span>{t('quickAdd.setting')}</span>
        </Switch>
        <p id={quickHintId} className={styles.switchHint}>
          {t('quickAdd.settingExample')}
        </p>
      </div>
      <p>{t('shortcuts.note', { button: t('sidebar.appearance') })}</p>
      <DialogButtons>
        <Button variant="secondary" onPress={close} autoFocus>
          {t('ui.close')}
        </Button>
      </DialogButtons>
    </AppDialog>
  );
}
