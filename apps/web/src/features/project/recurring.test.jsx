import { createState, executeCommand } from '@onward/domain';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderRoutes } from '../../test/renderRoutes.jsx';
import { useShortcutSettings } from '../shortcuts/settings.js';
import { ToastHost } from '../undo/ToastHost.jsx';
import { useUndoStore } from '../undo/store.js';
import { ProjectPage } from './ProjectPage.jsx';
import { useViewStore } from './viewStore.js';

// „Dnes“ je v testu úterý 8. 12. 2026 (místní čas).
const TODAY = '2026-12-08';
const PROJECT = crypto.randomUUID();
const SECTION = crypto.randomUUID();
const WEEKLY = crypto.randomUUID();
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

/** Server: stejné doménové příkazy jako API, zaznamenává těla požadavků. */
function openProject(path = `/p/${PROJECT}`, tasks) {
  /** @type {any} */
  const data = {
    project: {
      _id: PROJECT,
      name: 'Byt',
      rank: 'a0',
      status: 'active',
      archivedAt: null,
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
      task(WEEKLY, 'a0', 'Vynést koš', {
        due: TODAY,
        repeat: { unit: 'week', interval: 1, weekdays: [2], from: 'due' },
      }),
      task(PLAIN, 'a1', 'Umýt okna'),
    ],
  };
  /** @type {{ method: string, url: string, body: any }[]} */
  const requests = [];
  let before = data.tasks;
  const run = (type, input) => {
    const state = createState({
      projects: [data.project],
      sections: data.sections,
      tasks: data.tasks,
    });
    const { changes } = executeCommand(type, state, input, new Date());
    before = data.tasks;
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
    const complete = url.match(/^\/api\/tasks\/([\w-]+)\/complete$/);
    if (complete) return run('task.complete', { id: complete[1], ...body });
    const patch = url.match(/^\/api\/tasks\/([\w-]+)$/);
    if (patch && options.method === 'PATCH') return run('task.update', { id: patch[1], ...body });
    if (url === '/api/tasks' && options.method === 'POST') return run('task.create', body);
    if (url === '/api/ops/op-1/undo') {
      const restored = before;
      const changes = { tasks: { upsert: restored, remove: [] } };
      data.tasks = restored;
      return Response.json({ changes, projectIds: [PROJECT] });
    }
    throw new Error(`Unexpected request: ${options.method} ${url}`);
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
    ],
    path,
  );
  const sent = (method, urlPart) =>
    requests.filter((r) => r.method === method && r.url.includes(urlPart)).map((r) => r.body);
  return { router, data, sent };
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

describe('F2: dokončení opakovaného úkolu v seznamu', () => {
  it('posune termín, úkol zůstane otevřený, toast řekne nový termín a Zpět ho vrátí', async () => {
    const user = userEvent.setup();
    const { sent } = openProject();
    const row = await screen.findByRole('treeitem', { name: /Vynést koš/ });
    expect(row).toHaveAccessibleName(/Každý týden v út/); // štítek opakování

    await user.click(within(row).getByRole('checkbox', { name: /Vynést koš/ }));

    // Klient posílá místní dnešek (server by jinak použil UTC).
    await waitFor(() => expect(sent('POST', '/complete')).toEqual([{ today: TODAY }]));
    const after = screen.getByRole('treeitem', { name: /Vynést koš/ });
    expect(within(after).getByRole('checkbox')).toHaveAttribute('aria-checked', 'false');
    expect(after).toHaveAccessibleName(/15\. 12\./);
    await waitFor(() =>
      expect(useUndoStore.getState().toast?.message).toBe('Další termín: út 15. 12.'),
    );

    await user.click(await screen.findByRole('button', { name: 'Zpět' }));
    await waitFor(() =>
      expect(screen.getByRole('treeitem', { name: /Vynést koš/ })).toHaveAccessibleName(/Dnes/),
    );
  });

  it('běžný úkol se dokončí jako dřív', async () => {
    const user = userEvent.setup();
    openProject();
    const row = await screen.findByRole('treeitem', { name: /Umýt okna/ });
    await user.click(within(row).getByRole('checkbox'));
    await waitFor(() => expect(useUndoStore.getState().toast?.message).toBe('Dokončeno'));
  });
});

describe('F2: editor opakování v detailu', () => {
  const detail = async () => screen.findByRole('complementary', { name: 'Detail úkolu' });

  it('úkol bez termínu dostane s pravidlem dnešek v jednom příkazu a pravidlo jde upravit i zrušit', async () => {
    const user = userEvent.setup();
    const { sent } = openProject(`/p/${PROJECT}/u/${PLAIN}`);
    const panel = await detail();
    const group = within(panel).getByRole('group', { name: 'Opakování' });
    expect(within(group).getByRole('button', { name: 'Žádné', pressed: true })).toBeVisible();

    await user.click(within(group).getByRole('button', { name: 'Týdně' }));
    await waitFor(() => expect(sent('PATCH', '/api/tasks/')).toHaveLength(1));
    expect(sent('PATCH', '/api/tasks/')[0]).toEqual({
      due: TODAY,
      repeat: { unit: 'week', interval: 1, from: 'due' },
    });
    // Doména doplnila den v týdnu z termínu (úterý).
    const days = await within(panel).findByRole('group', { name: 'Dny v týdnu' });
    expect(within(days).getByRole('button', { name: /úterý/, pressed: true })).toBeVisible();
    expect(within(panel).getByText('Každý týden v út')).toBeVisible();

    // Pondělí + pátek, úterý pryč.
    await user.click(within(days).getByRole('button', { name: /pondělí/ }));
    await user.click(within(days).getByRole('button', { name: /pátek/ }));
    await user.click(within(days).getByRole('button', { name: /úterý/ }));
    await waitFor(() => expect(sent('PATCH', '/api/tasks/')).toHaveLength(4));
    expect(sent('PATCH', '/api/tasks/')[3]).toEqual({
      repeat: { unit: 'week', interval: 1, weekdays: [1, 5], from: 'due' },
    });
    expect(await within(panel).findByText('Každý týden v po a pá')).toBeVisible();

    // Poslední zapnutý den nejde vypnout.
    await user.click(within(days).getByRole('button', { name: /pondělí/ }));
    await user.click(within(days).getByRole('button', { name: /pátek/ }));
    expect(sent('PATCH', '/api/tasks/')).toHaveLength(5);

    await user.click(within(panel).getByRole('button', { name: 'Od dokončení' }));
    await waitFor(() => expect(sent('PATCH', '/api/tasks/')).toHaveLength(6));
    expect(sent('PATCH', '/api/tasks/')[5]).toEqual({
      repeat: { unit: 'week', interval: 1, weekdays: [5], from: 'done' },
    });

    await user.click(within(group).getByRole('button', { name: 'Žádné' }));
    await waitFor(() => expect(sent('PATCH', '/api/tasks/')).toHaveLength(7));
    expect(sent('PATCH', '/api/tasks/')[6]).toEqual({ repeat: null });
    expect(await within(panel).findByText('Neopakuje se')).toBeVisible();
  });

  it('interval se odešle při opuštění pole a neplatná hodnota se vrátí; termín se nemění', async () => {
    const user = userEvent.setup();
    const { sent } = openProject(`/p/${PROJECT}/u/${WEEKLY}`);
    const panel = await detail();
    const interval = within(panel).getByRole('spinbutton', { name: /Každý týden/ });
    await user.clear(interval);
    await user.type(interval, '3{Enter}');
    await waitFor(() => expect(sent('PATCH', '/api/tasks/')).toHaveLength(1));
    expect(sent('PATCH', '/api/tasks/')[0]).toEqual({
      repeat: { unit: 'week', interval: 3, weekdays: [2], from: 'due' },
    });
    expect(await within(panel).findByText('Každé 3 týdny v út')).toBeVisible();

    const again = within(panel).getByRole('spinbutton');
    await user.clear(again);
    await user.type(again, '99{Enter}'); // nejvýš 52 týdnů
    expect(again).toHaveValue(3);
    expect(sent('PATCH', '/api/tasks/')).toHaveLength(1);
  });

  it('měsíční pravidlo ukáže den v měsíci z termínu', async () => {
    const user = userEvent.setup();
    openProject(`/p/${PROJECT}/u/${PLAIN}`, [task(PLAIN, 'a0', 'Nájem', { due: '2026-12-31' })]);
    const panel = await detail();
    await user.click(within(panel).getByRole('button', { name: 'Měsíčně' }));
    expect(await within(panel).findByText('Každý měsíc 31.')).toBeVisible();
  });
});

describe('F2: rychlé zadání s opakováním', () => {
  it('„Vynést koš každé pondělí“ vytvoří úkol s pravidlem a prvním termínem', async () => {
    const user = userEvent.setup();
    const { sent } = openProject();
    await user.click(await screen.findByRole('button', { name: 'Přidat úkol' }));
    const field = await screen.findByRole('textbox', { name: /úkol/i });
    await user.type(field, 'Vynést koš každé pondělí');
    expect(await screen.findByText('Každý týden v po')).toBeVisible(); // nápověda
    await user.keyboard('{Enter}');

    await waitFor(() => expect(sent('POST', '/api/tasks')).toHaveLength(1));
    expect(sent('POST', '/api/tasks')[0]).toMatchObject({
      title: 'Vynést koš',
      due: '2026-12-14',
      repeat: { unit: 'week', interval: 1, weekdays: [1] },
    });
  });

  it('bez rozpoznávání se pravidlo neposílá a název zůstane celý', async () => {
    useShortcutSettings.setState({ quickParse: false });
    const user = userEvent.setup();
    const { sent } = openProject();
    await user.click(await screen.findByRole('button', { name: 'Přidat úkol' }));
    await user.type(await screen.findByRole('textbox', { name: /úkol/i }), 'Koš každé pondělí');
    await user.keyboard('{Enter}');
    await waitFor(() => expect(sent('POST', '/api/tasks')).toHaveLength(1));
    expect(sent('POST', '/api/tasks')[0]).toMatchObject({ title: 'Koš každé pondělí', due: null });
    expect(sent('POST', '/api/tasks')[0].repeat ?? null).toBeNull();
  });
});
