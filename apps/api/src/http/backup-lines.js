import { DomainError } from '@onward/domain';

// Jeden úkol včetně poznámky do 20 000 znaků se vejde i s JSON escapováním.
const LINE_LIMIT = 256 * 1024;
const invalid = (reason) => new DomainError('IMPORT_INVALID', reason, [{ reason }]);

/** @param {import('node:stream').Readable} input */
export async function* readBackupLines(input, limit = Infinity) {
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const parts = [];
  let length = 0;
  let total = 0;
  const parse = () => {
    try {
      return JSON.parse(
        decoder.decode(parts.length === 1 ? parts[0] : Buffer.concat(parts, length)),
      );
    } catch {
      throw invalid('INVALID_JSON');
    }
  };
  // Při odmítnutí hlaviček nebo řádku nezničit socket dřív, než Fastify odpoví.
  for await (const chunk of input.iterator({ destroyOnReturn: false })) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += bytes.length;
    if (total > limit) throw invalid('BACKUP_TOO_LARGE');
    for (let start = 0; start < bytes.length;) {
      const newline = bytes.indexOf(10, start);
      const end = newline === -1 ? bytes.length : newline;
      length += end - start;
      if (length > LINE_LIMIT) throw invalid('BACKUP_TOO_LARGE');
      if (end > start) parts.push(bytes.subarray(start, end));
      if (newline === -1) break;
      yield parse();
      parts.length = 0;
      length = 0;
      start = end + 1;
    }
  }
  if (length) yield parse();
}
