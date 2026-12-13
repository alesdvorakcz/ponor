import mockSafeAreaContext from 'react-native-safe-area-context/jest/mock';

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { createElement } from 'react';
import { Text } from 'react-native';

import { useAuthSession } from '../cloud/useAuthSession';
import { AdminCallError } from '../cloud/admin';
import { AdminDialog } from '../components/admin/AdminDialog';
import { AdminGateContext } from '../hooks/adminGate';
import { useAdminAct } from '../hooks/useAdminAct';
import { useAdminQuery } from '../hooks/useAdminQuery';
import { useWideLayout } from '../hooks/useWideLayout';
import { setActiveLanguage } from '../i18n';
import AdminScreen, { forgetKnownAdmins } from './AdminScreen';

jest.mock('react-native-safe-area-context', () => mockSafeAreaContext);
jest.mock('../cloud/useAuthSession', () => ({ useAuthSession: jest.fn() }));
jest.mock('../hooks/useWideLayout', () => ({ useWideLayout: jest.fn() }));

let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), dismissTo: jest.fn(), setParams: jest.fn() },
  useLocalSearchParams: () => mockParams,
  useIsFocused: () => mockFocused,
}));
let mockFocused = true;

/** `../cloud/supabase` behind a getter, as `SettingsScreen.test.tsx` does, so each test says what the build has. */
const mockRpc = jest.fn();
let mockCloud: unknown = { configured: true, client: { rpc: (...args: unknown[]) => mockRpc(...args) } };
jest.mock('../cloud/supabase', () => ({
  get cloud() {
    return mockCloud;
  },
}));

const mockAuth = useAuthSession as jest.Mock;
const mockWide = useWideLayout as jest.Mock;
const SESSION = { access_token: 'fake', user: { id: 'u1', email: 'admin@example.com' } };

beforeEach(() => {
  mockParams = {};
  mockFocused = true;
  forgetKnownAdmins();
  mockWide.mockReturnValue(true);
  mockAuth.mockReturnValue({ session: SESSION, resolved: true });
  mockRpc.mockResolvedValue({ data: true, error: null });
  mockCloud = { configured: true, client: { rpc: (...args: unknown[]) => mockRpc(...args) } };
});
afterEach(async () => {
  await cleanup();
  setActiveLanguage('en');
  jest.clearAllMocks();
});

const press = async (label: string) => fireEvent.press(screen.getByLabelText(label));

describe('the gate', () => {
  it('shows Sign in to someone signed out, and opens the account page', async () => {
    mockAuth.mockReturnValue({ session: null, resolved: true });
    await render(<AdminScreen />);
    expect(screen.getByText('Sign in to open the admin area.')).toBeTruthy();
    await press('Sign in');
    expect(router.push).toHaveBeenCalledWith('/account');
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it('shows the not-the-admin page when the server says no, with the way back', async () => {
    mockRpc.mockResolvedValue({ data: false, error: null });
    await render(<AdminScreen />);
    await waitFor(() => expect(screen.getByText('This page is for Ponor’s admin.')).toBeTruthy());
    expect(screen.getByText('Your logbook is where it was.')).toBeTruthy();
    await press('Back to your logbook');
    expect(router.dismissTo).toHaveBeenCalledWith('/');
    expect(screen.queryByLabelText('Waiting')).toBeNull();
  });

  it('says it could not reach the server and asks again on Try again', async () => {
    mockRpc.mockResolvedValueOnce({ data: null, error: { message: 'Failed to fetch' } });
    await render(<AdminScreen />);
    await waitFor(() => expect(screen.getByText('Couldn’t reach the server, so nothing changed.')).toBeTruthy());
    mockRpc.mockResolvedValue({ data: true, error: null });
    await press('Try again');
    await waitFor(() => expect(screen.getByLabelText('Waiting')).toBeTruthy());
    expect(mockRpc).toHaveBeenCalledTimes(2);
  });

  it('shows one sentence in a narrow window and asks the server nothing', async () => {
    mockWide.mockReturnValue(false);
    await render(<AdminScreen />);
    expect(screen.getByText('The admin area needs a wider window. Widen this one, or open it on a laptop.')).toBeTruthy();
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it('says the gate in Czech', async () => {
    setActiveLanguage('cs');
    mockRpc.mockResolvedValue({ data: false, error: null });
    await render(<AdminScreen />);
    await waitFor(() => expect(screen.getByText('Tahle stránka je pro správce Ponoru.')).toBeTruthy());
    expect(screen.getByText('Váš deník je tam, kde byl.')).toBeTruthy();
    expect(screen.getByLabelText('Zpět do deníku')).toBeTruthy();
    await cleanup();

    mockAuth.mockReturnValue({ session: null, resolved: true });
    await render(<AdminScreen />);
    expect(screen.getByText('Přihlaste se, abyste mohli otevřít správu.')).toBeTruthy();
    expect(screen.getByLabelText('Přihlásit se')).toBeTruthy();
    await cleanup();

    mockWide.mockReturnValue(false);
    await render(<AdminScreen />);
    expect(screen.getByText(/Správa potřebuje širší okno/u)).toBeTruthy();
  });

  it('says it could not reach the server on a build with no backend', async () => {
    mockCloud = { configured: false };
    await render(<AdminScreen />);
    await waitFor(() => expect(screen.getByText('Couldn’t reach the server, so nothing changed.')).toBeTruthy());
  });
});

describe('the area', () => {
  it('shows the rail with Waiting selected, and the item slots', async () => {
    await render(
      <AdminScreen
        renderList={(c) => createElement(Text, null, `list:${c.view}`)}
        renderItem={(c) => createElement(Text, null, `item:${c.item === null ? 'none' : c.item.kind}`)}
      />,
    );
    await waitFor(() => expect(screen.getByLabelText('Waiting')).toBeTruthy());
    expect(screen.getByLabelText('Waiting').props.accessibilityState).toEqual(expect.objectContaining({ selected: true }));
    expect(screen.getByLabelText('Research').props.accessibilityState).toEqual(expect.objectContaining({ selected: false }));
    expect(screen.getByText('Admin')).toBeTruthy();
    expect(screen.getByText('list:waiting')).toBeTruthy();
    expect(screen.getByText('item:none')).toBeTruthy();
  });

  it('reads the view and the item from the address', async () => {
    mockParams = { view: 'divers', item: 'diver:0192f3c0-1111-7000-8000-000000000001' };
    await render(
      <AdminScreen
        renderList={(c) => createElement(Text, null, `list:${c.view}`)}
        renderItem={(c) => createElement(Text, null, `item:${c.item === null ? 'none' : c.item.kind}`)}
      />,
    );
    await waitFor(() => expect(screen.getByText('list:divers')).toBeTruthy());
    expect(screen.getByText('item:diver')).toBeTruthy();
    expect(screen.getByLabelText('Divers').props.accessibilityState).toEqual(expect.objectContaining({ selected: true }));
  });

  it('writes the view to the address when a rail row is pressed', async () => {
    await render(<AdminScreen />);
    await waitFor(() => expect(screen.getByLabelText('Research')).toBeTruthy());
    await press('Research');
    expect(router.setParams).toHaveBeenCalledWith({ view: 'research', item: undefined });
  });

  it('goes to an item of another view with a history entry, so Back returns where the admin was', async () => {
    mockParams = { view: 'divers', item: 'diver:0192f3c0-1111-7000-8000-000000000001' };
    let go: ((view: 'places', item: { kind: 'place-page'; placeKind: 'site'; id: string }) => void) | null = null;
    await render(
      <AdminScreen
        renderList={(c) => {
          go = c.goTo;
          return createElement(Text, null, 'list');
        }}
      />,
    );
    await waitFor(() => expect(screen.getByText('list')).toBeTruthy());
    await act(async () => go?.('places', { kind: 'place-page', placeKind: 'site', id: 'abc' }));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/admin', params: { view: 'places', item: 'page:site:abc' } });
    expect(router.setParams).not.toHaveBeenCalled();
  });

  it('shows no “One moment…” on a second admin screen pushed over a live one, and still asks the server', async () => {
    const view = await render(<AdminScreen renderList={() => label('first')} />);
    await waitFor(() => expect(screen.getByText('first')).toBeTruthy());
    mockRpc.mockClear();
    mockRpc.mockReturnValue(new Promise(() => {}));
    await view.rerender(
      <>
        <AdminScreen renderList={() => label('first')} />
        <AdminScreen key="second" renderList={() => label('second')} />
      </>,
    );
    expect(screen.getByText('second')).toBeTruthy();
    expect(screen.queryByText('One moment…')).toBeNull();
    expect(mockRpc).toHaveBeenCalledWith('caller_is_admin', undefined);
  });

  it('asks the gate again once the only admin screen has gone', async () => {
    const first = await render(<AdminScreen renderList={() => createElement(Text, null, 'list')} />);
    await waitFor(() => expect(screen.getByText('list')).toBeTruthy());
    await first.unmount();
    mockRpc.mockReturnValue(new Promise(() => {}));
    await render(<AdminScreen renderList={() => createElement(Text, null, 'list')} />);
    expect(screen.getByText('One moment…')).toBeTruthy();
    expect(screen.queryByText('list')).toBeNull();
  });

  it('forgets the admin when the session ends, even while a screen stays mounted', async () => {
    const view = await render(<AdminScreen renderList={() => label('first')} />);
    await waitFor(() => expect(screen.getByText('first')).toBeTruthy());
    mockAuth.mockReturnValue({ session: null, resolved: true });
    await view.rerender(<AdminScreen renderList={() => label('first')} />);
    expect(screen.getByText('Sign in to open the admin area.')).toBeTruthy();
    mockAuth.mockReturnValue({ session: SESSION, resolved: true });
    mockRpc.mockReturnValue(new Promise(() => {}));
    await view.rerender(
      <>
        <AdminScreen renderList={() => label('first')} />
        <AdminScreen key="second" renderList={() => label('second')} />
      </>,
    );
    expect(screen.queryByText('second')).toBeNull();
  });

  it('puts a known account on the not-admin page when the background question answers no', async () => {
    const view = await render(<AdminScreen renderList={() => label('first')} />);
    await waitFor(() => expect(screen.getByText('first')).toBeTruthy());
    mockRpc.mockResolvedValue({ data: false, error: null });
    await view.rerender(
      <>
        <AdminScreen renderList={() => label('first')} />
        <AdminScreen key="second" renderList={() => label('second')} />
      </>,
    );
    await waitFor(() => expect(screen.queryByText('second')).toBeNull());
    expect(screen.getAllByText('This page is for Ponor’s admin.').length).toBeGreaterThan(0);
  });

  it('drops a known account’s screen to the gate when a list read is refused notAdmin', async () => {
    const view = await render(<AdminScreen renderList={() => createElement(Text, null, 'first')} />);
    await waitFor(() => expect(screen.getByText('first')).toBeTruthy());
    await view.rerender(
      <>
        <AdminScreen renderList={() => createElement(Text, null, 'first')} />
        <AdminScreen key="second" renderList={() => createElement(ReadProbe, { code: '42501' })} />
      </>,
    );
    await waitFor(() => expect(screen.getByText('This page is for Ponor’s admin.')).toBeTruthy());
  });

  it('counts a return to this screen, from the one pushed over it, and reads the lists again', async () => {
    const seen: number[][] = [];
    const list = (c: { returned: number; version: number }) => {
      seen.push([c.returned, c.version]);
      return createElement(Text, null, 'list');
    };
    const view = await render(<AdminScreen renderList={list} />);
    await waitFor(() => expect(screen.getByText('list')).toBeTruthy());
    expect(seen[seen.length - 1]).toEqual([0, 0]);
    mockFocused = false;
    await view.rerender(<AdminScreen renderList={list} />);
    expect(seen[seen.length - 1]).toEqual([0, 0]);
    mockFocused = true;
    await view.rerender(<AdminScreen renderList={list} />);
    await waitFor(() => expect(seen[seen.length - 1]).toEqual([1, 1]));
  });

  it('drops a count of a view whose list is not mounted when the screen regains focus', async () => {
    mockParams = { view: 'divers' };
    const list = (c: { setCount(view: 'waiting', count: number): void }) => createElement(OnceProbe, { setCount: c.setCount });
    const view = await render(<AdminScreen renderList={list} />);
    await waitFor(() => expect(screen.getByText('7')).toBeTruthy());
    mockFocused = false;
    await view.rerender(<AdminScreen renderList={list} />);
    mockFocused = true;
    await view.rerender(<AdminScreen renderList={list} />);
    await waitFor(() => expect(screen.queryByText('7')).toBeNull());
  });

  it('pushes one screen on a double press of goTo, and again once the screen has regained focus', async () => {
    mockParams = { view: 'divers', item: 'diver:0192f3c0-1111-7000-8000-000000000001' };
    let go: ((view: 'places', item: { kind: 'place-page'; placeKind: 'site'; id: string }) => void) | null = null;
    const list = (c: { goTo: typeof go }) => {
      go = c.goTo;
      return createElement(Text, null, 'list');
    };
    const view = await render(<AdminScreen renderList={list as never} />);
    await waitFor(() => expect(screen.getByText('list')).toBeTruthy());
    const target = { kind: 'place-page', placeKind: 'site', id: 'abc' } as const;
    await act(async () => {
      go?.('places', target);
      go?.('places', target);
    });
    expect(router.push).toHaveBeenCalledTimes(1);
    mockFocused = false;
    await view.rerender(<AdminScreen renderList={list as never} />);
    mockFocused = true;
    await view.rerender(<AdminScreen renderList={list as never} />);
    await act(async () => go?.('places', target));
    expect(router.push).toHaveBeenCalledTimes(2);
  });

  it('goes back to the logbook from the rail', async () => {
    await render(<AdminScreen />);
    await waitFor(() => expect(screen.getByLabelText('Back to your logbook')).toBeTruthy());
    await press('Back to your logbook');
    expect(router.dismissTo).toHaveBeenCalledWith('/');
  });

  it('shows a count a list reports, in the rail', async () => {
    await render(<AdminScreen renderList={(c) => createElement(Probe, { setCount: c.setCount })} />);
    await waitFor(() => expect(screen.getByText('7')).toBeTruthy());
  });

  it('drops to the gate when a call is refused 42501', async () => {
    await render(<AdminScreen renderList={() => createElement(ActProbe, { code: '42501' })} />);
    await waitFor(() => expect(screen.getByLabelText('act')).toBeTruthy());
    await press('act');
    await waitFor(() => expect(screen.getByText('This page is for Ponor’s admin.')).toBeTruthy());
    expect(screen.queryByLabelText('Waiting')).toBeNull();
  });

  it('drops to Sign in when a call is refused 28000', async () => {
    await render(<AdminScreen renderList={() => createElement(ActProbe, { code: '28000' })} />);
    await waitFor(() => expect(screen.getByLabelText('act')).toBeTruthy());
    await press('act');
    await waitFor(() => expect(screen.getByText('Sign in to open the admin area.')).toBeTruthy());
    expect(screen.queryByLabelText('Waiting')).toBeNull();
  });

  it('drops to the gate when a read is refused 42501', async () => {
    await render(<AdminScreen renderList={() => createElement(ReadProbe, { code: '42501' })} />);
    await waitFor(() => expect(screen.getByText('This page is for Ponor’s admin.')).toBeTruthy());
    expect(screen.queryByLabelText('Waiting')).toBeNull();
  });

  it('shows Sign in when the admin question itself is refused 28000', async () => {
    mockRpc.mockResolvedValue({ data: null, error: { code: '28000' } });
    await render(<AdminScreen />);
    await waitFor(() => expect(screen.getByText('Sign in to open the admin area.')).toBeTruthy());
    expect(screen.getByLabelText('Try again')).toBeTruthy();
  });

  it('hands a pane the same item object until the address changes, and a counter for the list', async () => {
    mockParams = { view: 'divers', item: 'diver:0192f3c0-1111-7000-8000-000000000001' };
    const items = new Set<unknown>();
    let changed: () => void = () => {};
    let version = -1;
    await render(
      <AdminScreen
        renderList={(c) => {
          version = c.version;
          return createElement(Text, null, 'list');
        }}
        renderItem={(c) => {
          items.add(c.item);
          changed = c.changed;
          return createElement(Text, null, 'item');
        }}
      />,
    );
    await waitFor(() => expect(screen.getByText('item')).toBeTruthy());
    await act(async () => changed());
    await act(async () => changed());
    expect(version).toBe(2);
    expect(items.size).toBe(1);
  });

  it('draws a pane’s dialog over the whole area, and removes it when the pane stops', async () => {
    let close: () => void = () => {};
    await render(<AdminScreen renderItem={() => createElement(DialogPane, { register: (f: () => void) => (close = f) })} />);
    await waitFor(() => expect(screen.getByText('Merge these?')).toBeTruthy());
    // It is drawn after the rail and the list, as the host's last child, not inside the pane.
    expect(screen.getByLabelText('Merge')).toBeTruthy();
    await act(async () => close());
    expect(screen.queryByText('Merge these?')).toBeNull();
  });

  it('starts the item pane afresh when the item changes', async () => {
    mockParams = { view: 'divers', item: 'diver:0192f3c0-1111-7000-8000-000000000001' };
    const mounts: string[] = [];
    const view = () => (
      <AdminScreen renderItem={(c) => createElement(MountProbe, { id: c.item?.id ?? 'none', mounts })} />
    );
    const t = await render(view());
    await waitFor(() => expect(mounts).toHaveLength(1));
    mockParams = { view: 'divers', item: 'diver:0192f3c0-2222-7000-8000-000000000002' };
    await t.rerender(view());
    await waitFor(() => expect(mounts).toHaveLength(2));
  });

  it('stays in the area when an act is refused for something else', async () => {
    await render(<AdminScreen renderList={() => createElement(ActProbe, { code: '55000' })} />);
    await waitFor(() => expect(screen.getByLabelText('act')).toBeTruthy());
    await press('act');
    await act(async () => {});
    expect(screen.getByLabelText('Waiting')).toBeTruthy();
  });
});

describe('a refreshed session', () => {
  const sessionWith = (token: string) => ({ access_token: token, user: { id: 'u1', email: 'admin@example.com' } });
  const asked = () => mockRpc.mock.calls.filter(([name]) => name === 'caller_is_admin').length;

  it('brings the area back when the token changes after a pane was refused signedOut', async () => {
    mockAuth.mockReturnValue({ session: sessionWith('A'), resolved: true });
    let refuse: () => void = () => {};
    const slot = () => createElement(GateProbe, { register: (f: () => void) => (refuse = f) });
    const view = await render(<AdminScreen renderList={slot} />);
    await waitFor(() => expect(screen.getByText('gate probe')).toBeTruthy());
    expect(asked()).toBe(1);
    await act(async () => refuse());
    expect(screen.getByText('Sign in to open the admin area.')).toBeTruthy();
    mockAuth.mockReturnValue({ session: sessionWith('B'), resolved: true });
    await view.rerender(<AdminScreen renderList={slot} />);
    await waitFor(() => expect(screen.getByText('gate probe')).toBeTruthy());
    expect(screen.queryByText('Sign in to open the admin area.')).toBeNull();
    expect(asked()).toBe(2);
  });

  it('asks the gate again when its own question was refused signedOut and the token changes', async () => {
    mockAuth.mockReturnValue({ session: sessionWith('A'), resolved: true });
    mockRpc.mockResolvedValueOnce({ data: null, error: { code: '28000' } });
    const view = await render(<AdminScreen renderList={() => label('list')} />);
    await waitFor(() => expect(screen.getByText('Sign in to open the admin area.')).toBeTruthy());
    expect(asked()).toBe(1);
    mockAuth.mockReturnValue({ session: sessionWith('B'), resolved: true });
    await view.rerender(<AdminScreen renderList={() => label('list')} />);
    await waitFor(() => expect(screen.getByText('list')).toBeTruthy());
    expect(asked()).toBe(2);
  });

  it('offers Try again on the signed-out page when no token change comes, and it brings the area back', async () => {
    mockAuth.mockReturnValue({ session: sessionWith('A'), resolved: true });
    let refuse: () => void = () => {};
    const slot = () => createElement(GateProbe, { register: (f: () => void) => (refuse = f) });
    await render(<AdminScreen renderList={slot} />);
    await waitFor(() => expect(screen.getByText('gate probe')).toBeTruthy());
    expect(asked()).toBe(1);
    await act(async () => refuse());
    expect(screen.getByText('Sign in to open the admin area.')).toBeTruthy();
    await press('Try again');
    await waitFor(() => expect(screen.getByText('gate probe')).toBeTruthy());
    expect(screen.queryByText('Sign in to open the admin area.')).toBeNull();
    expect(asked()).toBe(2);
  });

  it('has no Try again on the sign-in page of a visitor with no session', async () => {
    mockAuth.mockReturnValue({ session: null, resolved: true });
    await render(<AdminScreen renderList={() => label('list')} />);
    expect(screen.getByText('Sign in to open the admin area.')).toBeTruthy();
    expect(screen.queryByLabelText('Try again')).toBeNull();
  });

  it('does nothing when the token changes while the area works', async () => {
    mockAuth.mockReturnValue({ session: sessionWith('A'), resolved: true });
    const mounts: string[] = [];
    const slot = () => createElement(MountProbe, { id: 'list', mounts });
    const view = await render(<AdminScreen renderList={slot} />);
    await waitFor(() => expect(screen.getByLabelText('Waiting')).toBeTruthy());
    expect(asked()).toBe(1);
    mockAuth.mockReturnValue({ session: sessionWith('B'), resolved: true });
    await view.rerender(<AdminScreen renderList={slot} />);
    await act(async () => {});
    expect(screen.queryByText('One moment…')).toBeNull();
    expect(screen.getByLabelText('Waiting')).toBeTruthy();
    expect(asked()).toBe(1);
    expect(mounts).toHaveLength(1);
  });
});

/** A list that can tell the gate its session ended. */
function GateProbe({ register }: { register(refuse: () => void): void }) {
  const { useContext } = jest.requireActual<typeof import('react')>('react');
  const gate = useContext(AdminGateContext);
  register(() => gate('signedOut'));
  return createElement(Text, null, 'gate probe');
}

/** A list that says one word. */
const label = (text: string) => createElement(Text, null, text);

function Probe({ setCount }: { setCount(view: 'waiting', count: number): void }) {
  // A list telling the rail its number, as the Waiting list will.
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  useEffect(() => setCount('waiting', 7), [setCount]);
  return null;
}

function OnceProbe({ setCount }: { setCount(view: 'waiting', count: number): void }) {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  // Tells the rail once, as a list of another view did before it was left.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => setCount('waiting', 7), []);
  return null;
}

function ActProbe({ code }: { code: string }) {
  const { run } = useAdminAct();
  return createElement(Text, {
    accessibilityLabel: 'act',
    onPress: () => void run(() => Promise.reject(new AdminCallError('admin_x', { code }))),
  });
}

function ReadProbe({ code }: { code: string }) {
  useAdminQuery(() => Promise.reject(new AdminCallError('admin_x', { code })), []);
  return null;
}

function DialogPane({ register }: { register(close: () => void): void }) {
  const { useState } = jest.requireActual<typeof import('react')>('react');
  const [open, setOpen] = useState(true);
  register(() => setOpen(false));
  return open
    ? createElement(AdminDialog, {
        title: 'Merge these?',
        text: 'No undo.',
        confirm: 'Merge',
        onConfirm: () => {},
        onCancel: () => {},
        busy: false,
      })
    : null;
}

function MountProbe({ id, mounts }: { id: string; mounts: string[] }) {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  useEffect(() => {
    mounts.push(id);
    // On mount only: a pane that is not remounted would not record the second item.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}
