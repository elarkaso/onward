import { PRIORITIES } from '@onward/domain';
import { Toolbar } from 'react-aria-components';
import { count } from '../../format.js';
import { useT } from '../../i18n/index.js';
import { Button } from '../../ui/Button.jsx';
import { ButtonMenu } from '../../ui/Menu.jsx';
import { DueMenu } from '../views/DueMenu.jsx';
import styles from './SelectionBar.module.css';
import { useSelectionStore } from './selection.js';
import { useBulkActions } from './useBulkActions.js';

/** Priority v nabídce od nejvyšší. */
const PRIORITY_ORDER = [...PRIORITIES].reverse();

/**
 * F4: lišta hromadných akcí nad vybranými úkoly (počet, Dokončit, Termín, Priorita, Přesunout,
 * Smazat, Vybrat vše, Zrušit výběr). Je vidět, jakmile je něco vybráno nebo běží režim výběru
 * (dotyk). Tlačítka tvoří `toolbar` (jedna zastávka Tab, šipky mezi tlačítky).
 *
 * @param {{ state: import('@onward/domain').ProjectState, order: string[], today: string,
 *   onMove: (ids: string[]) => void, onDone: () => void }} props
 *   `order` = viditelné řádky v pořadí seznamu; `onDone` vrátí fokus do seznamu, když lišta
 *   po akci zmizí.
 */
export function SelectionBar({ state, order, today, onMove, onDone }) {
  const t = useT();
  const bulk = useBulkActions();
  const ids = useSelectionStore((s) => s.ids);
  const selecting = useSelectionStore((s) => s.selecting);
  if (ids.size === 0 && !selecting) return null;

  const { clear, selectAll } = useSelectionStore.getState();
  const selected = order.filter((id) => ids.has(id));
  const tasks = selected.map((id) => state.tasks.get(id)).filter(Boolean);
  const n = selected.length;
  const label = count('tasks', n);
  const dues = new Set(tasks.map((task) => task.due));
  const commonDue = dues.size === 1 ? tasks[0].due : undefined;
  const finish = (action) => () => {
    action();
    onDone();
  };

  return (
    <section className={styles.bar} aria-label={t('bulk.region')}>
      <p className={styles.count}>{n ? t('bulk.selected', { tasks: label }) : t('bulk.hint')}</p>
      <Toolbar aria-label={t('bulk.actions')} className={styles.actions}>
        {n ? (
          <>
            <Button
              icon="check"
              isDisabled={tasks.every((task) => task.done)}
              onPress={finish(() => bulk.complete(selected))}
            >
              {t('bulk.complete')}
            </Button>
            <DueMenu
              button={t('bulk.due')}
              task={{ title: label, due: commonDue }}
              today={today}
              onChange={(due, message) => bulk.setDue(selected, due, message)}
            />
            <ButtonMenu
              label={t('bulk.priority')}
              items={PRIORITY_ORDER.map((priority) => ({
                id: priority,
                label: t(`priority.${priority}`),
                separatorBefore: priority === 'none',
                disabled: tasks.every((task) => task.priority === priority),
                onAction: () => bulk.setPriority(selected, priority),
              }))}
            />
            <Button icon="move" onPress={() => onMove(selected)}>
              {t('bulk.move')}
            </Button>
            <Button icon="trash" variant="danger" onPress={finish(() => bulk.remove(selected))}>
              {t('bulk.delete')}
            </Button>
          </>
        ) : null}
        {n < order.length ? (
          <Button variant="ghost" onPress={() => selectAll(order)}>
            {t('bulk.selectAll')}
          </Button>
        ) : null}
        <Button icon="x" variant="ghost" onPress={finish(clear)}>
          {t('bulk.cancel')}
        </Button>
      </Toolbar>
    </section>
  );
}
