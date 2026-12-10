import { LABEL_LIMITS, normalizeLabel, sortLabels } from '@onward/domain';
import { useId, useState } from 'react';
import { Link } from 'react-router';
import { useLabels } from '../../api/queries.js';
import { useT } from '../../i18n/index.js';
import { IconButton } from '../../ui/Button.jsx';
import { Alert } from '../../ui/Dialog.jsx';
import { Icon } from '../../ui/Icon.jsx';
import styles from './TaskDetail.module.css';

/** Nejvýš tolik návrhů v nabídce pole (štítků účtu může být tisíc). */
const SUGGESTION_LIMIT = 200;

/** Chip štítku s odkazem na jeho pohled. */
function LabelLink({ name }) {
  const t = useT();
  return (
    <Link to={`/stitky/${encodeURIComponent(name)}`} className={styles.labelLink}>
      <Icon name="tag" />
      {name} <span className="sr-only">({t('labels.chip')})</span>
    </Link>
  );
}

/**
 * F3: štítky úkolu v detailu. Ukáže aktuální štítky (každý s tlačítkem „Odebrat“) a pole pro
 * přidání: Enter nebo čárka přidá platný text, neplatný zůstane v poli s hláškou.
 * Pole nabízí štítky účtu (`datalist`). Změna odchází jako celé nové pole `labels`
 * přes `onChange(labels)` (stejně jako opakování celé pravidlo); `[]` odebere všechny.
 * Archivovaný (`readOnly`) úkol ukáže jen štítky.
 *
 * @param {{ task: import('@onward/domain').Task, readOnly: boolean,
 *   onChange: (labels: string[]) => void }} props
 */
export function LabelEditor({ task, readOnly, onChange }) {
  const t = useT();
  const labelId = useId();
  const inputId = useId();
  const listId = useId();
  const errorId = useId();
  const [text, setText] = useState('');
  const [error, setError] = useState(/** @type {string | null} */ (null));
  const [wantSuggestions, setWantSuggestions] = useState(false);
  const { data: known = [] } = useLabels({ enabled: wantSuggestions });
  const labels = task.labels ?? [];
  const full = labels.length >= LABEL_LIMITS.perTask;

  if (readOnly) {
    return (
      <>
        <span>{t('labels.title')}</span>
        {labels.length ? (
          <ul className={styles.labelList}>
            {labels.map((name) => (
              <li key={name}>
                <LabelLink name={name} />
              </li>
            ))}
          </ul>
        ) : (
          <span className={styles.dueText}>{t('labels.none')}</span>
        )}
      </>
    );
  }

  /** Přidá štítky z textu (čárkou oddělené); neplatný kus zruší celé přidání s hláškou. */
  function commit(value) {
    const parts = value
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean);
    if (parts.length === 0) {
      setText('');
      setError(null);
      return;
    }
    const added = parts.map(normalizeLabel);
    if (added.some((label) => label === null)) {
      setText(value);
      setError(t('labels.error.invalid', { max: LABEL_LIMITS.length }));
      return;
    }
    const next = sortLabels([...labels, ...added]);
    if (next.length > LABEL_LIMITS.perTask) {
      setText(value);
      setError(t('labels.error.limit', { max: LABEL_LIMITS.perTask }));
      return;
    }
    setText('');
    setError(null);
    if (next.length !== labels.length) onChange(next);
  }

  const suggestions = known.filter(({ name }) => !labels.includes(name)).slice(0, SUGGESTION_LIMIT);

  return (
    <>
      <span id={labelId}>{t('labels.title')}</span>
      <div className={styles.labelEditor}>
        {labels.length ? (
          <ul className={styles.labelList} aria-labelledby={labelId}>
            {labels.map((name) => (
              <li key={name} className={styles.labelItem}>
                <LabelLink name={name} />
                <IconButton
                  label={t('labels.remove', { name })}
                  icon="x"
                  size="sm"
                  onPress={() => onChange(labels.filter((label) => label !== name))}
                />
              </li>
            ))}
          </ul>
        ) : null}
        {full ? (
          <p className={styles.dueText}>{t('labels.full', { max: LABEL_LIMITS.perTask })}</p>
        ) : (
          <>
            <input
              id={inputId}
              className={styles.labelInput}
              value={text}
              list={listId}
              maxLength={LABEL_LIMITS.length * LABEL_LIMITS.perTask}
              autoComplete="off"
              placeholder={t('labels.addPlaceholder')}
              aria-label={t('labels.add')}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? errorId : undefined}
              onFocus={() => setWantSuggestions(true)}
              onChange={(event) => {
                const value = event.target.value;
                setError(null);
                // Vložený text s čárkami se přidá hned, ručně psaná čárka ho přidá v onKeyDown.
                if (value.includes(',')) commit(value);
                else setText(value);
              }}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing) return;
                if (event.key === 'Enter') {
                  event.preventDefault();
                  commit(text);
                } else if (event.key === 'Escape' && (text || error)) {
                  // Esc nejdřív vyčistí pole, teprve potom zavře detail.
                  event.preventDefault();
                  event.stopPropagation();
                  setText('');
                  setError(null);
                }
              }}
            />
            <datalist id={listId}>
              {suggestions.map(({ name }) => (
                <option key={name} value={name} />
              ))}
            </datalist>
          </>
        )}
        {error ? <Alert id={errorId}>{error}</Alert> : null}
      </div>
    </>
  );
}
