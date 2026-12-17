import { createState, executeCommand } from '@onward/domain';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderRoutes } from '../../test/renderRoutes.jsx';
import { ProjectPage } from '../project/ProjectPage.jsx';
import { useViewStore } from '../project/viewStore.js';
import { useShortcutSettings } from '../shortcuts/settings.js';
import { ToastHost } from '../undo/ToastHost.jsx';
import { useUndoStore } from '../undo/store.js';

// „Dnes“ je v testu úterý 8. 12. 2026 (místní čas).
const PROJECT = crypto.randomUUID();
const SECTION = crypto.randomUUID();
const SHOPPING = crypto.randomUUID();
const PLAIN = crypto.randomUUID();
const now = '2026-12-01T10:00:00.000Z';
const dateFields = { createdAt: now, updatedAt: now };
const task = (_id, rank, title, extra = {}) => ({
  _id,
  title,
  rank,
  projectId: PROJECT,
  sectionId: SECTION,
  parentId: null,
  priority: 'none',
  done: false,
  doneAt: null,
  due: null,
  note: '',
  ...dateFields,
  ...extra,
});

const KNOWN_LABELS = [
  { name: 'doma', open: 1, total: 1 },
  { name: 'nákup', open: 2, total: 3 },
  { name: 'práce', open: 0, total: 1 },
];

/**
 * Server: stejné doménové příkazy jako API, zaznamenává těla požadavků.
 * @param {{ path?: string, tasks?: any[], status?: 'active' | 'archived' }} [options]
 */
function openProject({ path = `/p/${PROJECT}`, tasks, status = 'active' } = {}) {
  /** @type {any} */
  const data = {
    project: {
      _id: PROJECT,
      name: 'Byt',
      rank: 'a0',
      status,
      archivedAt: status === 'archived' ? now : null,
      rev: 1,
      ...dateFields,
    },
    sections: [
      {
        _id: SECTION,
        projectId: PROJECT,
        name: 'Koupelna',
        rank: 'a0',
        collapsed: false,
        ...dateFields,
      },
    ],
    tasks: tasks ?? [
      task(SHOPPING, 'a0', 'Koupit mléko', { labels: ['doma', 'nákup'] }),
      task(PLAIN, 'a1', 'Umýt okna'),
    ],
  };
  /** @type {{ method: string, url: string, body: any }[]} */
  const requests = [];
  const run = (type, input) => {
    const state = createState({
      projects: [data.project],
      sections: data.sections,
      tasks: data.tasks,
    });
    const { changes } = executeCommand(type, state, input, new Date());
    const upserts = new Map(changes.tasks.upsert.map((doc) => [doc._id, doc]));
    data.tasks = [
      ...data.tasks.map((doc) => upserts.get(doc._id) ?? doc),
      ...changes.tasks.upsert.filter((doc) => !data.tasks.some((old) => old._id === doc._id)),
    ];
    return Response.json({ opId: 'op-1', changes });
  };
  const fetch = vi.fn(async (url, options = {}) => {
    const body = options.body ? JSON.parse(options.body) : undefined;
    if (options.method) requests.push({ method: options.method, url, body });
    if (url === `/api/projects/${PROJECT}`) return Response.json(data);
    if (url === '/api/labels') return Response.json({ labels: KNOWN_LABELS });
    const patch = url.match(/^\/api\/tasks\/([\w-]+)$/);
    if (patch && options.method === 'PATCH') return run('task.update', { id: patch[1], ...body });
    if (url === '/api/tasks' && options.method === 'POST') return run('task.create', body);
    throw new Error(`Unexpected request: ${options.method ?? 'GET'} ${url}`);
  });
  vi.stubGlobal('fetch', fetch);
  const router = renderRoutes(
    [
      {
        path: '/p/:projectId',
        element: (
          <>
            <ProjectPage />
            <ToastHost />
          </>
        ),
        children: [{ path: 'u/:taskId' }],
      },
      { path: '/stitky/:name', element: <p>Pohled štítku</p> },
    ],
    path,
  );
  const sent = (method, urlPart) =>
    requests.filter((r) => r.method === method && r.url.includes(urlPart)).map((r) => r.body);
  return { router, data, sent, fetch };
}

beforeEach(() => {
  // Jen `Date`: časovače musí zůstat skutečné, aby fungovalo `waitFor`.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 8, 10, 0, 0));
  useViewStore.setState({
    expanded: new Set(),
    doneOpen: new Set(),
    adding: null,
    addingSection: false,
    lastSectionId: null,
  });
  useShortcutSettings.setState({ quickParse: true });
  useUndoStore.setState({ toast: null, lastOpId: null });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('F3: štítky v seznamu úkolů', () => {
  it('řádek ukáže štítky jako odkazy na jejich pohled a čtečka je přečte jako součást názvu', async () => {
    const user = userEvent.setup();
    const { router } = openProject();
    const row = await screen.findByRole('treeitem', { name: /Koupit mléko/ });
    expect(row).toHaveAccessibleName(/doma \(štítek\)/);
    expect(row).toHaveAccessibleName(/nákup \(štítek\)/);
    expect(
      within(screen.getByRole('treeitem', { name: /Umýt okna/ })).queryByRole('link'),
    ).toBeNull();

    const link = within(row).getByRole('link', { name: /nákup/ });
    expect(link).toHaveAttribute('href', `/stitky/${encodeURIComponent('nákup')}`);
    await user.click(link);
    expect(await screen.findByText('Pohled štítku')).toBeVisible();
    expect(router.state.location.pathname).toBe(`/stitky/${encodeURIComponent('nákup')}`);
  });
});

describe('F3: rychlé zadání se štítky', () => {
  it('„@štítek“ kdekoli v textu se pošle jako štítek, nápověda je ukáže a termín se pozná dál', async () => {
    const user = userEvent.setup();
    const { sent } = openProject();
    await user.click(await screen.findByRole('button', { name: 'Přidat úkol' }));
    const field = await screen.findByRole('textbox', { name: /úkol/i });
    await user.type(field, 'Koupit @Nákup mléko @doma zítra');

    const hint = /** @type {HTMLElement} */ (
      (await screen.findByText('Rozpoznáno:')).closest('[aria-live]')
    );
    expect(within(hint).getByText(/^nákup/)).toBeVisible();
    expect(within(hint).getByText(/^doma/)).toBeVisible();
    expect(within(hint).getByText('Zítra')).toBeVisible();
    await user.keyboard('{Enter}');

    await waitFor(() => expect(sent('POST', '/api/tasks')).toHaveLength(1));
    expect(sent('POST', '/api/tasks')[0]).toMatchObject({
      title: 'Koupit mléko',
      due: '2026-12-09',
      labels: ['doma', 'nákup'],
    });
    // Nový řádek už štítky nese (původní „Koupit mléko“ je druhý řádek se stejným názvem).
    await waitFor(() =>
      expect(screen.getAllByRole('treeitem', { name: /^Koupit mléko/ })).toHaveLength(2),
    );
  });

  it('bez štítku se posílá prázdné pole a bez rozpoznávání zůstane „@štítek“ v názvu', async () => {
    const user = userEvent.setup();
    const { sent } = openProject();
    await user.click(await screen.findByRole('button', { name: 'Přidat úkol' }));
    const field = await screen.findByRole('textbox', { name: /úkol/i });
    await user.type(field, 'Obyčejný úkol{Enter}');
    await waitFor(() => expect(sent('POST', '/api/tasks')).toHaveLength(1));
    expect(sent('POST', '/api/tasks')[0]).toMatchObject({ title: 'Obyčejný úkol', labels: [] });

    useShortcutSettings.setState({ quickParse: false });
    await user.type(field, 'Koupit @nákup{Enter}');
    await waitFor(() => expect(sent('POST', '/api/tasks')).toHaveLength(2));
    expect(sent('POST', '/api/tasks')[1]).toMatchObject({ title: 'Koupit @nákup', labels: [] });
  });
});

describe('F3: editor štítků v detailu', () => {
  const detail = async () => screen.findByRole('complementary', { name: 'Detail úkolu' });
  const patches = (sent) => sent('PATCH', '/api/tasks/');

  it('přidá štítek Enterem i čárkou, normalizuje ho a pošle celé nové pole', async () => {
    const user = userEvent.setup();
    const { sent } = openProject({ path: `/p/${PROJECT}/u/${PLAIN}` });
    const panel = await detail();
    const input = within(panel).getByRole('combobox', { name: 'Přidat štítek' });

    await user.type(input, '@Práce{Enter}');
    await waitFor(() => expect(patches(sent)).toHaveLength(1));
    expect(patches(sent)[0]).toEqual({ labels: ['práce'] });
    expect(input).toHaveValue('');
    expect(await within(panel).findByRole('link', { name: /práce/ })).toBeVisible();

    await user.type(input, 'doma,');
    await waitFor(() => expect(patches(sent)).toHaveLength(2));
    expect(patches(sent)[1]).toEqual({ labels: ['doma', 'práce'] });

    // Stejný štítek podruhé nic neposílá.
    await user.type(input, 'DOMA{Enter}');
    expect(input).toHaveValue('');
    expect(patches(sent)).toHaveLength(2);
  });

  it('nabízí štítky účtu, které úkol ještě nemá', async () => {
    const user = userEvent.setup();
    openProject({ path: `/p/${PROJECT}/u/${SHOPPING}` });
    const panel = await detail();
    await user.click(within(panel).getByRole('combobox', { name: 'Přidat štítek' }));
    await waitFor(() => expect(panel.querySelectorAll('datalist option')).toHaveLength(1));
    expect(
      [...panel.querySelectorAll('datalist option')].map(
        (o) => /** @type {HTMLOptionElement} */ (o).value,
      ),
    ).toEqual(['práce']);
  });

  it('odebere štítek tlačítkem a poslední odebrání pošle prázdné pole', async () => {
    const user = userEvent.setup();
    const { sent } = openProject({ path: `/p/${PROJECT}/u/${SHOPPING}` });
    const panel = await detail();

    await user.click(within(panel).getByRole('button', { name: 'Odebrat štítek doma' }));
    await waitFor(() => expect(patches(sent)).toHaveLength(1));
    expect(patches(sent)[0]).toEqual({ labels: ['nákup'] });
    await waitFor(() =>
      expect(within(panel).queryByRole('button', { name: 'Odebrat štítek doma' })).toBeNull(),
    );

    await user.click(within(panel).getByRole('button', { name: 'Odebrat štítek nákup' }));
    await waitFor(() => expect(patches(sent)).toHaveLength(2));
    expect(patches(sent)[1]).toEqual({ labels: [] });
    await waitFor(() =>
      expect(
        within(screen.getByRole('treeitem', { name: /Koupit mléko/ })).queryByRole('link'),
      ).toBeNull(),
    );
  });

  it('odmítne text, který není jedno slovo, s hláškou, a nic neodešle', async () => {
    const user = userEvent.setup();
    const { sent } = openProject({ path: `/p/${PROJECT}/u/${PLAIN}` });
    const panel = await detail();
    const input = within(panel).getByRole('combobox', { name: 'Přidat štítek' });

    await user.type(input, 'dvě slova{Enter}');
    const alert = await within(panel).findByRole('alert');
    expect(alert).toHaveTextContent(/jedno slovo/);
    expect(input).toHaveAccessibleDescription(/jedno slovo/);
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveValue('dvě slova');

    // Čárkou oddělený seznam s jedním neplatným kusem nepřidá nic.
    await user.clear(input);
    await user.click(input);
    await user.paste('ok,špatný štítek');
    expect(await within(panel).findByRole('alert')).toBeVisible();
    expect(patches(sent)).toHaveLength(0);

    // Esc vyčistí pole a hlášku a nezavře detail.
    await user.keyboard('{Escape}');
    expect(input).toHaveValue('');
    expect(within(panel).queryByRole('alert')).toBeNull();
    expect(screen.getByRole('complementary', { name: 'Detail úkolu' })).toBeVisible();
  });

  it('úkol s 10 štítky další nepřijme', async () => {
    const user = userEvent.setup();
    const ten = Array.from({ length: 10 }, (_, i) => `s${i}`);
    const { sent } = openProject({
      path: `/p/${PROJECT}/u/${SHOPPING}`,
      tasks: [task(SHOPPING, 'a0', 'Koupit mléko', { labels: ten })],
    });
    const panel = await detail();
    expect(within(panel).queryByRole('combobox', { name: 'Přidat štítek' })).toBeNull();
    expect(within(panel).getByText(/nejvýš 10 štítků/)).toBeVisible();

    await user.click(within(panel).getByRole('button', { name: 'Odebrat štítek s0' }));
    const input = await within(panel).findByRole('combobox', { name: 'Přidat štítek' });
    await user.click(input);
    await user.paste('a,b');
    expect(await within(panel).findByRole('alert')).toHaveTextContent(/nejvýš 10 štítků/);
    expect(patches(sent)).toHaveLength(1); // jen odebrání
  });

  it('archivovaný projekt ukáže štítky jen ke čtení', async () => {
    openProject({ path: `/p/${PROJECT}/u/${SHOPPING}`, status: 'archived' });
    const panel = await detail();
    expect(within(panel).getByRole('link', { name: /nákup/ })).toBeVisible();
    expect(within(panel).queryByRole('combobox', { name: 'Přidat štítek' })).toBeNull();
    expect(within(panel).queryByRole('button', { name: /Odebrat štítek/ })).toBeNull();
  });
});
