import { localDateString, parseQuickAdd } from '@onward/domain';
import { useMemo, useState } from 'react';
import { useToday } from '../../api/today.js';
import { useShortcutSettings } from '../shortcuts/settings.js';

/**
 * Rychlé zadání (N10) pro pole s názvem nového úkolu. Rozpoznává se jen při zapnutém nastavení
 * a dokud uživatel pro aktuální zadání nezvolil „Ponechat v názvu“.
 *
 * @param {string} value text v poli
 * @param {boolean} [enabled] pole smí rozpoznávat (u oddílů ne)
 * @returns {{ recognized: ReturnType<typeof parseQuickAdd> | null,
 *   resolve: (text: string) => { title: string, due: string | null, priority: string,
 *     repeat: import('@onward/domain').Task['repeat'], labels: string[] },
 *   track: (next: string) => void, keepInTitle: () => void, reset: () => void }}
 */
export function useQuickParse(value, enabled = true) {
  const setting = useShortcutSettings((s) => s.quickParse);
  const [dismissed, setDismissed] = useState(false);
  const active = enabled && setting && !dismissed;
  const today = useToday();

  const recognized = useMemo(() => {
    if (!active) return null;
    const result = parseQuickAdd(value, today);
    return result.tokens.length > 0 ? result : null;
  }, [active, value, today]);

  return {
    recognized,
    /** Výsledek pro odeslání; bez rozpoznávání je to surový název. */
    resolve(text) {
      if (!active) {
        return { title: text.trim(), due: null, priority: 'none', repeat: null, labels: [] };
      }
      const { title, due, priority, repeat, labels } = parseQuickAdd(text, localDateString());
      return { title: title.trim(), due, priority, repeat, labels };
    },
    /** Vyprázdněné pole začíná nové zadání → „Ponechat v názvu“ přestane platit. */
    track(next) {
      if (next.trim() === '') setDismissed(false);
    },
    keepInTitle: () => setDismissed(true),
    reset: () => setDismissed(false),
  };
}
