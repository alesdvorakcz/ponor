import mockSafeAreaContext from 'react-native-safe-area-context/jest/mock';

import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import { useAuthSession } from '../cloud/useAuthSession';
import { queueReport } from '../db/reportQueue';
import { useDiveRegions } from '../db/useDiveRegions';
import { usePlaceRow } from '../db/usePlaceRow';
import { useSuspended } from '../db/useSuspended';
import { SUPPORT_EMAIL } from '../domain/support';
import { takeSuggestionSent } from '../domain/suggestion';
import { useDiscardGuard, type DiscardGuard } from '../hooks/useDiscardGuard';
import { setActiveLanguage } from '../i18n';
import { doubleTap } from '../testing/doubleTap';
import { heldStyleOf } from '../testing/pressableStyleOf';
import { makeStyles } from '../theme/styles';
import ReportScreen from './ReportScreen';

jest.mock('react-native-safe-area-context', () => mockSafeAreaContext);
// The question before something half-written is left, at its own seam: `useDiscardGuard.test.tsx` runs it
// against the real router. What is this screen's is what counts as written, and when it may go freely.
const mockLeaveFreely = jest.fn();
jest.mock('../hooks/useDiscardGuard', () => ({ useDiscardGuard: jest.fn(() => mockLeaveFreely) }));
jest.mock('../cloud/useAuthSession', () => ({ useAuthSession: jest.fn() }));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), canGoBack: jest.fn(), replace: jest.fn() },
  useFocusEffect: jest.fn(),
}));
jest.mock('../db/usePlaceRow', () => ({ usePlaceRow: jest.fn() }));
jest.mock('../db/useDiveRegions', () => ({ useDiveRegions: jest.fn() }));
jest.mock('../db/useSuspended', () => ({ useSuspended: jest.fn() }));
jest.mock('../db/reportQueue', () => ({ queueReport: jest.fn() }));
jest.mock('../hooks/useKeyboardShown', () => ({ useKeyboardShown: jest.fn(() => false) }));

/** What the screen last told the guard. */
const guard = () => (useDiscardGuard as jest.Mock).mock.lastCall![0] as DiscardGuard;
const mockAuth = useAuthSession as jest.MockedFunction<typeof useAuthSession>;
const mockRow = usePlaceRow as jest.MockedFunction<typeof usePlaceRow>;
const mockRegions = useDiveRegions as jest.MockedFunction<typeof useDiveRegions>;
const mockSuspended = useSuspended as jest.MockedFunction<typeof useSuspended>;
const mockQueue = queueReport as jest.MockedFunction<typeof queueReport>;

const site = (over: Record<string, unknown> = {}) =>
  ({
    id: 's1',
    name: 'Blue Hole',
    country: 'HR',
    regionId: 'r1',
    status: 'active',
    rejectedAt: null,
    createdBy: 'someone-else',
    dirty: false,
    ...over,
  }) as unknown as NonNullable<ReturnType<typeof usePlaceRow>['place']>;

const centre = (over: Record<string, unknown> = {}) => site({ id: 'c1', name: 'Dive Shop', regionId: null, ...over });

const HEAD = 'Only Ponor reads your report, and we look at every one.';
const SEND = 'Send report';
const NOTHING = 'Choose what’s wrong to send it.';
const NEEDS_NOTE = 'Say what it is in the note to send it.';

/** A pressable's own disabled flag, read from its accessibility state. */
const sendButton = () => screen.getByRole('button', { name: SEND });
const quiet = () => sendButton().props.accessibilityState?.disabled === true;
/** Whether it looks it, too: the app's 0.35 for what is not possible yet. */
const dimmed = () => [sendButton().props.style].flat(5).includes(makeStyles('light').controlWaiting);

beforeEach(() => {
  jest.clearAllMocks();
  (router.canGoBack as jest.Mock).mockReturnValue(true);
  mockAuth.mockReturnValue({ session: { user: { id: 'me' } }, resolved: true } as never);
  mockRow.mockReturnValue({ place: site(), resolved: true });
  mockRegions.mockReturnValue({
    regions: [],
    byId: new Map([['r1', { id: 'r1', name: 'Istria' }]]),
    resolved: true,
    error: undefined,
  } as never);
  mockSuspended.mockReturnValue(false);
  mockQueue.mockResolvedValue('q1');
  takeSuggestionSent('s1');
});

it("shows the place's name and region and the head line", async () => {
  await render(<ReportScreen kind="site" id="s1" />);
  expect(screen.getByText('Blue Hole')).toBeTruthy();
  expect(screen.getByText('Croatia · Istria')).toBeTruthy();
  expect(screen.getByText(HEAD)).toBeTruthy();
  expect(screen.getByText('What’s wrong')).toBeTruthy();
  expect(screen.getByText('Offensive')).toBeTruthy();
  expect(screen.getByText('Spam or ads')).toBeTruthy();
  expect(screen.getByText('Personal details')).toBeTruthy();
  expect(screen.getByText('Something else')).toBeTruthy();
  expect(screen.getByText('The facts are wrong — the pin, the depth? Suggest a correction instead.')).toBeTruthy();
});

it('a centre shows its country under the name', async () => {
  mockRow.mockReturnValue({ place: centre(), resolved: true });
  await render(<ReportScreen kind="center" id="c1" />);
  expect(screen.getByText('Dive Shop')).toBeTruthy();
  expect(screen.getByText('Croatia')).toBeTruthy();
  expect(screen.getByText('Report this centre')).toBeTruthy();
});

it('Send report is quiet with report.nothing until a reason is chosen', async () => {
  await render(<ReportScreen kind="site" id="s1" />);
  expect(screen.getByText(NOTHING)).toBeTruthy();
  expect(quiet()).toBe(true);
  expect(dimmed()).toBe(true);
  await fireEvent.press(screen.getByText('Spam or ads'));
  expect(screen.queryByText(NOTHING)).toBeNull();
  expect(quiet()).toBe(false);
  expect(dimmed()).toBe(false);
});

it('Something else needs a note (report.needsNote)', async () => {
  await render(<ReportScreen kind="site" id="s1" />);
  expect(screen.getByLabelText('Note').props.placeholder).toBe('optional');
  await fireEvent.press(screen.getByText('Something else'));
  expect(screen.getByText(NEEDS_NOTE)).toBeTruthy();
  expect(quiet()).toBe(true);
  expect(screen.getByLabelText('Note').props.placeholder).toBe('required');
  await fireEvent.changeText(screen.getByLabelText('Note'), '   ');
  expect(quiet()).toBe(true);
  await fireEvent.changeText(screen.getByLabelText('Note'), 'Rude text');
  expect(screen.queryByText(NEEDS_NOTE)).toBeNull();
  expect(quiet()).toBe(false);
});

it('sends: queues the report, marks the place, goes back', async () => {
  await render(<ReportScreen kind="site" id="s1" />);
  await fireEvent.press(screen.getByText('Personal details'));
  await fireEvent.changeText(screen.getByLabelText('Note'), '  A phone number in the text  ');
  await fireEvent.press(sendButton());
  expect(mockQueue).toHaveBeenCalledWith(expect.anything(), {
    kind: 'site',
    placeId: 's1',
    reason: 'personal',
    note: 'A phone number in the text',
  });
  expect(router.back).toHaveBeenCalledTimes(1);
  // The place's page takes the mark once.
  expect(takeSuggestionSent('s1')).toBe('reported');
  expect(takeSuggestionSent('s1')).toBeNull();
});

/** Two taps before the first one's render: without the synchronous ref each queues the report and
 * goes back, and the second back pops the place's page. The taps land with no render between them
 * (`doubleTap`), so the second meets the button as the first found it, and only the ref turns it away. */
it('sends once and goes back once for a double tap', async () => {
  let resolve = () => {};
  mockQueue.mockImplementation(() => new Promise<string>((r) => { resolve = () => { r('q1'); }; }));
  await render(<ReportScreen kind="site" id="s1" />);
  await fireEvent.press(screen.getByText('Spam or ads'));
  await doubleTap(sendButton());
  await act(async () => {
    resolve();
  });
  expect(mockQueue).toHaveBeenCalledTimes(1);
  expect(router.back).toHaveBeenCalledTimes(1);
});

// #153: the report is written to the phone and the next sync sends it, so nobody is kept waiting and
// no ring turns. The button is shut while the write is out, and drawn as it is: it is over at once.
it('shows no ring while the report is written to the phone', async () => {
  let resolve = () => {};
  mockQueue.mockImplementation(() => new Promise<string>((r) => { resolve = () => { r('q1'); }; }));
  await render(<ReportScreen kind="site" id="s1" />);
  await fireEvent.press(screen.getByText('Spam or ads'));
  await fireEvent.press(sendButton());
  expect(sendButton().props.accessibilityState).toEqual({ disabled: true, busy: false });
  expect(screen.queryByTestId('busy-ring')).toBeNull();
  expect(dimmed()).toBe(false);
  await act(async () => {
    resolve();
  });
});

it('a write that fails keeps the page, and Send can be pressed again', async () => {
  mockQueue.mockRejectedValueOnce(new Error('disk full'));
  await render(<ReportScreen kind="site" id="s1" />);
  await fireEvent.press(screen.getByText('Spam or ads'));
  await fireEvent.press(sendButton());
  expect(router.back).not.toHaveBeenCalled();
  expect(quiet()).toBe(false);
  await fireEvent.press(sendButton());
  expect(mockQueue).toHaveBeenCalledTimes(2);
  expect(router.back).toHaveBeenCalledTimes(1);
});

it('an empty note goes as null', async () => {
  await render(<ReportScreen kind="site" id="s1" />);
  await fireEvent.press(screen.getByText('Spam or ads'));
  await fireEvent.press(sendButton());
  expect(mockQueue).toHaveBeenCalledWith(expect.anything(), { kind: 'site', placeId: 's1', reason: 'spam', note: null });
});

it('a place that is not public shows report.gone and only Cancel', async () => {
  const gone = 'This place is no longer in the community catalogue, so there is nothing to report.';
  // Not in the catalogue.
  mockRow.mockReturnValue({ place: null, resolved: true });
  const first = await render(<ReportScreen kind="site" id="s1" />);
  expect(screen.getByText(gone)).toBeTruthy();
  expect(screen.getByText('‹ Cancel')).toBeTruthy();
  expect(screen.queryByText(SEND)).toBeNull();
  await first.unmount();

  // The diver's own place in review.
  mockRow.mockReturnValue({ place: site({ status: 'pending', createdBy: 'me' }), resolved: true });
  await render(<ReportScreen kind="site" id="s1" />);
  expect(screen.getByText(gone)).toBeTruthy();
  expect(screen.queryByText(SEND)).toBeNull();
});

it('says nothing until the read has answered', async () => {
  mockRow.mockReturnValue({ place: null, resolved: false });
  await render(<ReportScreen kind="site" id="s1" />);
  expect(screen.queryByText(/nothing to report/)).toBeNull();
  expect(screen.queryByText(SEND)).toBeNull();
});

it('a suspended diver sees Send report quiet with report.off naming the address', async () => {
  mockSuspended.mockReturnValue(true);
  await render(<ReportScreen kind="site" id="s1" />);
  const off = `Reports are off for your account. If something here is wrong, write to ${SUPPORT_EMAIL}.`;
  expect(screen.getByText(off)).toBeTruthy();
  await fireEvent.press(screen.getByText('Spam or ads'));
  expect(screen.getByText(off)).toBeTruthy();
  expect(quiet()).toBe(true);
  await fireEvent.press(sendButton());
  expect(mockQueue).not.toHaveBeenCalled();
});

it('a guest who got here by a stale link sees report.guestLine and cannot send', async () => {
  mockAuth.mockReturnValue({ session: null, resolved: true } as never);
  await render(<ReportScreen kind="site" id="s1" />);
  expect(screen.getByText('Reports come from signed-in divers.')).toBeTruthy();
  await fireEvent.press(screen.getByText('Spam or ads'));
  expect(quiet()).toBe(true);
  await fireEvent.press(sendButton());
  expect(mockQueue).not.toHaveBeenCalled();
});

it('renders the Czech words', async () => {
  setActiveLanguage('cs');
  try {
    mockSuspended.mockReturnValue(true);
    await render(<ReportScreen kind="site" id="s1" />);
    expect(screen.getByText('Hlášení čte jen Ponor a podíváme se na každé.')).toBeTruthy();
    expect(screen.getByText('Co je špatně')).toBeTruthy();
    expect(screen.getByText('Spam nebo reklama')).toBeTruthy();
    expect(screen.getByText('Odeslat hlášení')).toBeTruthy();
    expect(screen.getByText(`Hlášení máte vypnutá. Pokud je tu něco špatně, napište na ${SUPPORT_EMAIL}.`)).toBeTruthy();
  } finally {
    // The screen is still mounted: the language change repaints it, inside act.
    await act(async () => setActiveLanguage('en'));
  }
});

// #5: ‹ Cancel is a header word and *Send report* the inverted primary button; held, both dim.
it('dims a held Cancel and a held Send report', async () => {
  await render(<ReportScreen kind="site" id="s1" />);
  await fireEvent.press(screen.getByText('Spam or ads'));
  expect(heldStyleOf(screen.getByRole('button', { name: 'Leave without saving' })).opacity).toBe(0.7);
  expect(heldStyleOf(sendButton()).opacity).toBe(0.7);
});

// #143: the rail is on this page, so it is one press from any tab.
it('asks before a report with anything in it is left, and not once it is sent', async () => {
  await render(<ReportScreen kind="site" id="s1" />);
  expect(guard()).toMatchObject({ dirty: false, subject: 'report' });
  await fireEvent.changeText(screen.getByLabelText('Note'), 'The pin is in a field.');
  expect(guard().dirty).toBe(true);
  await fireEvent.changeText(screen.getByLabelText('Note'), '  ');
  expect(guard().dirty).toBe(false);
  await fireEvent.press(screen.getByText('Spam or ads'));
  expect(guard().dirty).toBe(true);
  mockLeaveFreely.mockImplementationOnce(() => expect(router.back).not.toHaveBeenCalled());
  await fireEvent.press(sendButton());
  expect(mockLeaveFreely).toHaveBeenCalledTimes(1);
  expect(router.back).toHaveBeenCalledTimes(1);
});

// #177: reloaded in the browser, or opened by its address, the page has nothing under it, and a bare
// `router.back()` did nothing.
describe('with nothing under the page', () => {
  beforeEach(() => {
    (router.canGoBack as jest.Mock).mockReturnValue(false);
  });

  it('Cancel opens the place', async () => {
    await render(<ReportScreen kind="site" id="s1" />);
    await fireEvent.press(screen.getByLabelText('Leave without saving'));
    expect(router.replace).toHaveBeenCalledWith('/site/s1');
    expect(router.back).not.toHaveBeenCalled();
  });

  it('Cancel opens the place where there is nothing to report, too', async () => {
    mockRow.mockReturnValue({ place: null, resolved: true });
    await render(<ReportScreen kind="center" id="c1" />);
    await fireEvent.press(screen.getByLabelText('Leave without saving'));
    expect(router.replace).toHaveBeenCalledWith('/center/c1');
  });

  it('a sent report opens the place, freely', async () => {
    mockLeaveFreely.mockImplementationOnce(() => expect(router.replace).not.toHaveBeenCalled());
    mockRow.mockReturnValue({ place: centre(), resolved: true });
    await render(<ReportScreen kind="center" id="c1" />);
    await fireEvent.press(screen.getByText('Spam or ads'));
    await fireEvent.press(sendButton());
    expect(mockLeaveFreely).toHaveBeenCalledTimes(1);
    expect(router.replace).toHaveBeenCalledTimes(1);
    expect(router.replace).toHaveBeenCalledWith('/center/c1');
    expect(router.back).not.toHaveBeenCalled();
  });
});
