import { act, fireEvent, render, type RenderResult } from '@testing-library/react-native';
import mockSafeAreaContext from 'react-native-safe-area-context/jest/mock';
import * as Linking from 'expo-linking';

import { openAuthLink, setNewPassword, type OpenedLink } from '../cloud/auth';
import { authLinkState, setAuthLinkState } from '../cloud/authLinkState';
import { linkPage, setLinkPage } from '../cloud/linkPage';
import { useAuthSession } from '../cloud/useAuthSession';
import { dropLinkFromAddress, linkUsedHere, onLookedAt, turnedAwaySince, useTurnedAwayAt } from '../platform/linkTab';
import { forgetNewPassword, newPasswordSaved, useNewPasswordOwed } from '../platform/newPasswordOwed';
import { OpenElsewhere } from './OpenElsewhere';

jest.mock('react-native-safe-area-context', () => mockSafeAreaContext);
jest.mock('expo-linking', () => ({ getInitialURL: jest.fn() }));
jest.mock('../platform/linkTab', () => ({ dropLinkFromAddress: jest.fn(), linkUsedHere: jest.fn(() => false), turnedAwaySince: jest.fn(), useTurnedAwayAt: jest.fn(), onLookedAt: jest.fn() }));
jest.mock('../platform/newPasswordOwed', () => ({ useNewPasswordOwed: jest.fn(), forgetNewPassword: jest.fn(), newPasswordSaved: jest.fn(), holdNewPassword: jest.fn() }));
jest.mock('../cloud/useAuthSession', () => ({ useAuthSession: jest.fn() }));
jest.mock('../cloud/auth', () => ({ ...jest.requireActual('../cloud/auth'), openAuthLink: jest.fn(), setNewPassword: jest.fn() }));

/** What the browser's store holds, which the tab reads again when it is looked at. */
let mockStored: unknown = null;
let mockUnread: unknown = null;
const CLIENT = { auth: { getSession: async () => ({ data: { session: mockStored }, error: mockUnread }) } };
let mockCloud: unknown = { configured: true, client: CLIENT };
jest.mock('../cloud/supabase', () => ({
  get cloud() {
    return mockCloud;
  },
}));

const getInitialURL = Linking.getInitialURL as jest.Mock;
const open = openAuthLink as unknown as jest.Mock;
const owed = useNewPasswordOwed as jest.Mock;
const awayAt = useTurnedAwayAt as jest.Mock;
const looked = onLookedAt as jest.Mock;
const stopListening = jest.fn();

const ELSEWHERE = 'Ponor is open in another tab. Close it, and your logbook opens here.';
const WHERE = 'Your logbook is open in another tab. Carry on there, or close it and it opens here.';
const LINK = 'https://ponor.app/?code=abc';
const SESSION = { access_token: 'fake', user: { id: 'jana', email: 'jana@example.com' } };
const OPENED = { kind: 'opened', session: SESSION, recovery: false } as unknown as OpenedLink;
const RECOVERY = { ...OPENED, recovery: true } as OpenedLink;

const PETR = { access_token: 'fake', user: { id: 'petr', email: 'petr@example.com' } };
function signedInAs(session: typeof SESSION | null) {
  (useAuthSession as jest.Mock).mockReturnValue({ session, resolved: true });
  mockStored = session;
}
/** The browser's record, as `newPasswordOwed.web.ts` keeps it: an account's, and nobody else's. */
const owes = (user: string | null, state: 'owed' | 'saved' = 'owed') => owed.mockImplementation((id: string | null) => (id !== null && id === user ? state : 'none'));
const again = (t: RenderResult) => t.rerender(<OpenElsewhere scheme="dark" />);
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
  owes(null);
  awayAt.mockReturnValue(0);
  mockUnread = null;
  looked.mockReturnValue(stopListening);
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
  it('leaves alone a link this tab used before a reload', async () => {
    (linkUsedHere as jest.Mock).mockReturnValueOnce(true);
    says(await show(LINK), ELSEWHERE);
    expect(open).not.toHaveBeenCalled();
  });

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

  it('says the address is confirmed when the link came too late to sign in (#176)', async () => {
    const message = 'Your email is confirmed, but the link came too late to sign you in. Sign in with your password.';
    open.mockResolvedValue({ kind: 'failed', message, used: true, confirmed: true });
    const t = await show(LINK);
    says(t, 'Email confirmed', message, WHERE);
    expect(t.queryByText('That link doesn’t work')).toBeNull();
  });

  // Nobody knows whose the link was, so it is not said to be the account signed in next door.
  it('says the same, and names no account, while somebody is signed in (#176)', async () => {
    const message = 'Your email is confirmed, but the link came too late to sign you in. Sign in with your password.';
    open.mockResolvedValue({ kind: 'failed', message, used: true, confirmed: true });
    signedInAs(PETR);
    const t = await show(LINK);
    says(t, 'Email confirmed', message, WHERE);
    expect(t.queryByText('petr@example.com')).toBeNull();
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
    await again(t);
    says(t, ELSEWHERE);
    expect(linkPage().showing).toBe(false);
  });

  // Found in review: the page is about the account its link signed in, not whoever signs in next.
  it('does not tell the next account to sign in that its address is confirmed', async () => {
    const t = await show(LINK);
    signedInAs(PETR);
    await again(t);
    says(t, ELSEWHERE);
    // And leaves nothing behind for the app to say when it opens here.
    await t.unmount();
    expect(authLinkState()).toEqual({ kind: 'idle' });
  });

  // The broadcast that tells every tab of a sign-out may never reach one that was asleep.
  it('reads again whether anybody is signed in when the diver comes back to it', async () => {
    const t = await show(LINK);
    mockStored = null;
    await act(async () => (looked.mock.calls[0]?.[0] as () => void)());
    says(t, ELSEWHERE);
    await t.unmount();
    expect(stopListening).toHaveBeenCalled();
  });

  // auth-js answers no session for one it could not renew too, as with no signal, and says why.
  it('does not take a session that could not be read for a sign-out', async () => {
    const t = await show(LINK);
    mockStored = null;
    mockUnread = new Error('Failed to fetch');
    await act(async () => (looked.mock.calls[0]?.[0] as () => void)());
    says(t, 'Email confirmed', 'jana@example.com');
  });

  // A link works once. Pressed again in the mail, it is refused, and the diver is signed in all along.
  it('says a link has been used, not to sign in, when the diver already is', async () => {
    open.mockResolvedValue({ kind: 'failed', message: 'That link has expired. Ask for a new one.', used: true });
    signedInAs(SESSION);
    const t = await show(LINK);
    says(t, 'That link doesn’t work', 'It works once, and it has been used or has run out. You’re signed in all the same.', 'jana@example.com', WHERE);
    expect(t.queryByText('That link has expired. Ask for a new one.')).toBeNull();
  });
});

describe('after a reset link (#173)', () => {
  beforeEach(() => {
    open.mockImplementation(async () => {
      signedInAs(SESSION);
      owes('jana');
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
    (newPasswordSaved as jest.Mock).mockImplementation((id: string) => owes(id, 'saved'));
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
    owes('jana');
    const t = await show('https://ponor.app/');
    expect(field(t)).toBeTruthy();
    expect(open).not.toHaveBeenCalled();
    expect(linkPage().showing).toBe(true);
  });

  // Found in review: after a reload only the record knows of the reset. Saved there first, the page had
  // nothing to say for a moment, and the app took that moment to open on the dives.
  it('has the password to speak of before the record is settled, also after a reload', async () => {
    (setNewPassword as jest.Mock).mockResolvedValue({ ok: true });
    let saidThen: unknown;
    (newPasswordSaved as jest.Mock).mockImplementation((id: string) => {
      saidThen = authLinkState();
      owes(id, 'saved');
    });
    signedInAs(SESSION);
    owes('jana');
    const t = await show('https://ponor.app/');
    await fireEvent.changeText(field(t), 'correct horse');
    await fireEvent.press(t.getByLabelText('Save password'));
    await settle();
    expect(newPasswordSaved).toHaveBeenCalledWith('jana');
    expect(saidThen).toEqual({ kind: 'passwordChanged' });
    says(t, 'Password changed', WHERE);
    expect(linkPage()).toEqual({ showing: true, holding: false });
  });

  it('stops asking once the other tab has saved it', async () => {
    const t = await show(LINK);
    owes('jana', 'saved');
    await again(t);
    says(t, 'Password changed', WHERE);
  });

  // Found in review: the form would have changed the next account's password.
  it('never asks the next account to sign in for a new password', async () => {
    const t = await show(LINK);
    owes(null);
    signedInAs(PETR);
    await again(t);
    says(t, ELSEWHERE);
    expect(t.queryByLabelText('New password')).toBeNull();
    expect(linkPage()).toEqual({ showing: false, holding: false });
  });

  // Found in review: the page was closed before the password was saved, and the mail's button pressed
  // again. The link is used up; the form is not.
  it('still asks when the link is pressed again and refused', async () => {
    open.mockResolvedValue({ kind: 'failed', message: 'That link has expired. Ask for a new one.', used: true });
    signedInAs(SESSION);
    owes('jana');
    const t = await show(LINK);
    expect(field(t)).toBeTruthy();
    expect(t.queryByText('That link doesn’t work')).toBeNull();
  });
});

describe('turned away by the tab with the logbook (#115, #173)', () => {
  const REASON =
    'The logbook in the other tab belongs to another account, and changes in it were never sent. Go to that tab to decide what happens to it.';
  /** The other tab's word: which account, and when. */
  const turnAway = (userId: string, at = Date.now()) => awayAt.mockImplementation((id: string | null) => (id === userId ? at : 0));

  it('says the sign-in did not hold, and which tab decides', async () => {
    const t = await show(LINK);
    signedInAs(null);
    turnAway('jana');
    await again(t);
    says(t, 'Not signed in', REASON);
    expect(t.queryByText(WHERE)).toBeNull();
    // Nothing of the ended sign-in waits for whoever signs in here next.
    expect(authLinkState()).toEqual({ kind: 'idle' });
    // The tab that turned it away has settled the record; a newer one may be another tab's by now.
    expect(forgetNewPassword).not.toHaveBeenCalled();
  });

  // Found in review: the diver removed that logbook and signed in, and this page still sent them to
  // decide what happens to it.
  it('takes it back once the other tab has taken the account after all', async () => {
    const t = await show(LINK);
    signedInAs(null);
    turnAway('jana');
    await again(t);
    says(t, 'Not signed in');
    awayAt.mockReturnValue(0);
    signedInAs(SESSION);
    await again(t);
    says(t, ELSEWHERE);
  });

  // The session reaches the other tab before this one has its answer, so its word may come first.
  it('says so even when the other tab is quicker than the link, and takes back what the link left', async () => {
    let answer: (opened: OpenedLink) => void = () => {};
    open.mockReturnValue(new Promise<OpenedLink>((resolve) => (answer = resolve)));
    const t = await show(LINK);
    turnAway('jana');
    (turnedAwaySince as jest.Mock).mockReturnValueOnce(true);
    await act(async () => answer(RECOVERY));
    says(t, 'Not signed in', REASON);
    expect(authLinkState()).toEqual({ kind: 'idle' });
    expect(forgetNewPassword).toHaveBeenCalledWith('jana');
  });

  it('is not about an earlier sign-in, another account, or a tab that used no link', async () => {
    turnAway('jana', Date.now() - 60_000);
    const t = await show(LINK);
    says(t, 'Email confirmed');
    turnAway('petr');
    await again(t);
    says(t, 'Email confirmed');
    await t.unmount();
    setAuthLinkState({ kind: 'idle' });
    turnAway('jana');
    signedInAs(null);
    says(await show('https://ponor.app/'), ELSEWHERE);
  });
});
