import styles from './Icon.module.css';
import { cx } from './cx.js';

const SYMBOLS = {
  plus: 'M12 5v14M5 12h14',
  'chev-d': 'M6 9l6 6 6-6',
  'chev-r': 'M9 6l6 6-6 6',
  'chev-l': 'M15 6l-6 6 6 6',
  more: null,
  grip: null,
  cal: null,
  clock: null,
  sub: null,
  'check-c': null,
  check: 'M5 12.5l4.5 4.5L19 7.5',
  note: null,
  archive: null,
  trash: 'M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13M10 11v5M14 11v5',
  move: 'M4 12h12M12 8l4 4-4 4M20 5v14',
  x: 'M6 6l12 12M18 6L6 18',
  alert: null,
  folder: null,
  list: null,
  search: null,
  eye: null,
  arrow: 'M5 12h14M13 6l6 6-6 6',
  menu: 'M4 7h16M4 12h16M4 17h16',
  logout: 'M9 4H5v16h4M16 8l4 4-4 4M20 12H9',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20.5c1-4 4-6 7.5-6s6.5 2 7.5 6',
  edit: 'M4 20h4L19 9l-4-4L4 16z',
  restore: 'M4 12a8 8 0 1 0 2.5-5.8M4 4v4.5h4.5',
  up: 'M12 19V5M6 11l6-6 6 6',
  down: 'M12 5v14M6 13l6 6 6-6',
  // N14: posun sloupce nástěnky a rozvržení „Nástěnka“
  left: 'M19 12H5M11 6l-6 6 6 6',
  right: 'M5 12h14M13 6l6 6-6 6',
  board: 'M4 5h4.5v14H4zM9.75 5h4.5v10h-4.5zM15.5 5H20v7h-4.5z',
  indent: 'M4 6h16M10 12h10M10 18h10M4 9l3 3-3 3',
  outdent: 'M4 6h16M10 12h10M10 18h10M7 9l-3 3 3 3',
  keyboard: 'M3 7h18v10H3zM7 11h.01M11 11h.01M15 11h.01M8 14.5h8',
  sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2.5v2M12 19.5v2M4.5 12h-2M21.5 12h-2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4',
  transfer: 'M7 4v12M3.5 12.5 7 16l3.5-3.5M17 20V8M13.5 11.5 17 8l3.5 3.5',
  download: 'M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19.5h14',
  // N17: paleta příkazů (klávesa Command) a výběr jazyka
  command: 'M15 6v12a3 3 0 1 0 3-3H6a3 3 0 1 0 3 3V6a3 3 0 1 0-3 3h12a3 3 0 1 0-3-3',
  globe:
    'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3.5 9h17M3.5 15h17M12 3c-2.6 2.4-3.8 5.4-3.8 9s1.2 6.6 3.8 9c2.6-2.4 3.8-5.4 3.8-9S14.6 5.4 12 3z',
  upcoming: 'M3.5 6.5h13v13h-13zM3.5 10.5h13M7.5 4.5v4M12.5 4.5v4M15 15h6M18.5 12.5 21 15l-2.5 2.5',
  // N27: pohled „Bez termínu“, N29: duplikace úkolu
  nodue: 'M4.5 6.5h15v13h-15zM4.5 10.5h15M8.5 4.5v4M15.5 4.5v4M3 3l18 18',
  copy: 'M9 9h11v11H9zM15 9V4H4v11h5',
  // F3: štítky
  tag: 'M3.5 12.2V4.5h7.7l9 9a1.5 1.5 0 0 1 0 2.1l-5.6 5.6a1.5 1.5 0 0 1-2.1 0zM8 8.5h.01',
  // F2: opakovaný úkol
  repeat:
    'M17 3l3 3-3 3M4 11V9.5A3.5 3.5 0 0 1 7.5 6H20M7 21l-3-3 3-3M20 13v1.5a3.5 3.5 0 0 1-3.5 3.5H4',
};

/** Jednou vykreslený SVG sprite (symboly z `preview/onward-preview.html`). */
export function IconSprite() {
  return (
    <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true" focusable="false">
      <symbol id="i-more" viewBox="0 0 24 24">
        <circle cx="5" cy="12" r="1.2" />
        <circle cx="12" cy="12" r="1.2" />
        <circle cx="19" cy="12" r="1.2" />
      </symbol>
      <symbol id="i-grip" viewBox="0 0 24 24">
        <circle cx="9" cy="6" r="1" />
        <circle cx="15" cy="6" r="1" />
        <circle cx="9" cy="12" r="1" />
        <circle cx="15" cy="12" r="1" />
        <circle cx="9" cy="18" r="1" />
        <circle cx="15" cy="18" r="1" />
      </symbol>
      <symbol id="i-cal" viewBox="0 0 24 24">
        <rect x="3.5" y="5" width="17" height="15" rx="2" />
        <path d="M3.5 10h17M8 3v4M16 3v4" />
      </symbol>
      <symbol id="i-clock" viewBox="0 0 24 24">
        <circle cx="12" cy="12" r="8.5" />
        <path d="M12 7.5V12l3 2" />
      </symbol>
      <symbol id="i-sub" viewBox="0 0 24 24">
        <path d="M5 4v11a2 2 0 0 0 2 2h5M5 9h7" />
        <rect x="14" y="6.5" width="6" height="5" rx="1" />
        <rect x="14" y="14.5" width="6" height="5" rx="1" />
      </symbol>
      <symbol id="i-check-c" viewBox="0 0 24 24">
        <circle cx="12" cy="12" r="8.5" />
        <path d="M8.5 12.2l2.4 2.4 4.6-4.8" />
      </symbol>
      <symbol id="i-note" viewBox="0 0 24 24">
        <path d="M6 3.5h8l4 4v13H6z" />
        <path d="M14 3.5v4h4M9 12h6M9 16h4" />
      </symbol>
      <symbol id="i-archive" viewBox="0 0 24 24">
        <rect x="3" y="4" width="18" height="5" rx="1" />
        <path d="M5 9v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9M10 13h4" />
      </symbol>
      <symbol id="i-alert" viewBox="0 0 24 24">
        <path d="M12 3.5l9.5 16.5h-19z" />
        <path d="M12 10v4.5M12 17.3v.2" />
      </symbol>
      <symbol id="i-folder" viewBox="0 0 24 24">
        <path d="M3.5 6.5a1.5 1.5 0 0 1 1.5-1.5h4.5l2 2.5H19a1.5 1.5 0 0 1 1.5 1.5V18a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 18z" />
      </symbol>
      <symbol id="i-list" viewBox="0 0 24 24">
        <path d="M9 6.5h11M9 12h11M9 17.5h11" />
        <circle cx="4.5" cy="6.5" r="1" />
        <circle cx="4.5" cy="12" r="1" />
        <circle cx="4.5" cy="17.5" r="1" />
      </symbol>
      <symbol id="i-search" viewBox="0 0 24 24">
        <circle cx="11" cy="11" r="6.5" />
        <path d="M16 16l4 4" />
      </symbol>
      <symbol id="i-eye" viewBox="0 0 24 24">
        <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
        <circle cx="12" cy="12" r="2.8" />
      </symbol>
      {Object.entries(SYMBOLS)
        .filter(([, d]) => d)
        .map(([name, d]) => (
          <symbol key={name} id={`i-${name}`} viewBox="0 0 24 24">
            <path d={d} />
          </symbol>
        ))}
    </svg>
  );
}

/**
 * Dekorativní ikona. Význam vždy nese text vedle ní nebo `aria-label` tlačítka.
 * @param {{ name: string, size?: 'lg' | 'xs', className?: string } & Omit<React.SVGProps<SVGSVGElement>, 'name' | 'className'>} props
 */
export function Icon({ name, size, className, ...rest }) {
  return (
    <svg
      className={cx(styles.icon, size === 'lg' && styles.lg, size === 'xs' && styles.xs, className)}
      aria-hidden="true"
      focusable="false"
      {...rest}
    >
      <use href={`#i-${name}`} />
    </svg>
  );
}
