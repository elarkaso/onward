import { readFileSync } from 'node:fs';

/**
 * TS4: nové heslo nesmí být mezi nejčastějšími hesly z úniků (NIST SP 800-63B, 3.1.1.2).
 * Délku hlídá `newPasswordSchema` v doméně; tady jde o hesla, která jsou dost dlouhá,
 * ale útočník je zkusí jako první („password1“, „qwertyuiop“).
 *
 * Seznam: `100k-most-used-passwords-NCSC.txt` ze SecLists (UK NCSC, z Have I Been Pwned),
 * jen hesla od 8 znaků, malými písmeny, bez duplicit (~46 000). Porovnává se bez ohledu
 * na velikost písmen, takže neprojde ani „Password1“.
 */
const COMMON = new Set(
  readFileSync(new URL('./common-passwords.txt', import.meta.url), 'utf8').split('\n'),
);
COMMON.delete('');

/**
 * Je heslo běžné, nebo odvozené z e-mailu účtu (slova z kontextu služby, NIST)?
 * @param {string} password
 * @param {string} email
 */
export function isWeakPassword(password, email) {
  const candidate = password.toLowerCase();
  const local = email.toLowerCase().split('@')[0];
  return COMMON.has(candidate) || candidate === email.toLowerCase() || candidate === local;
}
