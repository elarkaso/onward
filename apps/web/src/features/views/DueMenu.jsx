import { addDays } from '@onward/domain';
import { dueLabel } from '../../i18n/dates.js';
import { useLocale, useT } from '../../i18n/index.js';
import { ActionMenu, AnchoredMenu, ButtonMenu } from '../../ui/Menu.jsx';

/**
 * N20: nabídka rychlých termínů — Dnes, Zítra, Za týden, Bez termínu (vlastní datum je v detailu).
 * Bez `anchorRef` má vlastní tlačítko (řádek v přehledech). N26: s `anchorRef` je ovládaná
 * zvenčí a ukotvená na řádku (zkratka D v projektu). F4: `button` = textové tlačítko (lišta
 * hromadných akcí); `task.title` je pak popis výběru a `task.due` společný termín (nebo `undefined`).
 * @param {{ task: { title: string, due?: string | null }, today: string,
 *   onChange: (due: string | null, message: string) => void,
 *   anchorRef?: { current: HTMLElement | null }, open?: boolean, onClose?: () => void,
 *   button?: string }} props
 */
export function DueMenu({ task, today, onChange, anchorRef, open = false, onClose, button }) {
  const t = useT();
  const locale = useLocale();
  const label = t('views.due.menu', { title: task.title });
  const options = [
    { id: 'today', due: today, label: t('views.due.today') },
    { id: 'tomorrow', due: addDays(today, 1), label: t('views.due.tomorrow') },
    { id: 'week', due: addDays(today, 7), label: t('views.due.week') },
    { id: 'none', due: null, label: t('views.due.none'), separatorBefore: true },
  ];
  const items = options.map(({ id, due, label: itemLabel, separatorBefore }) => ({
    id,
    label: itemLabel,
    separatorBefore,
    // Stejný termín jako dnes by nic nezměnil: nabídka ho nezapomene vypnout.
    disabled: due === task.due,
    onAction: () =>
      onChange(
        due,
        due
          ? t('views.due.changed', { date: dueLabel(due, today, locale).text })
          : t('views.due.removed'),
      ),
  }));
  if (anchorRef) {
    return (
      <AnchoredMenu
        anchorRef={anchorRef}
        open={open}
        onClose={onClose ?? (() => {})}
        items={items}
        label={label}
      />
    );
  }
  if (button) return <ButtonMenu label={button} icon="cal" items={items} />;
  return <ActionMenu label={label} icon="cal" items={items} />;
}
