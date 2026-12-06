import { Dialog as RacDialog, Heading, Modal, ModalOverlay } from 'react-aria-components';
import { Button } from './Button.jsx';
import styles from './Dialog.module.css';
import { cx } from './cx.js';
import { Icon } from './Icon.jsx';

/**
 * Modální dialog (React Aria). Na mobilu se z `sheet` stane spodní panel.
 * `children` smí být funkce `({ close }) => …`.
 * @param {{ isOpen: boolean, onOpenChange: (open: boolean) => void, title: string, icon?: string,
 *   iconTone?: 'danger', sheet?: boolean, alert?: boolean, width?: number, children: any }} props
 */
export function AppDialog({
  isOpen,
  onOpenChange,
  title,
  icon,
  iconTone,
  sheet = false,
  alert = false,
  width,
  children,
}) {
  return (
    <ModalOverlay
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      isDismissable
      className={styles.overlay}
    >
      <Modal className={cx(styles.modal, sheet && styles.sheet)}>
        <RacDialog
          role={alert ? 'alertdialog' : 'dialog'}
          className={styles.dialog}
          style={
            width
              ? /** @type {React.CSSProperties} */ ({ '--dialog-width': `${width}px` })
              : undefined
          }
        >
          {({ close }) => (
            <>
              <Heading slot="title" className={styles.title}>
                {icon ? (
                  <Icon
                    name={icon}
                    size="lg"
                    className={cx(iconTone === 'danger' && styles.danger)}
                  />
                ) : null}
                {title}
              </Heading>
              {typeof children === 'function' ? children({ close }) : children}
            </>
          )}
        </RacDialog>
      </Modal>
    </ModalOverlay>
  );
}

/**
 * Řádek tlačítek dialogu: [Zrušit] [Akce].
 * @param {{ children: React.ReactNode }} props
 */
export function DialogButtons({ children }) {
  return <div className={styles.buttons}>{children}</div>;
}

/**
 * ⚠ hláška: ikona + věta s řešením (význam nikdy jen barvou).
 * @param {{ children: React.ReactNode, id?: string }} props
 */
export function Alert({ children, id }) {
  return (
    <div className={styles.alert} id={id} role="alert">
      <Icon name="alert" />
      <span>{children}</span>
    </div>
  );
}

export { Button };
