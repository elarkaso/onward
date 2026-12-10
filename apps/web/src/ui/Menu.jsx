/* eslint-disable jsx-a11y/no-autofocus -- fokus v dialogu a v přihlášení se řídí záměrně (D2: začíná na „Zrušit“) */
import { Menu, MenuItem, MenuTrigger, Popover, Separator, Text } from 'react-aria-components';
import { Button, IconButton } from './Button.jsx';
import styles from './Menu.module.css';
import { cx } from './cx.js';
import { Icon } from './Icon.jsx';

/**
 * @typedef {{ id: string, label: string, icon?: string, danger?: boolean, disabled?: boolean,
 *   description?: string, separatorBefore?: boolean, onAction: () => void }} MenuEntry
 */

/**
 * @param {{ items: MenuEntry[], label: string, autoFocus?: boolean | 'first' | 'last',
 *   onClose?: () => void }} props
 *   `onClose`: zavření po výběru položky mimo `MenuTrigger` (ten ho dodá sám).
 */
function MenuList({ items, label, autoFocus, onClose }) {
  const visible = items.filter(Boolean);
  return (
    <Menu
      className={styles.menu}
      aria-label={label}
      autoFocus={autoFocus}
      onClose={onClose}
      onAction={(id) => visible.find((item) => item.id === id)?.onAction()}
    >
      {visible.flatMap((item) => {
        const entry = (
          <MenuItem
            key={item.id}
            id={item.id}
            textValue={item.label}
            isDisabled={item.disabled}
            className={cx(styles.item, item.danger && styles.danger)}
          >
            {item.icon ? <Icon name={item.icon} /> : null}
            <span className={styles.text}>
              <Text slot="label">{item.label}</Text>
              {item.description ? (
                <Text slot="description" className={styles.description}>
                  {item.description}
                </Text>
              ) : null}
            </span>
          </MenuItem>
        );
        return item.separatorBefore
          ? [<Separator key={`${item.id}-sep`} className={styles.separator} />, entry]
          : [entry];
      })}
    </Menu>
  );
}

/**
 * Menu s ikonovým tlačítkem ⋯ (React Aria).
 * @param {{ label: string, items: MenuEntry[], icon?: string, placement?: import('react-aria-components').Placement,
 *   size?: 'sm' | 'md', onOpenChange?: (open: boolean) => void }} props
 */
export function ActionMenu({
  label,
  items,
  icon = 'more',
  placement = 'bottom end',
  size,
  onOpenChange,
}) {
  return (
    <MenuTrigger onOpenChange={onOpenChange}>
      <IconButton label={label} icon={icon} size={size} />
      <Popover placement={placement} className={styles.popover}>
        <MenuList items={items} label={label} />
      </Popover>
    </MenuTrigger>
  );
}

/**
 * F4: menu s textovým tlačítkem (lišta hromadných akcí). `label` je text tlačítka i jméno menu.
 * @param {{ label: string, items: MenuEntry[], icon?: string,
 *   placement?: import('react-aria-components').Placement, isDisabled?: boolean }} props
 */
export function ButtonMenu({ label, items, icon, placement = 'bottom start', isDisabled }) {
  return (
    <MenuTrigger>
      <Button icon={icon} isDisabled={isDisabled}>
        {label}
      </Button>
      <Popover placement={placement} className={styles.popover}>
        <MenuList items={items} label={label} />
      </Popover>
    </MenuTrigger>
  );
}

/**
 * Menu ovládané zvenčí a ukotvené na libovolném prvku (⋯ u řádku, dlouhý stisk).
 * @param {{ anchorRef: { current: HTMLElement | null }, open: boolean, onClose: () => void, items: MenuEntry[], label: string }} props
 */
export function AnchoredMenu({ anchorRef, open, onClose, items, label }) {
  return (
    <Popover
      triggerRef={anchorRef}
      isOpen={open}
      onOpenChange={(next) => !next && onClose()}
      placement="bottom end"
      className={styles.popover}
    >
      <MenuList items={items} label={label} autoFocus="first" onClose={onClose} />
    </Popover>
  );
}
