#!/usr/bin/env node
/**
 * Převod design tokenů (W3C DTCG JSON) na CSS proměnné + kontrola kontrastu.
 *
 *   tokens/primitives.json, tokens/base.json  → :root { --red-600: …; --space-4: …; }
 *   tokens/themes/*.json                      → [data-theme="…"] { --color-primary: var(--red-600); }
 *   tokens/contrast-pairs.json                → každé téma musí splnit všechny páry, jinak skript skončí chybou
 *
 * Pojmenování (vize 7.1): `kategorie.role.varianta` → `--kategorie-role-varianta`,
 * varianta `default` se vynechává. Primitivní barvy ztrácí prefix `color.` (`--red-600`).
 */
import { readFile, readdir, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tokensDir = path.join(root, 'tokens');
const outFile = path.join(root, 'apps/web/src/styles/tokens.css');

const readJson = async (file) => JSON.parse(await readFile(file, 'utf8'));

/** Projde strom tokenů a vrátí [cesta, token] pro každý list s `$value`. */
function* walk(node, trail = []) {
  for (const [key, value] of Object.entries(node)) {
    if (key.startsWith('$') || typeof value !== 'object' || value === null) continue;
    if ('$value' in value) yield [[...trail, key], value];
    else yield* walk(value, [...trail, key]);
  }
}

const kebab = (s) => s.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

/** Cesta tokenu → název CSS proměnné. */
function cssName(trail, { primitive }) {
  let parts = trail.filter((p) => p !== 'default').map(kebab);
  if (primitive && parts[0] === 'color') parts = parts.slice(1);
  if (parts[0] === 'font' && parts[1] === 'family') parts = ['font', ...parts.slice(2)];
  if (parts[0] === 'font' && parts[1] === 'line-height') parts = parts.slice(1);
  return `--${parts.join('-')}`;
}

/** Hodnota tokenu → CSS. Reference `{color.red.600}` se mění na `var(--red-600)`. */
function cssValue(token, refName) {
  const v = token.$value;
  if (Array.isArray(v) && token.$type === 'fontFamily') {
    return v.map((f) => (/\s/.test(f) ? `"${f}"` : f)).join(', ');
  }
  if (Array.isArray(v) && token.$type === 'cubicBezier') return `cubic-bezier(${v.join(', ')})`;
  return String(v).replace(/\{([^}]+)\}/g, (_, ref) => `var(${refName(ref)})`);
}

// ---------- kontrast (WCAG 2.2) ----------

function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const lin = (c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrast(a, b) {
  const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
}

// ---------- sestavení ----------

const primitives = await readJson(path.join(tokensDir, 'primitives.json'));
const base = await readJson(path.join(tokensDir, 'base.json'));
const pairs = (await readJson(path.join(tokensDir, 'contrast-pairs.json'))).pairs;

/** Hex hodnoty primitivních barev podle cesty („color.red.600“). */
const primitiveHex = new Map();
const rootLines = [];
for (const [trail, token] of walk(primitives)) {
  primitiveHex.set(trail.join('.'), token.$value);
  rootLines.push(`  ${cssName(trail, { primitive: true })}: ${token.$value};`);
}
const primitiveRef = (ref) => cssName(ref.split('.'), { primitive: true });
for (const [trail, token] of walk(base)) {
  rootLines.push(`  ${cssName(trail, { primitive: false })}: ${cssValue(token, primitiveRef)};`);
}

const themeFiles = (await readdir(path.join(tokensDir, 'themes'))).filter((f) =>
  f.endsWith('.json'),
);
const themeBlocks = [];
const failures = [];

for (const file of themeFiles.sort()) {
  const theme = await readJson(path.join(tokensDir, 'themes', file));
  const meta = theme.$extensions['onward.theme'];
  const lines = [`  color-scheme: ${meta.mode};`];
  /** Rozlišené barvy tématu podle CSS názvu (pro kontrolu kontrastu). */
  const resolved = new Map();

  for (const [trail, token] of walk(theme)) {
    const name = cssName(trail, { primitive: false });
    lines.push(`  ${name}: ${cssValue(token, primitiveRef)};`);
    const ref = /^\{([^}]+)\}$/.exec(String(token.$value))?.[1];
    if (token.$type === 'color' && ref) resolved.set(name.slice(2), primitiveHex.get(ref));
  }

  for (const pair of pairs) {
    const fg = resolved.get(pair.fg);
    const bg = resolved.get(pair.bg);
    if (!fg || !bg) {
      failures.push(`${meta.id}: chybí token ${!fg ? pair.fg : pair.bg} (${pair.popis})`);
      continue;
    }
    const ratio = contrast(fg.slice(0, 7), bg.slice(0, 7));
    if (ratio + 1e-9 < pair.min) {
      failures.push(`${meta.id}: ${pair.popis} ${ratio.toFixed(2)} < ${pair.min}`);
    }
  }
  themeBlocks.push(`/* ${meta.name} */\n[data-theme="${meta.id}"] {\n${lines.join('\n')}\n}`);
}

if (failures.length) {
  console.error('Kontrast tokenů nesplňuje contrast-pairs.json:\n  ' + failures.join('\n  '));
  process.exit(1);
}

const css = `/* GENEROVÁNO skriptem scripts/build-tokens.js z tokens/*.json — neupravovat ručně. */

/* Vrstva 1 a netbarevné tokeny: komponenty primitivní barvy NEPOUŽÍVAJÍ přímo. */
:root {
${rootLines.join('\n')}
}

/* Vrstva 2: sémantické tokeny podle tématu. */
${themeBlocks.join('\n\n')}
`;

await mkdir(path.dirname(outFile), { recursive: true });
await writeFile(outFile, css);
console.log(
  `tokens.css: ${themeFiles.length} témata, ${pairs.length} kontrastních párů v každém ✔`,
);
