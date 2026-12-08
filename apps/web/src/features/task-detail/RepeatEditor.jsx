import { REPEAT_MAX_INTERVAL } from '@onward/domain';
import { useEffect, useId, useRef, useState } from 'react';
import { weekdayName } from '../../i18n/dates.js';
import { useLocale, useT } from '../../i18n/index.js';
import { repeatSummary } from '../../i18n/repeat.js';
import { cx } from '../../ui/cx.js';
import styles from './TaskDetail.module.css';

const UNITS = /** @type {const} */ (['day', 'week', 'month']);
const ISO_DAYS = [1, 2, 3, 4, 5, 6, 7];

/**
 * Pravidlo po změně jednotky: nové bez dnů a dne v měsíci (doplní je doména z termínu),
 * interval a „počítat od“ zůstanou, pokud jednotka interval unese.
 * @param {import('@onward/domain').Task['repeat']} current
 * @param {'day' | 'week' | 'month'} unit
 */
const ruleFor = (current, unit) => ({
  unit,
  interval: Math.min(current?.interval ?? 1, REPEAT_MAX_INTERVAL[unit]),
  from: current?.from ?? 'due',
});

/**
 * Pole „Interval“: „Každé [2] dny“. Hodnota se odešle při opuštění pole nebo Enterem (jako název
 * a poznámka); neplatná hodnota se vrátí na původní.
 */
function IntervalField({ repeat, onCommit }) {
  const t = useT();
  const everyId = useId();
  const unitId = useId();
  const [value, setValue] = useState(String(repeat.interval));
  const focused = useRef(false);
  const max = REPEAT_MAX_INTERVAL[repeat.unit];

  useEffect(() => {
    if (!focused.current) setValue(String(repeat.interval));
  }, [repeat.interval]);

  function commit() {
    focused.current = false;
    const next = Number(value);
    if (value.trim() !== '' && Number.isInteger(next) && next >= 1 && next <= max) {
      if (next !== repeat.interval) onCommit(next);
      else setValue(String(next));
    } else {
      setValue(String(repeat.interval));
    }
  }

  // Slovo i jednotka se skloňují podle hodnoty v poli („Každé 2 dny“, „Každých 5 dní“).
  const count = Number(value) >= 1 ? Number(value) : repeat.interval;
  return (
    <div className={styles.repeatRow}>
      <span id={everyId}>{t('repeat.interval.every', { count })}</span>
      <input
        type="number"
        className={styles.intervalInput}
        min={1}
        max={max}
        step={1}
        inputMode="numeric"
        aria-labelledby={`${everyId} ${unitId}`}
        value={value}
        onFocus={() => {
          focused.current = true;
        }}
        onChange={(event) => setValue(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            event.currentTarget.blur();
          } else if (event.key === 'Escape') {
            // Esc vrátí původní hodnotu (a nezavře detail).
            event.preventDefault();
            event.stopPropagation();
            focused.current = false;
            setValue(String(repeat.interval));
            event.currentTarget.blur();
          }
        }}
      />
      <span id={unitId}>{t(`repeat.interval.${repeat.unit}`, { count })}</span>
    </div>
  );
}

/**
 * F2: úprava pravidla opakování v detailu úkolu: žádné / denně / týdně / měsíčně, interval,
 * dny v týdnu a „počítat od termínu / od dokončení“. Změna odchází po jedné jako celé pravidlo
 * přes `onChange(repeat | null)`; přidání termínu bez termínu řeší volající.
 * Archivovaný (`readOnly`) úkol ukáže jen souhrn.
 *
 * @param {{ task: import('@onward/domain').Task, readOnly: boolean,
 *   onChange: (repeat: import('@onward/domain').Task['repeat']) => void }} props
 */
export function RepeatEditor({ task, readOnly, onChange }) {
  const t = useT();
  const locale = useLocale();
  const labelId = useId();
  const weekdaysId = useId();
  const fromId = useId();
  const repeat = task.repeat ?? null;
  const summary = repeat ? repeatSummary(repeat, locale, task.due) : t('repeat.none');

  if (readOnly) {
    return (
      <>
        <span>{t('repeat.label')}</span>
        <span className={styles.dueText}>{summary}</span>
      </>
    );
  }

  /** Dny týdne: poslední zapnutý den nejde vypnout (týdenní pravidlo bez dne nemá smysl). */
  function toggleDay(day) {
    const current = repeat?.weekdays ?? [];
    const weekdays = current.includes(day) ? current.filter((d) => d !== day) : [...current, day];
    if (weekdays.length === 0) return;
    onChange({ ...repeat, weekdays: weekdays.sort((a, b) => a - b) });
  }

  return (
    <>
      <span id={labelId}>{t('repeat.label')}</span>
      <div className={styles.repeat}>
        <div className={styles.seg} role="group" aria-labelledby={labelId}>
          <button type="button" aria-pressed={!repeat} onClick={() => repeat && onChange(null)}>
            {t('repeat.off')}
          </button>
          {UNITS.map((unit) => (
            <button
              key={unit}
              type="button"
              aria-pressed={repeat?.unit === unit}
              onClick={() => repeat?.unit !== unit && onChange(ruleFor(repeat, unit))}
            >
              {t(`repeat.unit.${unit}`)}
            </button>
          ))}
        </div>

        {repeat ? (
          <>
            <IntervalField
              key={repeat.unit}
              repeat={repeat}
              onCommit={(interval) => onChange({ ...repeat, interval })}
            />
            {repeat.unit === 'week' ? (
              <div className={styles.repeatGroup}>
                <span id={weekdaysId} className={styles.subLabel}>
                  {t('repeat.weekdays')}
                </span>
                <div className={styles.seg} role="group" aria-labelledby={weekdaysId}>
                  {ISO_DAYS.map((day) => (
                    <button
                      key={day}
                      type="button"
                      aria-pressed={repeat.weekdays?.includes(day) ?? false}
                      // Přístupné jméno začíná viditelným textem (WCAG 2.5.3): „Po, pondělí“.
                      aria-label={`${weekdayName(day, locale)}, ${weekdayName(day, locale, 'long')}`}
                      onClick={() => toggleDay(day)}
                    >
                      {weekdayName(day, locale)}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
            <div className={styles.repeatGroup}>
              <span id={fromId} className={styles.subLabel}>
                {t('repeat.from')}
              </span>
              <div className={styles.seg} role="group" aria-labelledby={fromId}>
                {
                  /** @type {const} */ (['due', 'done']).map((from) => (
                    <button
                      key={from}
                      type="button"
                      aria-pressed={repeat.from === from}
                      onClick={() => repeat.from !== from && onChange({ ...repeat, from })}
                    >
                      {t(`repeat.from.${from}`)}
                    </button>
                  ))
                }
              </div>
            </div>
          </>
        ) : null}

        <p className={cx(styles.dueText, styles.repeatSummary)} aria-live="polite">
          <span className="sr-only">{t('repeat.summaryLabel')}: </span>
          {summary}
        </p>
      </div>
    </>
  );
}
