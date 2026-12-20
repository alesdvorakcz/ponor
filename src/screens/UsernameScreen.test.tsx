// The package's own Jest mock, named `mock…` so the hoisted factory below may close over it.
import mockSafeAreaContext from 'react-native-safe-area-context/jest/mock';

import { act, fireEvent, render } from '@testing-library/react-native';
import { router } from 'expo-router';

import { saveUsername, type UsernameAnswer } from '../cloud/profileNames';
import { useAuthSession } from '../cloud/useAuthSession';
import { keepUsername } from '../db/settings';
import { useProfileNames } from '../db/useProfileNames';
import { useSuspended } from '../db/useSuspended';
import { setActiveLanguage } from '../i18n';
import UsernameScreen from './UsernameScreen';

/**
 * **The username page (#147).** The server's answer is stubbed at `saveUsername`; the rules the page
 * applies before it asks (`domain/username.ts`) and its words are real.
 */

jest.mock('react-native-safe-area-context', () => mockSafeAreaContext);
jest.mock('../hooks/useKeyboardShown', () => ({ useKeyboardShown: jest.fn(() => false) }));
const mockLeaveFreely = jest.fn();
jest.mock('../hooks/useDiscardGuard', () => ({ useDiscardGuard: jest.fn(() => mockLeaveFreely) }));
jest.mock('../db/useProfileNames', () => ({ useProfileNames: jest.fn() }));
jest.mock('../db/useSuspended', () => ({ useSuspended: jest.fn(() => false) }));
jest.mock('../db/settings', () => ({ ...jest.requireActual('../db/settings'), keepUsername: jest.fn(async () => undefined) }));
jest.mock('../cloud/profileNames', () => ({ ...jest.requireActual('../cloud/profileNames'), saveUsername: jest.fn() }));
jest.mock('../cloud/useAuthSession', () => ({ useAuthSession: jest.fn() }));
jest.mock('../cloud/supabase', () => ({ cloud: { configured: true, client: { itIsTheFakeClient: true } } }));
jest.mock('expo-router', () => ({
  router: { back: jest.fn(), canGoBack: jest.fn(() => true), replace: jest.fn(), push: jest.fn() },
  useLocalSearchParams: jest.fn(() => ({})),
}));

const mockNames = useProfileNames as jest.Mock;
const mockSuspended = useSuspended as jest.Mock;
const mockSaveUsername = saveUsername as jest.Mock;
const mockKeep = keepUsername as jest.Mock;
const mockSession = useAuthSession as jest.Mock;
const mockBack = router.back as jest.Mock;

beforeAll(() => setActiveLanguage('en'));
beforeEach(() => {
  jest.clearAllMocks();
  mockNames.mockImplementation(() => ({ username: 'diver48213', name: null, namePending: false }));
  mockSuspended.mockImplementation(() => false);
  mockSession.mockImplementation(() => ({ session: { user: { id: 'u1', email: 'jana@example.com' } }, resolved: true }));
  mockSaveUsername.mockImplementation(async (_client: unknown, value: string): Promise<UsernameAnswer> => ({ kind: 'ok', username: value }));
});

type Screen = Awaited<ReturnType<typeof render>>;
const field = (screen: Screen) => screen.getByLabelText('Username');
const type = async (screen: Screen, text: string) => {
  await act(async () => fireEvent.changeText(field(screen), text));
};
const save = async (screen: Screen) => {
  await act(async () => fireEvent.press(screen.getByText('Save username')));
};

describe('the username page', () => {
  it('opens on the made-up username', async () => {
    const screen = await render(<UsernameScreen />);
    expect(field(screen).props.value).toBe('diver48213');
  });

  it('makes capitals small and takes accents off as the diver types', async () => {
    const screen = await render(<UsernameScreen />);
    await type(screen, 'Aleš.Dvořák');
    expect(field(screen).props.value).toBe('ales.dvorak');
  });

  it('asks the server, keeps what it took, and goes back', async () => {
    const screen = await render(<UsernameScreen />);
    await type(screen, 'jana.pod.vodou');
    await save(screen);
    expect(mockSaveUsername).toHaveBeenCalledWith(expect.anything(), 'jana.pod.vodou');
    expect(mockKeep).toHaveBeenCalledWith(expect.anything(), 'jana.pod.vodou');
    expect(mockLeaveFreely).toHaveBeenCalled();
    expect(mockBack).toHaveBeenCalled();
  });

  it.each([
    ['jn', 'A username needs at least 3 characters.'],
    ['jana d', 'Only letters a–z, numbers, dots and underscores.'],
    ['jana..d', 'A dot or underscore can’t come first, last or twice in a row.'],
  ])('says what is wrong with %j without asking the server', async (typed, line) => {
    const screen = await render(<UsernameScreen />);
    await type(screen, typed);
    await save(screen);
    expect(mockSaveUsername).not.toHaveBeenCalled();
    expect(screen.getByText(line)).toBeTruthy();
  });

  it.each([
    [{ kind: 'taken' }, 'Another diver has this username. Choose a different one.'],
    [{ kind: 'unreachable' }, /could not|couldn’t|can’t reach|unreachable/i],
  ] as const)('stays on the page and says what the server answered: %j', async (answer, line) => {
    mockSaveUsername.mockImplementation(async () => answer);
    const screen = await render(<UsernameScreen />);
    await type(screen, 'jana');
    await save(screen);
    expect(screen.getByText(line)).toBeTruthy();
    expect(field(screen).props.value).toBe('jana');
    expect(mockKeep).not.toHaveBeenCalled();
    expect(mockBack).not.toHaveBeenCalled();
  });

  it('goes back without asking when nothing changed', async () => {
    const screen = await render(<UsernameScreen />);
    await save(screen);
    expect(mockSaveUsername).not.toHaveBeenCalled();
    expect(mockBack).toHaveBeenCalled();
  });

  it('gives a suspended diver no Save, and says why', async () => {
    mockSuspended.mockImplementation(() => true);
    const screen = await render(<UsernameScreen />);
    expect(screen.queryByText('Save username')).toBeNull();
    expect(field(screen).props.editable).toBe(false);
    expect(screen.getByText(/Sharing is off for your account/)).toBeTruthy();
  });

  it('gives a guest who reached it by its address no Save', async () => {
    mockSession.mockImplementation(() => ({ session: null, resolved: true }));
    const screen = await render(<UsernameScreen />);
    expect(screen.queryByText('Save username')).toBeNull();
    expect(field(screen).props.editable).toBe(false);
  });
});
