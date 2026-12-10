import mockSafeAreaContext from 'react-native-safe-area-context/jest/mock';

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { createElement } from 'react';
import { Text } from 'react-native';

import { useAuthSession } from '../cloud/useAuthSession';
import { AdminCallError } from '../cloud/admin';
import { useAdminAct } from '../hooks/useAdminAct';
import { useWideLayout } from '../hooks/useWideLayout';
import { setActiveLanguage } from '../i18n';
import AdminScreen from './AdminScreen';

jest.mock('react-native-safe-area-context', () => mockSafeAreaContext);
jest.mock('../cloud/useAuthSession', () => ({ useAuthSession: jest.fn() }));
jest.mock('../hooks/useWideLayout', () => ({ useWideLayout: jest.fn() }));

let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), setParams: jest.fn() },
  useLocalSearchParams: () => mockParams,
}));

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
    expect(router.replace).toHaveBeenCalledWith('/');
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

  it('goes back to the logbook from the rail', async () => {
    await render(<AdminScreen />);
    await waitFor(() => expect(screen.getByLabelText('Back to your logbook')).toBeTruthy());
    await press('Back to your logbook');
    expect(router.replace).toHaveBeenCalledWith('/');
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

  it('stays in the area when an act is refused for something else', async () => {
    await render(<AdminScreen renderList={() => createElement(ActProbe, { code: '55000' })} />);
    await waitFor(() => expect(screen.getByLabelText('act')).toBeTruthy());
    await press('act');
    await act(async () => {});
    expect(screen.getByLabelText('Waiting')).toBeTruthy();
  });
});

function Probe({ setCount }: { setCount(view: 'waiting', count: number): void }) {
  // A list telling the rail its number, as the Waiting list will.
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  useEffect(() => setCount('waiting', 7), [setCount]);
  return null;
}

function ActProbe({ code }: { code: string }) {
  const { run } = useAdminAct();
  return createElement(Text, {
    accessibilityLabel: 'act',
    onPress: () => void run(() => Promise.reject(new AdminCallError('admin_x', { code }))),
  });
}
