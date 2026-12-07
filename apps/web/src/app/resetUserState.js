import { useUndoStore } from '../features/undo/store.js';
import { useViewPrefsStore } from '../features/project/viewPrefs.js';
import { useViewStore } from '../features/project/viewStore.js';
import { resetRejected } from './rejectedCommands.js';
import { useUiStore } from './uiStore.js';

/**
 * TS51: jediné místo, které vynuluje stav rozhraní patřící přihlášenému uživateli. Volá se při
 * výslovném odhlášení, smazání účtu, 401 / `SESSION_REVOKED` a když jiná karta změní účet
 * zařízení; jiný účet pak nesmí vidět toast („Zpět“ s názvem cizí položky), `lastOpId` pro
 * Ctrl+Z, rozbalené úkoly, otevřené dialogy ani seznam odmítnutých změn.
 *
 * Maže se (data uživatele):
 * - `useUndoStore`: toast a `lastOpId`;
 * - `useViewStore`: rozbalené úkoly, řádek přidání (id úkolů a oddílů);
 * - `useUiStore`: příznaky dialogů a postranního panelu (kromě `sessionRevoked`, viz níže);
 * - `useViewPrefsStore`: řazení a „Skrýt dokončené“ podle id projektů (id cizích projektů);
 * - seznam odmítnutých změn (TS55), v paměti i v zařízení.
 *
 * Zůstává (nastavení zařízení, ne data uživatele): motiv (`useThemeStore`), jazyk
 * (`useLocaleStore`), zkratky (`useShortcutSettings`) a rozsah „Nadcházejících“
 * (`useUpcomingRangeStore`); přihlašovací obrazovka je musí dodržet i bez uživatele.
 * `sessionRevoked` také zůstává: nastavuje se těsně před smazáním stavu a patří obrazovce
 * přihlášení, kterou maže až `finishSignIn`.
 *
 * Nový stav v paměti nebo v zařízení, který patří uživateli, se musí mazat tady.
 *
 * @param {{ device?: boolean }} [options] `device: false` = jen paměť této karty (zařízení už
 *   smazala jiná karta; viz `resetRejected`)
 * @returns {Promise<void>} splní se po smazání dat v zařízení; paměť je vynulovaná okamžitě
 */
export function resetUserState({ device = true } = {}) {
  useUndoStore.setState({ toast: null, lastOpId: null });
  useViewStore.setState(useViewStore.getInitialState(), true);
  const { sessionRevoked: _kept, ...ui } = useUiStore.getInitialState();
  useUiStore.setState(ui);
  useViewPrefsStore.setState({ byProject: {} });
  return resetRejected({ device });
}
