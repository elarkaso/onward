import { useToday } from '../../api/today.js';
import { dueLabel } from '../../i18n/dates.js';
import { useLocale, useT } from '../../i18n/index.js';
import { repeatSummary } from '../../i18n/repeat.js';
import { Badge } from '../../ui/Badge.jsx';
import { Icon } from '../../ui/Icon.jsx';
import styles from './QuickParseHint.module.css';

const BANGS = { low: '!', medium: '!!', high: '!!!' };

/**
 * Nápověda pod polem názvu: co se z textu rozpozná („Rozpoznáno: Zítra · !! Střední“) a tlačítko
 * „Ponechat v názvu“. Kontejner je stále v DOM (viditelný jen při rozpoznání), aby šlo o živý region
 * (`polite`): čtečka oznámí jen změnu rozpoznaného výsledku, ne každý stisk klávesy.
 *
 * @param {{ id: string, result: { due: string | null, priority: string,
 *   repeat?: import('@onward/domain').Task['repeat'], labels?: string[] } | null,
 *   onKeep: () => void, className?: string }} props
 */
export function QuickParseHint({ id, result, onKeep, className }) {
  const t = useT();
  const locale = useLocale();
  const today = useToday();
  const due = result?.due ? dueLabel(result.due, today, locale) : null;
  const repeat = result?.repeat ? repeatSummary(result.repeat, locale, result.due) : null;
  const priority = result && result.priority !== 'none' ? result.priority : null;
  const labels = result?.labels ?? [];

  return (
    <div id={id} className={className} aria-live="polite">
      {result ? (
        <div className={styles.hint}>
          <span>{t('quickAdd.recognized')}</span>
          {due ? (
            <Badge>
              <Icon name="cal" />
              {due.text}
            </Badge>
          ) : null}
          {repeat ? (
            <Badge>
              <Icon name="repeat" />
              {repeat}
            </Badge>
          ) : null}
          {labels.map((label) => (
            <Badge key={label}>
              <Icon name="tag" />
              {label} <span className="sr-only">({t('labels.chip')})</span>
            </Badge>
          ))}
          {priority ? (
            <Badge tone={priority}>
              <span aria-hidden="true">{BANGS[priority]}</span>
              {t(`priority.${priority}`)}
            </Badge>
          ) : null}
          <button type="button" className={styles.keep} onClick={onKeep}>
            {t('quickAdd.keep')}
          </button>
        </div>
      ) : null}
    </div>
  );
}
