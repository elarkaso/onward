import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen } from '@testing-library/react';
import { clear, createStore, entries } from 'idb-keyval';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LogoutBoundary } from '../features/auth/LogoutBoundary.jsx';
import { finishSignIn, finishSignOut, signOutOnUnauthorized } from '../features/auth/session.js';
import { useThemeStore } from '../features/theme/theme.js';
import { ToastHost } from '../features/undo/ToastHost.jsx';
import { useUndoStore } from '../features/undo/store.js';
import { useViewPrefsStore } from '../features/project/viewPrefs.js';
import { useViewStore } from '../features/project/viewStore.js';
import { useUpcomingRangeStore } from '../features/views/upcomingRange.js';
import { useLocaleStore } from '../i18n/index.js';
import { addRejected, useRejectedStore } from './rejectedCommands.js';
import { resetUserState } from './resetUserState.js';
import { useUiStore } from './uiStore.js';

/** TS51: po odhlášení, 401 nebo změně účtu v jiné kartě nezůstane v paměti nic z předchozího uživatele. */

const rejectedDb = createStore('onward-rejected', 'rejected');
const storedRejected = async () => (await entries(rejectedDb)).map(([, value]) => value);

/** Rozpracovaný stav přihlášeného uživatele A. */
function fillUserState() {
  useUndoStore.setState({
    toast: {
      id: 1,
      message: 'Smazáno: Tajný úkol A',
      tone: 'info',
      opId: 'op-of-a',
      actionLabel: 'Zpět',
    },
    lastOpId: 'op-of-a',
  });
  useViewStore.getState().setExpanded('task-of-a', true);
  useViewStore.getState().startAdding('section-of-a', 'task-of-a');
  useViewPrefsStore.getState().update('project-of-a', { sort: 'due' });
  useUiStore.setState({
    newProjectOpen: true,
    shortcutsOpen: true,
    transferOpen: true,
    paletteOpen: true,
    sidebarOpen: true,
  });
  addRejected({ id: 'r1', type: 'task.update', title: 'Úkol A', code: 'NOT_FOUND' });
}

const undoState = () => ({
  toast: useUndoStore.getState().toast,
  lastOpId: useUndoStore.getState().lastOpId,
});

function expectUserStateEmpty() {
  expect(undoState()).toEqual({ toast: null, lastOpId: null });
  expect(useViewStore.getState().expanded.size).toBe(0);
  expect(useViewStore.getState().doneOpen.size).toBe(0);
  expect(useViewStore.getState().adding).toBeNull();
  expect(useViewStore.getState().lastSectionId).toBeNull();
  expect(useViewPrefsStore.getState().byProject).toEqual({});
  expect(useUiStore.getState()).toMatchObject({
    newProjectOpen: false,
    shortcutsOpen: false,
    transferOpen: false,
    paletteOpen: false,
    sidebarOpen: false,
  });
  expect(useRejectedStore.getState().entries).toEqual([]);
}

beforeEach(() => {
  localStorage.setItem('onward.lastUser', 'user-a');
});
afterEach(async () => {
  cleanup();
  await resetUserState();
  await clear(rejectedDb);
  useUiStore.setState({ sessionRevoked: false });
  localStorage.clear();
});

describe('resetUserState (TS51)', () => {
  it.each([
    ['explicit sign-out', (client) => finishSignOut(client)],
    ['account deletion', (client) => finishSignOut(client, { forget: true })],
    ['401', (client) => signOutOnUnauthorized(client, 'UNAUTHORIZED')],
    ['revoked session', (client) => signOutOnUnauthorized(client, 'SESSION_REVOKED')],
  ])('%s empties the UI state, and a second account sees nothing of it', async (_name, leave) => {
    const client = new QueryClient();
    fillUserState();

    await leave(client);
    expectUserStateEmpty();
    expect(await storedRejected()).toEqual([]);

    // Přihlášení jiného účtu v téže záložce: ani toast, ani „Zpět“ s cizím `lastOpId`.
    await finishSignIn(client, { id: 'user-b', email: 'b@onward.cz' });
    render(
      <QueryClientProvider client={client}>
        <ToastHost />
      </QueryClientProvider>,
    );
    expect(screen.queryByText(/Tajný úkol A/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Zpět' })).not.toBeInTheDocument();
    expect(undoState()).toEqual({ toast: null, lastOpId: null });
  });

  it('signing in as a different account clears what the previous account left behind', async () => {
    fillUserState();
    await finishSignIn(new QueryClient(), { id: 'user-b', email: 'b@onward.cz' });
    expectUserStateEmpty();
  });

  it('signing in again as the same account keeps the state', async () => {
    fillUserState();
    await finishSignIn(new QueryClient(), { id: 'user-a', email: 'a@onward.cz' });
    expect(undoState().lastOpId).toBe('op-of-a');
    expect(useRejectedStore.getState().entries).toHaveLength(1);
  });

  it('keeps device settings that are not user data and the revoked-session notice', async () => {
    useThemeStore.getState().setPreference('dark');
    useLocaleStore.getState().setPreference('en');
    useUpcomingRangeStore.getState().setDays(30);

    await signOutOnUnauthorized(new QueryClient(), 'SESSION_REVOKED');

    expect(useThemeStore.getState().preference).toBe('dark');
    expect(useLocaleStore.getState().preference).toBe('en');
    expect(useUpcomingRangeStore.getState().days).toBe(30);
    expect(useUiStore.getState().sessionRevoked).toBe(true);
    useThemeStore.getState().setPreference('system');
    useLocaleStore.getState().setPreference('system');
    useUpcomingRangeStore.getState().setDays(14);
  });
});

describe('account change in another tab (TS51)', () => {
  function renderBoundary() {
    const client = new QueryClient();
    render(
      <LogoutBoundary client={client}>
        <p>aplikace</p>
      </LogoutBoundary>,
    );
    return client;
  }

  it('resets the UI state of this tab but leaves the device list the other tab may have started', async () => {
    renderBoundary();
    fillUserState();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20)); // uložit odmítnutou změnu
    });
    expect(await storedRejected()).toHaveLength(1);

    await act(async () => {
      localStorage.setItem('onward.account', crypto.randomUUID());
      window.dispatchEvent(new StorageEvent('storage', { key: 'onward.account' }));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    expectUserStateEmpty();
    // Zařízení maže karta, která účet změnila; tato karta mu do nového přihlášení nesahá.
    expect(await storedRejected()).toHaveLength(1);
    expect(screen.getByText('aplikace')).toBeInTheDocument();
  });

  it('a sign-out confirmed in another tab resets this tab too', async () => {
    renderBoundary();
    fillUserState();
    await act(async () => {
      localStorage.setItem('onward.logout', 'confirmed:other-tab');
      window.dispatchEvent(new StorageEvent('storage', { key: 'onward.logout' }));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expectUserStateEmpty();
  });
});
