import { Button, Menu, MenuItem, MenuTrigger, Popover } from 'react-aria-components';
import { useT } from '../../i18n/index.js';
import { Icon } from '../../ui/Icon.jsx';
import menuStyles from '../../ui/Menu.module.css';
import { cx } from '../../ui/cx.js';
import styles from './ProjectPage.module.css';

/**
 * N19: přepínač oddílů nástěnky na mobilu. Jeden řádek (název aktuálního oddílu, pozice, ▾)
 * místo řady záložek; klepnutí otevře nabídku všech oddílů s počtem otevřených úkolů
 * (`menuitemradio`), sbalené oddíly jsou ztlumené a popsané slovem. Výběr jen říká, který sloupec
 * zobrazit; aktuální oddíl určuje posun nástěnky (viz `ProjectBoard`).
 *
 * @param {{ sections: { _id: string, name: string, collapsed?: boolean }[],
 *   counts: Map<string, { count: number, label: string }>,
 *   current: number, onSelect: (index: number) => void }} props
 */
export function BoardSectionPicker({ sections, counts, current, onSelect }) {
  const t = useT();
  const active = sections[current] ?? sections[0];
  const position = t('board.position', { current: current + 1, total: sections.length });

  return (
    <MenuTrigger>
      <Button
        className={styles.boardPicker}
        aria-label={t('board.picker', { name: active.name, position })}
      >
        <span className={styles.boardPickerName}>{active.name}</span>{' '}
        <span className={styles.boardPickerPosition} aria-hidden="true">
          {position}
        </span>
        <Icon name="chev-d" />
      </Button>
      <Popover placement="bottom start" className={menuStyles.popover}>
        <Menu
          className={menuStyles.menu}
          aria-label={t('board.tabs')}
          selectionMode="single"
          disallowEmptySelection
          selectedKeys={[active._id]}
          onAction={(id) => onSelect(sections.findIndex((section) => section._id === id))}
        >
          {sections.map((section) => (
            <MenuItem
              key={section._id}
              id={section._id}
              textValue={section.name}
              className={cx(
                menuStyles.item,
                styles.boardOption,
                section.collapsed && styles.boardOptionCollapsed,
              )}
            >
              <span className={styles.boardOptionName}>{section.name}</span>{' '}
              {section.collapsed ? (
                <>
                  <span className={styles.boardOptionState}>{t('board.collapsed')}</span>{' '}
                </>
              ) : null}
              <span className={styles.boardOptionCount} aria-hidden="true">
                {counts.get(section._id)?.count}
              </span>{' '}
              <span className="sr-only">{counts.get(section._id)?.label}</span>
            </MenuItem>
          ))}
        </Menu>
      </Popover>
    </MenuTrigger>
  );
}
