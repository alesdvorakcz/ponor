import { act, fireEvent, render, type RenderResult } from '@testing-library/react-native';
import mockSafeAreaContext from 'react-native-safe-area-context/jest/mock';
import * as Linking from 'expo-linking';

import { openAuthLink, setNewPassword, type OpenedLink } from '../cloud/auth';
import { authLinkState, setAuthLinkState } from '../cloud/authLinkState';
import { linkPage, setLinkPage } from '../cloud/linkPage';
import { useAuthSession } from '../cloud/useAuthSession';
import { dropLinkFromAddress, onTurnedAway } from '../platform/linkTab';
import { useNewPasswordOwed } from '../platform/newPasswordOwed';
import { OpenElsewhere } from './OpenElsewhere';

jest.mock('react-native-safe-area-context', () => mockSafeAreaContext);
jest.mock('expo-linking', () => ({ getInitialURL: jest.fn() }));
jest.mock('../platform/linkTab', () => ({ dropLinkFromAddress: jest.fn(), onTurnedAway: jest.fn() }));
jest.mock('../platform/newPasswordOwed', () => ({ useNewPasswordOwed: jest.fn() }));
jest.mock('../cloud/useAuthSession', () => ({ useAuthSession: jest.fn() }));
jest.mock('../cloud/auth', () => ({ ...jest.requireActual('../cloud/auth'), openAuthLink: jest.fn(), setNewPassword: jest.fn() }));

const CLIENT = { itIsTheFakeClient: true };
let mockCloud: unknown = { configured: true, client: CLIENT };
jest.mock('../cloud/supabase', () => ({
  get cloud() {
    return mockCloud;
  },
}));

const getInitialURL = Linking.getInitialURL as jest.Mock;
const open = openAuthLink as unknown as jest.Mock;
const owed = useNewPasswordOwed as jest.Mock;
const onAway = onTurnedAway as jest.Mock;
const stopListening = jest.fn();

const ELSEWHERE = 'Ponor is open in another tab. Close it, and your logbook opens here.';
const WHERE = 'Your logbook is open in another tab. Carry on there, or close it and it opens here.';
const LINK = 'https://ponor.app/?code=abc';
const SESSION = { access_token: 'fake', user: { id: 'jana', email: 'jana@example.com' } };
const OPENED = { kind: 'opened', session: SESSION, recovery: false } as unknown as OpenedLink;
const RECOVERY = { ...OPENED, recovery: true } as OpenedLink;

const signedInAs = (session: typeof SESSION | null) => (useAuthSession as jest.Mock).mockReturnValue({ session, resolved: true });
const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 0))));

/** The tab opened at `url`; the session is there as soon as a link has made it. */
async function show(url: string) {
  getInitialURL.mockResolvedValue(url);
  const t = await render(<OpenElsewhere scheme="dark" />);
  await settle();
  return t;
}
const says = (t: RenderResult, ...texts: string[]) => texts.forEach((text) => expect(t.getByText(text)).toBeTruthy());
const field = (t: RenderResult) => t.getByLabelText('New password');

beforeEach(() => {
  jest.clearAllMocks();
  mockCloud = { configured: true, client: CLIENT };
  setAuthLinkState({ kind: 'idle' });
  setLinkPage({ showing: false, holding: false });
  owed.mockReturnValue('none');
  onAway.mockReturnValue(stopListening);
  signedInAs(null);
  open.mockImplementation(async () => {
    signedInAs(SESSION);
    return OPENED;
  });
});

describe('a second tab, while another holds the logbook', () => {
  it('opened plainly, says where the logbook is and does nothing (#26)', async () => {
    const t = await show('https://ponor.app/');
    says(t, ELSEWHERE);
    expect(open).not.toHaveBeenCalled();
    expect(linkPage()).toEqual({ showing: false, holding: false });
  });

  it('uses no link in a build with no backend', async () => {
    mockCloud = { configured: false, missing: ['EXPO_PUBLIC_SUPABASE_URL'] };
    const t = await show(LINK);
    says(t, ELSEWHERE);
    expect(open).not.toHaveBeenCalled();
  });
});

describe('opened by a mail’s link (#173)', () => {
  it('uses the link itself, and says the address is confirmed and where the logbook is', async () => {
    const t = await show(LINK);
    expect(open).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledWith(CLIENT, LINK);
    says(t, 'Email confirmed', 'You’re signed in, and your dives back up to this account.', 'jana@example.com', WHERE);
    expect(dropLinkFromAddress).toHaveBeenCalledTimes(1);
    expect(authLinkState()).toEqual({ kind: 'signedIn', adopted: 0, replaced: null });
    // The app, when the logbook comes to this tab, opens on the account screen.
    expect(linkPage()).toEqual({ showing: true, holding: false });
  });

  it('has the app wait while the link is being used, and says so', async () => {
    let answer: (opened: OpenedLink) => void = () => {};
    open.mockReturnValue(new Promise<OpenedLink>((resolve) => (answer = resolve)));
    const t = await show(LINK);
    says(t, 'Signing you in…');
    expect(linkPage()).toEqual({ showing: true, holding: true });
    expect(dropLinkFromAddress).not.toHaveBeenCalled();
    signedInAs(SESSION);
    await act(async () => answer(OPENED));
    expect(linkPage()).toEqual({ showing: true, holding: false });
  });

  it('offers no way back and no sign-out: nothing is behind this page, and it has no logbook to erase', async () => {
    const t = await show(LINK);
    expect(t.queryByText('‹ Back')).toBeNull();
    expect(t.queryByText('Sign out')).toBeNull();
  });

  it('says why a link did not work, and where to go on', async () => {
    open.mockResolvedValue({ kind: 'failed', message: 'That link has expired. Ask for a new one.', used: true });
    const t = await show(LINK);
    says(t, 'That link doesn’t work', 'That link has expired. Ask for a new one.', WHERE);
    expect(dropLinkFromAddress).toHaveBeenCalledTimes(1);
    expect(linkPage()).toEqual({ showing: true, holding: false });
  });

  // Nothing is used up, so the link stays in the address: this page tries it again, and so does the
  // app if the logbook comes to this tab first.
  it('keeps a link the server never answered about, and tries it again on request', async () => {
    open.mockResolvedValueOnce({ kind: 'failed', message: 'Couldn’t reach the server', used: false });
    const t = await show(LINK);
    says(t, 'No answer from the server', 'The link hasn’t been used yet. Check your connection and try again.');
    expect(dropLinkFromAddress).not.toHaveBeenCalled();
    expect(authLinkState()).toEqual({ kind: 'idle' });
    expect(linkPage()).toEqual({ showing: false, holding: false });

    await fireEvent.press(t.getByLabelText('Try again'));
    await settle();
    says(t, 'Email confirmed');
    expect(open).toHaveBeenCalledTimes(2);
  });

  it('goes back to the plain sentence when the diver signs out in the other tab', async () => {
    const t = await show(LINK);
    signedInAs(null);
    await t.rerender(<OpenElsewhere scheme="dark" />);
    says(t, ELSEWHERE);
  });
});

describe('after a reset link (#173)', () => {
  beforeEach(() => {
    open.mockImplementation(async () => {
      signedInAs(SESSION);
      return RECOVERY;
    });
  });

  it('asks for the new password, and says nothing about tabs until it is saved', async () => {
    const t = await show(LINK);
    says(t, 'jana@example.com');
    expect(field(t)).toBeTruthy();
    expect(t.queryByText(WHERE)).toBeNull();
  });

  it('has the app wait only while a password is typed and not saved', async () => {
    const t = await show(LINK);
    expect(linkPage()).toEqual({ showing: true, holding: false });
    await fireEvent.changeText(field(t), 'correct horse');
    expect(linkPage()).toEqual({ showing: true, holding: true });
    await fireEvent.changeText(field(t), '');
    expect(linkPage()).toEqual({ showing: true, holding: false });
  });

  it('saves it, and says so and where the logbook is', async () => {
    (setNewPassword as jest.Mock).mockResolvedValue({ ok: true });
    const t = await show(LINK);
    await fireEvent.changeText(field(t), 'correct horse');
    await fireEvent.press(t.getByLabelText('Save password'));
    await settle();
    expect(setNewPassword).toHaveBeenCalledWith(CLIENT, 'correct horse');
    says(t, 'Password changed', 'jana@example.com', WHERE);
    expect(authLinkState()).toEqual({ kind: 'passwordChanged' });
    expect(linkPage()).toEqual({ showing: true, holding: false });
  });

  it('still asks after a reload, when the link is gone from the address', async () => {
    signedInAs(SESSION);
    owed.mockReturnValue('owed');
    const t = await show('https://ponor.app/');
    expect(field(t)).toBeTruthy();
    expect(open).not.toHaveBeenCalled();
    expect(linkPage().showing).toBe(true);
  });

  it('stops asking once the other tab has saved it', async () => {
    const t = await show(LINK);
    owed.mockReturnValue('saved');
    await t.rerender(<OpenElsewhere scheme="dark" />);
    says(t, 'Password changed', WHERE);
  });
});

describe('turned away by the tab with the logbook (#115, #173)', () => {
  const REASON =
    'The logbook in the other tab belongs to another account, and changes in it were never sent. Go to that tab to decide what happens to it.';
  const turnAway = () => act(async () => (onAway.mock.calls[0]?.[0] as () => void)());

  it('says the sign-in did not hold, and which tab decides', async () => {
    const t = await show(LINK);
    signedInAs(null);
    await turnAway();
    says(t, 'Not signed in', REASON);
    expect(t.queryByText(WHERE)).toBeNull();
    // Nothing of the ended sign-in waits for whoever signs in here next.
    expect(authLinkState()).toEqual({ kind: 'idle' });
  });

  // The session reaches the other tab before this one has its answer, so its word may come first.
  it('says so even when the other tab is quicker than the link', async () => {
    let answer: (opened: OpenedLink) => void = () => {};
    open.mockReturnValue(new Promise<OpenedLink>((resolve) => (answer = resolve)));
    const t = await show(LINK);
    await turnAway();
    await act(async () => answer(OPENED));
    says(t, 'Not signed in', REASON);
    expect(authLinkState()).toEqual({ kind: 'idle' });
  });

  it('does not concern a tab that was opened plainly, and is listened for no longer than the page lasts', async () => {
    const t = await show('https://ponor.app/');
    await turnAway();
    says(t, ELSEWHERE);
    await t.unmount();
    expect(stopListening).toHaveBeenCalled();
  });
});
