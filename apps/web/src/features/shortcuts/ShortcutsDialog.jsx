/* eslint-disable jsx-a11y/no-autofocus -- fokus v dialogu a v přihlášení se řídí záměrně (D2: začíná na „Zrušit“) */
import { Switch } from 'react-aria-components';
import { useUiStore } from '../../app/uiStore.js';
import { AppDialog, DialogButtons } from '../../ui/Dialog.jsx';
import { Button } from '../../ui/Button.jsx';
import { ThemeSwitcher } from '../theme/ThemeSwitcher.jsx';
import { useShortcutSettings } from './settings.js';
import styles from './ShortcutsDialog.module.css';

export const SHORTCUT_ROWS = [
  [['N'], 'Nový úkol (do oddílu řádku s fokusem)'],
  [['P'], 'Nový projekt'],
  [['/'], 'Hledat v úkolech'],
  [['↑', '↓'], 'Pohyb po řádcích (také J / K)'],
  [['→', '←'], 'Rozbalit / sbalit úkol'],
  [['Mezerník'], 'Dokončit / znovu otevřít (také X)'],
  [['Enter'], 'Otevřít detail úkolu'],
  [['Esc'], 'Zavřít / zrušit'],
  [['Alt', '↑ / ↓'], 'Posunout úkol, oddíl nebo projekt'],
  [['Ctrl', ']'], 'Zanořit pod předchozí úkol'],
  [['Ctrl', '['], 'Vynořit o úroveň'],
  [['M'], 'Přesunout do…'],
  [['Del'], 'Smazat'],
  [['Ctrl', 'Z'], 'Zpět (poslední akce)'],
  [['?'], 'Tato nápověda'],
];

/** D4: vzhled (N1), přehled kláves a vypínač jednoklávesových zkratek. */
export function ShortcutsDialog() {
  const open = useUiStore((s) => s.shortcutsOpen);
  const close = useUiStore((s) => s.closeShortcuts);
  const singleKeys = useShortcutSettings((s) => s.singleKeys);
  const setSingleKeys = useShortcutSettings((s) => s.setSingleKeys);

  return (
    <AppDialog
      isOpen={open}
      onOpenChange={(next) => !next && close()}
      title="Vzhled a klávesové zkratky"
      icon="keyboard"
      width={520}
    >
      <ThemeSwitcher />
      <table className={styles.table}>
        <caption className="sr-only">Přehled klávesových zkratek</caption>
        <tbody>
          {SHORTCUT_ROWS.map(([keys, label]) => (
            <tr key={label}>
              <th scope="row">
                {keys.map((key, index) => (
                  <span key={key}>
                    {index > 0 ? ' + ' : ''}
                    <kbd>{key}</kbd>
                  </span>
                ))}
              </th>
              <td>{label}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <Switch isSelected={singleKeys} onChange={setSingleKeys} className={styles.switch}>
        <span className={styles.track} aria-hidden="true">
          <span className={styles.thumb} />
        </span>
        <span>Jednoklávesové zkratky: {singleKeys ? 'zapnuto' : 'vypnuto'}</span>
      </Switch>
      <p>
        Vypnutí se týká kláves N, P, M, X, J, K, / a ?. Zkratky s modifikátorem (Alt, Ctrl) fungují
        dál. Tento dialog otevřete i z nabídky projektu nebo tlačítkem „Vzhled a zkratky“ v
        navigaci.
      </p>
      <DialogButtons>
        <Button variant="secondary" onPress={close} autoFocus>
          Zavřít
        </Button>
      </DialogButtons>
    </AppDialog>
  );
}
