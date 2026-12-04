#!/usr/bin/env node
/** Vytvoří 32bajtový klíč pro šifrovanou session cookie (`secrets/session_key`). */
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';

const file = new URL('../secrets/session_key', import.meta.url);
if (existsSync(file) && !process.argv.includes('--force')) {
  console.log('secrets/session_key už existuje (přepsat: --force)');
} else {
  await mkdir(new URL('../secrets/', import.meta.url), { recursive: true });
  await writeFile(file, randomBytes(32), { mode: 0o600 });
  console.log('secrets/session_key vytvořen');
}
