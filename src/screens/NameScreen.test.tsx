// The package's own Jest mock, named `mock…` so the hoisted factory below may close over it.
import mockSafeAreaContext from 'react-native-safe-area-context/jest/mock';

import { act, fireEvent, render } from '@testing-library/react-native';
import { router } from 'expo-router';

import { saveNameHere } from '../db/settings';
import { useProfileNames } from '../db/useProfileNames';
import { useSuspended } from '../db/useSuspended';
import { syncEngine } from '../cloud/syncEngine';
import { useAuthSession } from '../cloud/useAuthSession';
import { setActiveLanguage } from '../i18n';
import NameScreen from './NameScreen';

/**
 * **The name page (#147).** The two reads and the one write are stubbed at their seams; the rules it
 * applies (`domain/displayName.ts`) and its words are real.
 */

jest.mock('react-native-safe-area-context', () => mockSafeAreaContext);
jest.mock('../hooks/useKeyboardShown', () => ({ useKeyboardShown: jest.fn(() => false) }));
const mockLeaveFreely = jest.fn();
jest.mock('../hooks/useDiscardGuard', () => ({ useDiscardGuard: jest.fn(() => mockLeaveFreely) }));
jest.mock('../db/useProfileNames', () => ({ useProfileNames: jest.fn() }));
jest.mock('../db/useSuspended', () => ({ useSuspended: jest.fn(() => false) }));
jest.mock('../db/settings', () => ({ ...jest.requireActual('../db/settings'), saveNameHere: jest.fn(async () => undefined) }));
jest.mock('../cloud/syncEngine', () => ({ syncEngine: { request: jest.fn(async () => undefined) } }));
jest.mock('../cloud/useAuthSession', () => ({ useAuthSession: jest.fn() }));
jest.mock('expo-router', () => ({
  router: { back: jest.fn(), canGoBack: jest.fn(() => true), replace: jest.fn(), push: jest.fn() },
  useLocalSearchParams: jest.fn(() => ({})),
}));

const mockNames = useProfileNames as jest.Mock;
const mockSuspended = useSuspended as jest.Mock;
const mockSave = saveNameHere as jest.Mock;
const mockRequest = syncEngine.request as jest.Mock;
const mockBack = router.back as jest.Mock;

beforeAll(() => setActiveLanguage('en'));
beforeEach(() => {
  mockNames.mockImplementation(() => ({ username: 'jana.d', name: null, namePending: false }));
  mockSuspended.mockImplementation(() => false);
  jest.clearAllMocks();
  (useAuthSession as jest.Mock).mockImplementation(() => ({ session: { user: { id: 'u1', email: 'jana@example.com' } }, resolved: true }));
});

const field = (screen: Awaited<ReturnType<typeof render>>) => screen.getByLabelText('Name');
const press = async (screen: Awaited<ReturnType<typeof render>>, label: string) => {
  await act(async () => fireEvent.press(screen.getByText(label)));
};

describe('the name page', () => {
  it('opens on the name kept here', async () => {
    mockNames.mockImplementation(() => ({ username: 'jana.d', name: 'Jana', namePending: false }));
    const screen = await render(<NameScreen />);
    expect(field(screen).props.value).toBe('Jana');
    expect(screen.getByText('Other divers will see it beside your username. It doesn’t have to be your real name.')).toBeTruthy();
  });

  it('saves a tidied name here, asks for a sync, and goes back', async () => {
    const screen = await render(<NameScreen />);
    await act(async () => fireEvent.changeText(field(screen), '  Jana   Nováková '));
    await press(screen, 'Save name');
    expect(mockSave).toHaveBeenCalledWith(expect.anything(), 'Jana Nováková');
    expect(mockRequest).toHaveBeenCalled();
    expect(mockLeaveFreely).toHaveBeenCalled();
    expect(mockBack).toHaveBeenCalled();
  });

  it('clears the name with an empty field', async () => {
    mockNames.mockImplementation(() => ({ username: 'jana.d', name: 'Jana', namePending: false }));
    const screen = await render(<NameScreen />);
    await act(async () => fireEvent.changeText(field(screen), '   '));
    await press(screen, 'Save name');
    expect(mockSave).toHaveBeenCalledWith(expect.anything(), null);
  });

  it('saves nothing and says why for an address', async () => {
    const screen = await render(<NameScreen />);
    await act(async () => fireEvent.changeText(field(screen), 'jana@example.com'));
    await press(screen, 'Save name');
    expect(mockSave).not.toHaveBeenCalled();
    expect(screen.getByText('A name needs a letter or a number, and can’t contain @.')).toBeTruthy();
    expect(mockBack).not.toHaveBeenCalled();
  });

  it('says so and stays when the phone could not keep the name', async () => {
    mockSave.mockRejectedValueOnce(new Error('disk full'));
    const screen = await render(<NameScreen />);
    await act(async () => fireEvent.changeText(field(screen), 'Jana'));
    await press(screen, 'Save name');
    expect(screen.getByText("Couldn't save. Try again.")).toBeTruthy();
    expect(mockRequest).not.toHaveBeenCalled();
    expect(mockBack).not.toHaveBeenCalled();
  });

  it('is nobody’s page only once the session read has answered', async () => {
    (useAuthSession as jest.Mock).mockImplementation(() => ({ session: null, resolved: false }));
    const screen = await render(<NameScreen />);
    expect(screen.getByText('Save name')).toBeTruthy();
    expect(field(screen).props.editable).toBe(true);
  });

  it('goes back without writing when nothing changed', async () => {
    mockNames.mockImplementation(() => ({ username: 'jana.d', name: 'Jana', namePending: false }));
    const screen = await render(<NameScreen />);
    await press(screen, 'Save name');
    expect(mockSave).not.toHaveBeenCalled();
    expect(mockBack).toHaveBeenCalled();
  });

  it('gives a suspended diver no Save, and says why', async () => {
    mockSuspended.mockImplementation(() => true);
    mockNames.mockImplementation(() => ({ username: 'jana.d', name: 'Jana', namePending: false }));
    const screen = await render(<NameScreen />);
    expect(screen.queryByText('Save name')).toBeNull();
    expect(field(screen).props.editable).toBe(false);
    expect(screen.getByText(/Sharing is off for your account/)).toBeTruthy();
    expect(screen.getByText('‹ Back')).toBeTruthy();
  });

  it('gives a guest who reached it by its address no Save', async () => {
    (useAuthSession as jest.Mock).mockImplementation(() => ({ session: null, resolved: true }));
    const screen = await render(<NameScreen />);
    expect(screen.queryByText('Save name')).toBeNull();
    expect(field(screen).props.editable).toBe(false);
  });
});
