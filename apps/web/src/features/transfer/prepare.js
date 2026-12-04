import {
  DEFAULT_NAMES,
  DomainError,
  IMPORT_LIMITS,
  planFromCsv,
  planFromJson,
  summarizePlan,
} from '@onward/domain';

const invalid = (reason) => new DomainError('IMPORT_INVALID', reason, [{ reason }]);

/** Název souboru bez přípony → výchozí název importovaného projektu (CSV). */
export const baseName = (fileName, locale = 'cs') =>
  fileName.replace(/\.[^.]+$/, '').trim() || DEFAULT_NAMES[locale].importedProject;

/**
 * Přečte vybraný soubor a připraví import: tělo požadavku pro `POST /api/import`
 * a náhled (počty, upozornění). Rozbor dělá STEJNÁ doménová funkce jako server,
 * takže uživatel vidí výsledek dřív, než cokoli uloží.
 *
 * @param {File} file
 * @param {'cs' | 'en'} [locale] jazyk výchozích názvů (oddíl, „Bez názvu“); posílá se i serveru
 * @returns {Promise<{ format: 'json' | 'csv', body: any,
 *   counts: { projects: number, sections: number, tasks: number },
 *   warnings: Array<{ code: string, line?: number, value?: string }> }>}
 * @throws {DomainError} `IMPORT_INVALID` s důvodem v `issues[0].reason`
 */
export async function prepareImport(file, locale = 'cs') {
  const names = DEFAULT_NAMES[locale];
  if (file.size > IMPORT_LIMITS.bytes) throw invalid('TOO_LARGE_FILE');
  let text;
  try {
    text = await file.text();
  } catch {
    throw invalid('UNREADABLE');
  }
  const name = file.name.toLowerCase();
  const looksJson = name.endsWith('.json') || (!name.endsWith('.csv') && /^\s*[{[]/.test(text));

  if (looksJson) {
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      throw invalid('INVALID_JSON');
    }
    const { plan, warnings } = planFromJson(data, { names });
    return {
      format: 'json',
      body: { format: 'json', data, locale },
      counts: summarizePlan(plan),
      warnings,
    };
  }
  if (!name.endsWith('.csv') && !name.endsWith('.txt') && !name.endsWith('.tsv')) {
    throw invalid('UNSUPPORTED');
  }
  const projectName = baseName(file.name, locale);
  const { plan, warnings } = planFromCsv(text, { projectName, names });
  return {
    format: 'csv',
    body: { format: 'csv', name: projectName, content: text, locale },
    counts: summarizePlan(plan),
    warnings,
  };
}

/** Stáhne soubor z API (server pošle `Content-Disposition: attachment`, stránka zůstane). */
export function downloadFile(url) {
  const link = document.createElement('a');
  link.href = url;
  link.download = '';
  document.body.append(link);
  link.click();
  link.remove();
}
