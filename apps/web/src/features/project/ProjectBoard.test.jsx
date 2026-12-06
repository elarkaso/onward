import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useLocaleStore } from '../../i18n/index.js';
import { renderRoutes } from '../../test/renderRoutes.jsx';
import { useUndoStore } from '../undo/store.js';
import { ProjectPage } from './ProjectPage.jsx';
import { useViewStore } from './viewStore.js';

const PROJECT = crypto.randomUUID();
const BACKLOG = crypto.randomUUID();
const DOING = crypto.randomUUID();
const DONE = crypto.randomUUID();
const now = '2026-12-01T10:00:00.000Z';
const dateFields = { createdAt: now, updatedAt: now };
const section = (_id, rank, name, collapsed = false) => ({
  _id,
  projectId: PROJECT,
  name,
  rank,
  collapsed,
  ...dateFields,
});
const task = (sectionId, rank, title, done = false) => ({
  _id: crypto.randomUUID(),
  title,
  rank,
  projectId: PROJECT,
  sectionId,
  parentId: null,
  priority: 'none',
  done,
  doneAt: done ? now : null,
  due: null,
  note: '',
  ...dateFields,
});
const projectResponse = (sections) => ({
  project: {
    _id: PROJECT,
    name: 'Kanban',
    rank: 'a0',
    status: 'active',
    rev: 1,
    view: 'board',
    doneSectionId: DONE,
    ...dateFields,
  },
  sections,
  tasks: [
    task(BACKLOG, 'a0', 'Návrh'),
    task(BACKLOG, 'a1', 'Rozpočet'),
    task(BACKLOG, 'a2', 'Starý nápad', true),
    task(DOING, 'a0', 'Implementace'),
    task(DONE, 'a0', 'Hotová věc', true),
  ],
});
const threeSections = () => [
  section(BACKLOG, 'a0', 'Backlog'),
  section(DOING, 'a1', 'Rozpracováno', true),
  section(DONE, 'a2', 'Hotovo'),
];

/** @param {boolean} mobile */
function stubMedia(mobile) {
  vi.spyOn(window, 'matchMedia').mockImplementation(
    (query) =>
      /** @type {any} */ ({
        matches: mobile && query === '(max-width: 767px)',
        media: query,
        addEventListener() {},
        removeEventListener() {},
      }),
  );
}

function openBoard(sections = threeSections()) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url) => {
      if (url === `/api/projects/${PROJECT}`) return Response.json(projectResponse(sections));
      throw new Error(`Unexpected request: ${url}`);
    }),
  );
  return renderRoutes(
    [{ path: '/p/:projectId', element: <ProjectPage />, children: [{ path: 'u/:taskId' }] }],
    `/p/${PROJECT}`,
  );
}

const picker = () => screen.getByRole('button', { name: /^Oddíl / });

/** jsdom nemá rozvržení: sloupce mají šířku 300 px, nástěnka je široká 300 px. */
function layout() {
  const board = screen.getByRole('group', { name: 'Nástěnka' });
  const columns = [...board.querySelectorAll(':scope > [data-section-id]')];
  columns.forEach((column, index) =>
    Object.defineProperty(column, 'offsetLeft', { configurable: true, value: index * 300 }),
  );
  Object.defineProperty(board, 'clientWidth', { configurable: true, value: 300 });
  Object.defineProperty(board, 'scrollWidth', { configurable: true, value: 900 });
  return { board, columns };
}
const scrollTo = (board, left) => {
  board.scrollLeft = left;
  fireEvent.scroll(board);
};

beforeEach(() => {
  useViewStore.setState({
    expanded: new Set(),
    doneOpen: new Set(),
    adding: null,
    addingSection: false,
    lastSectionId: null,
  });
  useUndoStore.setState({ toast: null, lastOpId: null });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('N19: přepínač oddílů nástěnky na mobilu', () => {
  it('místo řady záložek je jedno tlačítko s názvem, pozicí a stavem nabídky', async () => {
    stubMedia(true);
    openBoard();
    const button = await screen.findByRole('button', { name: 'Oddíl Backlog 1 / 3' });
    expect(button).toHaveTextContent('Backlog 1 / 3');
    expect(button).toHaveAttribute('aria-haspopup', 'true');
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('navigation', { name: 'Oddíly nástěnky' })).not.toBeInTheDocument();
  });

  it('nabídka je skupina přepínačů s počty, aktuální je zaškrtnutý a sbalený popsaný slovem', async () => {
    stubMedia(true);
    openBoard();
    await userEvent.click(await screen.findByRole('button', { name: /^Oddíl Backlog/ }));
    const menu = screen.getByRole('menu');
    const options = within(menu).getAllByRole('menuitemradio');
    expect(options).toHaveLength(3);
    expect(options[0]).toHaveAccessibleName('Backlog 2 otevřené úkoly');
    expect(options[1]).toHaveAccessibleName('Rozpracováno sbalený 1 otevřený úkol');
    expect(options[2]).toHaveAccessibleName('Hotovo 0 otevřených úkolů');
    expect(options.map((option) => option.getAttribute('aria-checked'))).toEqual([
      'true',
      'false',
      'false',
    ]);
  });

  it('výběr oddílu posune sloupec, přepínač ho hned ukáže a nabídku zavře s fokusem na tlačítku', async () => {
    stubMedia(true);
    const scrollIntoView = vi.spyOn(Element.prototype, 'scrollIntoView');
    openBoard();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /^Oddíl Backlog/ }));
    await user.click(screen.getByRole('menuitemradio', { name: /^Hotovo/ }));

    const shown = screen.getByRole('button', { name: 'Oddíl Hotovo 3 / 3' });
    expect(shown).toHaveTextContent('Hotovo 3 / 3');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    await waitFor(() => expect(shown).toHaveFocus());
    const column = scrollIntoView.mock.contexts.at(-1);
    expect(column).toBe(
      screen.getByRole('heading', { level: 2, name: 'Hotovo' }).closest('section'),
    );
    expect(scrollIntoView).toHaveBeenLastCalledWith({
      behavior: 'smooth',
      inline: 'start',
      block: 'nearest',
    });
    await user.click(shown);
    expect(screen.getByRole('menuitemradio', { name: /^Hotovo/ })).toHaveAttribute(
      'aria-checked',
      'true',
    );
  });

  it('posun nástěnky swipem změní text tlačítka, mezilehlé oddíly při hladkém posunu ne', async () => {
    stubMedia(true);
    openBoard();
    const user = userEvent.setup();
    await screen.findByRole('button', { name: /^Oddíl Backlog/ });
    const { board } = layout();

    act(() => scrollTo(board, 300));
    expect(await screen.findByRole('button', { name: 'Oddíl Rozpracováno 2 / 3' })).toBeVisible();
    act(() => scrollTo(board, 590));
    expect(picker()).toHaveAccessibleName('Oddíl Hotovo 3 / 3');
    act(() => scrollTo(board, 0));
    expect(picker()).toHaveAccessibleName('Oddíl Backlog 1 / 3');

    // výběr „Hotovo“: scroll přes Rozpracováno přepínač nepřepíše, až cílový oddíl
    await user.click(picker());
    await user.click(screen.getByRole('menuitemradio', { name: /^Hotovo/ }));
    expect(picker()).toHaveAccessibleName('Oddíl Hotovo 3 / 3');
    act(() => scrollTo(board, 300));
    expect(picker()).toHaveAccessibleName('Oddíl Hotovo 3 / 3');
    act(() => scrollTo(board, 600));
    expect(picker()).toHaveAccessibleName('Oddíl Hotovo 3 / 3');
    // další swipe už přepínač sleduje
    act(() => scrollTo(board, 300));
    expect(picker()).toHaveAccessibleName('Oddíl Rozpracováno 2 / 3');
  });

  it('na konci posunu je aktuální poslední oddíl, i když nejde posunout k levému okraji', async () => {
    stubMedia(true);
    openBoard();
    await screen.findByRole('button', { name: /^Oddíl Backlog/ });
    const { board } = layout();
    // sloupec Hotovo začíná na 600, ale posun končí na 580 (600 − 20)
    Object.defineProperty(board, 'scrollWidth', { configurable: true, value: 880 });
    act(() => scrollTo(board, 580));
    expect(picker()).toHaveAccessibleName('Oddíl Hotovo 3 / 3');
  });

  it('jde ovládat klávesnicí: Enter otevře nabídku na aktuálním oddílu, šipky vybírají, Esc vrací fokus', async () => {
    stubMedia(true);
    openBoard();
    const user = userEvent.setup();
    const button = await screen.findByRole('button', { name: /^Oddíl Backlog/ });
    await user.tab();
    // před tlačítkem může být jiný ovládací prvek; dojdi na přepínač
    for (let i = 0; i < 20 && document.activeElement !== button; i += 1) await user.tab();
    expect(button).toHaveFocus();

    await user.keyboard('{Enter}');
    const menu = await screen.findByRole('menu');
    await waitFor(() =>
      expect(within(menu).getByRole('menuitemradio', { name: /^Backlog/ })).toHaveFocus(),
    );
    await user.keyboard('{ArrowDown}{ArrowDown}{Enter}');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    const shown = screen.getByRole('button', { name: 'Oddíl Hotovo 3 / 3' });
    await waitFor(() => expect(shown).toHaveFocus());

    await user.keyboard('{ArrowDown}');
    await screen.findByRole('menu');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    await waitFor(() => expect(shown).toHaveFocus());
    expect(shown).toHaveAccessibleName('Oddíl Hotovo 3 / 3');
  });

  it('anglicky', async () => {
    stubMedia(true);
    useLocaleStore.setState({ preference: 'en' });
    openBoard();
    const button = await screen.findByRole('button', { name: 'Section Backlog 1 / 3' });
    await userEvent.click(button);
    expect(within(screen.getByRole('menu')).getAllByRole('menuitemradio')[1]).toHaveAccessibleName(
      'Rozpracováno collapsed 1 open task',
    );
  });

  it('s jedním oddílem se přepínač nezobrazuje', async () => {
    stubMedia(true);
    openBoard([section(BACKLOG, 'a0', 'Backlog')]);
    await screen.findByRole('group', { name: 'Nástěnka' });
    expect(screen.queryByRole('button', { name: /^Oddíl / })).not.toBeInTheDocument();
  });

  it('na desktopu zůstává nástěnka beze změny: žádný přepínač ani záložky', async () => {
    stubMedia(false);
    openBoard();
    await screen.findByRole('group', { name: 'Nástěnka' });
    expect(screen.queryByRole('button', { name: /^Oddíl / })).not.toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Oddíly nástěnky' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
      'Backlog',
      'Hotovo',
    ]);
  });
});
