#!/usr/bin/env node
/**
 * Vytvoří chybějící soubory v `secrets/` (Docker secrets, práva 0600). Existující nepřepíše.
 *
 *   npm run secrets                              doplní, co chybí
 *   npm run secrets -- --rotate-session-key      nový klíč cookie; dosavadní zůstane druhý
 *                                                (platné cookie se dál přijmou, soubor má 64 B)
 *   npm run secrets -- --drop-previous-session-key
 *                                                ponechá jen první (aktuální) klíč
 *
 * session_key       klíč(e) šifrované session cookie, každý 32 B; první je aktuální (TS7)
 * mongo_root_password, mongo_api_password, mongo_backup_password
 *                   hesla uživatelů MongoDB root / onward / backup (TS8), 64 hex znaků
 *
 * Hesla `onward` a `backup` se při restartu `mongo` srovnají s databází; heslo `root` se po
 * prvním startu mění jen ručně (`db.changeUserPassword`) a pak i souborem.
 */
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';

const KEY_LENGTH = 32;
const dir = new URL('../secrets/', import.meta.url);
const file = (name) => new URL(name, dir);
const flags = new Set(process.argv.slice(2));

const known = ['--rotate-session-key', '--drop-previous-session-key'];
const unknown = [...flags].filter((flag) => !known.includes(flag));
if (unknown.length > 0 || flags.size > 1) {
  console.error(`Použití: npm run secrets [-- ${known.join(' | ')}]`);
  process.exit(2);
}

/** Zapíše soubor tak, aby nikdy nebyl čitelný pro ostatní (ani na okamžik). */
async function write(name, content) {
  await writeFile(file(name), content, { mode: 0o600 });
  await chmod(file(name), 0o600); // `mode` se u přepisu existujícího souboru nepoužije
}

// TS45: složka secrets/ jen pro vlastníka. Kontejnery bez capabilities (cap_drop ALL) čtou soubory
// jen jako jejich vlastník, ostatní uživatelé hostitele je číst nemají.
await mkdir(dir, { recursive: true, mode: 0o700 });
await chmod(dir, 0o700);

if (flags.has('--rotate-session-key')) {
  const current = await readFile(file('session_key')).catch(() => Buffer.alloc(0));
  if (current.length === 0 || current.length % KEY_LENGTH !== 0) {
    console.error('secrets/session_key chybí nebo nemá násobek 32 B; není co rotovat');
    process.exit(1);
  }
  // Nový klíč první, dosavadní první druhý; starší klíče se zahodí.
  await write(
    'session_key',
    Buffer.concat([randomBytes(KEY_LENGTH), current.subarray(0, KEY_LENGTH)]),
  );
  console.log(
    'secrets/session_key: nový klíč, předchozí ponechán (po vypršení cookie: --drop-previous-session-key)',
  );
} else if (flags.has('--drop-previous-session-key')) {
  const current = await readFile(file('session_key')).catch(() => Buffer.alloc(0));
  if (current.length < KEY_LENGTH || current.length % KEY_LENGTH !== 0) {
    console.error('secrets/session_key chybí nebo nemá násobek 32 B');
    process.exit(1);
  }
  await write('session_key', current.subarray(0, KEY_LENGTH));
  console.log('secrets/session_key: ponechán jen aktuální klíč');
}

const missing = {
  session_key: () => randomBytes(KEY_LENGTH),
  mongo_root_password: () => randomBytes(32).toString('hex'),
  mongo_api_password: () => randomBytes(32).toString('hex'),
  mongo_backup_password: () => randomBytes(32).toString('hex'),
};
for (const [name, generate] of Object.entries(missing)) {
  if (existsSync(file(name))) continue;
  await write(name, generate());
  console.log(`secrets/${name} vytvořen`);
}
// Dříve vytvořené soubory (i starším skriptem nebo ručně) nesmí být čitelné pro ostatní.
for (const name of Object.keys(missing)) {
  await chmod(file(name), 0o600);
}
