import { act, render } from '@testing-library/react-native';
import * as Linking from 'expo-linking';
import { router } from 'expo-router';

import { dismissImportNotice, importNotice, leaveImportNotice, logbookChanges, type ImportReport } from '../db/importNotice';
import { completeAuthLink, type LinkOutcome } from './auth';
import { authLinkState, setAuthLinkState } from './authLinkState';
import { AuthLinks } from './AuthLinks';
import { setLinkPage } from './linkPage';
import { localLogbook } from './localLogbook';
import { leaveSignInNotice, signInNotice } from './signInNotice';
import { linkUsedHere } from '../platform/linkTab';
import { useAuthSession } from './useAuthSession';

jest.mock('expo-linking', () => ({ getInitialURL: jest.fn(), addEventListener: jest.fn() }));
jest.mock('../platform/linkTab', () => ({ ...jest.requireActual('../platform/linkTab'), linkUsedHere: jest.fn(() => false) }));
jest.mock('./useAuthSession', () => ({ useAuthSession: jest.fn() }));
jest.mock('expo-router', () => ({ router: { navigate: jest.fn() } }));
jest.mock('./auth', () => ({ ...jest.requireActual('./auth'), completeAuthLink: jest.fn() }));

let mockCloud: unknown = { configured: true, client: { itIsTheFakeClient: true } };
jest.mock('./supabase', () => ({
  get cloud() {
    return mockCloud;
  },
}));

const getInitialURL = Linking.getInitialURL as jest.Mock;
const addEventListener = Linking.addEventListener as jest.Mock;
const navigate = router.navigate as jest.Mock;
const complete = completeAuthLink as unknown as jest.Mock;
const remove = jest.fn();

/** The handler the component registered for links that arrive while it is running. */
function linkListener(): (event: { url: string }) => void {
  const handler = addEventListener.mock.calls[0]?.[1];
  if (typeof handler !== 'function') throw new Error('no url listener registered');
  return handler as (event: { url: string }) => void;
}

/** Lets the outcome's promise and the state write after it run. */
async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

const signedInAs = (id: string | null, resolved = true) =>
  (useAuthSession as jest.Mock).mockReturnValue({ session: id === null ? null : { user: { id } }, resolved });

beforeEach(() => {
  signedInAs(null);
  mockCloud = { configured: true, client: { itIsTheFakeClient: true } };
  getInitialURL.mockResolvedValue(null);
  addEventListener.mockReturnValue({ remove });
  complete.mockResolvedValue({ kind: 'signedIn', adopted: 2, replaced: null } satisfies LinkOutcome);
  setAuthLinkState({ kind: 'idle' });
  setLinkPage({ showing: false, holding: false });
});

afterEach(() => {
  jest.clearAllMocks();
});

// The link in the confirmation or reset mail opens the app — cold, or while it is running —
// and the account screen is where its outcome is said.
it('takes a mail link the app was opened with to the account screen, and signs in with it', async () => {
  getInitialURL.mockResolvedValue('ponor://?code=abc');
  await render(<AuthLinks />);
  await settle();

  expect(navigate).toHaveBeenCalledWith('/account');
  expect(complete).toHaveBeenCalledWith({ itIsTheFakeClient: true }, 'ponor://?code=abc', localLogbook);
  expect(authLinkState()).toEqual({ kind: 'signedIn', adopted: 2, replaced: null });
});

it('does the same for a link that arrives while the app is open', async () => {
  await render(<AuthLinks />);
  await settle();
  let answer: (outcome: LinkOutcome) => void = () => {};
  complete.mockReturnValue(new Promise<LinkOutcome>((resolve) => (answer = resolve)));

  await act(() => linkListener()({ url: 'ponor://?code=r-1' }));
  // Said at once, before the network answers, so the screen the diver lands on is not a sign-in
  // form they might start typing into.
  expect(authLinkState()).toEqual({ kind: 'working' });
  answer({ kind: 'recovery', adopted: 0, replaced: null });
  await settle();

  expect(navigate).toHaveBeenCalledWith('/account');
  expect(authLinkState()).toEqual({ kind: 'recovery', adopted: 0, replaced: null });
});

// Every other link the app is opened with — its own routes, the development client's — is the
// router's business and none of this module's.
it('leaves every other link alone', async () => {
  getInitialURL.mockResolvedValue('exp+ponor://expo-development-client/?url=http%3A%2F%2F192.168.1.2%3A8081');
  await render(<AuthLinks />);
  await settle();
  await act(() => linkListener()({ url: 'ponor://account' }));
  await settle();

  expect(navigate).not.toHaveBeenCalled();
  expect(complete).not.toHaveBeenCalled();
  expect(authLinkState()).toEqual({ kind: 'idle' });
});

// A code is good once. The same link delivered twice — on launch and again as an event, which a
// platform may do — must not be exchanged twice, or the second attempt fails and its sentence
// replaces the first attempt's success.
it('uses one link once, however many times it is delivered', async () => {
  getInitialURL.mockResolvedValue('ponor://?code=abc');
  await render(<AuthLinks />);
  await settle();
  await act(() => linkListener()({ url: 'ponor://?code=abc' }));
  await settle();

  expect(complete).toHaveBeenCalledTimes(1);
});

it('says why a link could not be used', async () => {
  complete.mockResolvedValue({ kind: 'failed', message: 'That link has expired. Ask for a new one.' } satisfies LinkOutcome);
  getInitialURL.mockResolvedValue('ponor://?error_code=otp_expired');
  await render(<AuthLinks />);
  await settle();

  expect(authLinkState()).toEqual({ kind: 'failed', message: 'That link has expired. Ask for a new one.' });
});

// §1: a build with no backend behaves as if this file did not exist.
it('listens for nothing in a build with no backend', async () => {
  mockCloud = { configured: false, missing: ['EXPO_PUBLIC_SUPABASE_URL'] };
  await render(<AuthLinks />);
  await settle();

  expect(getInitialURL).not.toHaveBeenCalled();
  expect(addEventListener).not.toHaveBeenCalled();
});

it('stops listening when it goes', async () => {
  const t = await render(<AuthLinks />);
  await settle();
  await t.unmount();
  expect(remove).toHaveBeenCalledTimes(1);
});

// A browser tab opened by a mail's link while another had the logbook used the link by itself
// (`components/OpenElsewhere.tsx`, #173). When the other tab closes, the app opens here.
describe('the tab that used a link before it had the logbook', () => {
  it('opens the app where the link led, and uses nothing twice', async () => {
    setAuthLinkState({ kind: 'signedIn', adopted: 0, replaced: null });
    signedInAs('jana');
    setLinkPage({ showing: true, holding: false });
    // The used link still in the address, as it would be had the page failed to drop it.
    getInitialURL.mockResolvedValue('https://ponor.app/?code=abc');
    await render(<AuthLinks />);
    await settle();
    expect(navigate).toHaveBeenCalledWith('/account');
    expect(complete).not.toHaveBeenCalled();
    expect(authLinkState()).toEqual({ kind: 'signedIn', adopted: 0, replaced: null });
  });

  it('opens it where it always opens when there was no link', async () => {
    getInitialURL.mockResolvedValue('https://ponor.app/');
    await render(<AuthLinks />);
    await settle();
    expect(navigate).not.toHaveBeenCalled();
  });
});

// The used link is back in the address after a reload of the tab it opened (`platform/linkTab.web.ts`).
it('leaves a link this browser tab has already used alone', async () => {
  (linkUsedHere as jest.Mock).mockReturnValueOnce(true);
  getInitialURL.mockResolvedValue('https://ponor.app/?code=abc');
  await render(<AuthLinks />);
  await settle();
  expect(linkUsedHere).toHaveBeenCalledWith('https://ponor.app/?code=abc');
  expect(navigate).not.toHaveBeenCalled();
  expect(complete).not.toHaveBeenCalled();
});

// Found in review: one diver's reset erased a logbook and said so, the session ended by itself, and
// the next diver to sign in read that it was theirs that had.
describe('what a sign-in’s link said', () => {
  const PETR = { id: 'petr', email: 'petr@example.com' };
  const NEWS = [
    { kind: 'signedIn', adopted: 2, replaced: PETR },
    { kind: 'recovery', adopted: 0, replaced: null },
    { kind: 'passwordChanged', replaced: PETR },
    { kind: 'replaced', previous: PETR },
  ] as const;

  it.each(NEWS)('ends with its session: %j', async (news) => {
    signedInAs('jana');
    const t = await render(<AuthLinks />);
    await settle();
    await act(async () => setAuthLinkState(news));
    expect(authLinkState()).toEqual(news);
    signedInAs(null);
    await t.rerender(<AuthLinks />);
    expect(authLinkState()).toEqual({ kind: 'idle' });
  });

  // Before the session has been read, nobody signed in means nobody knows yet: the app may be opening
  // in the tab whose link has just signed the diver in.
  it.each(NEWS)('waits for the session to be read: %j', async (news) => {
    setAuthLinkState(news);
    signedInAs(null, false);
    const t = await render(<AuthLinks />);
    await settle();
    expect(authLinkState()).toEqual(news);
    signedInAs('jana');
    await t.rerender(<AuthLinks />);
    expect(authLinkState()).toEqual(news);
  });

  it.each([
    { kind: 'working' },
    { kind: 'failed', message: 'That link has expired. Ask for a new one.' },
    { kind: 'refused', previous: PETR, pending: 1, email: null, recovery: false },
  ] as const)('stays when it is about nobody being signed in: %j', async (news) => {
    signedInAs('jana');
    const t = await render(<AuthLinks />);
    await settle();
    await act(async () => setAuthLinkState(news));
    signedInAs(null);
    await t.rerender(<AuthLinks />);
    expect(authLinkState()).toEqual(news);
  });
});

// #152: what the form's sign-in left on the Dives list was about that session, and goes with it.
describe('what a sign-in left on the Dives list', () => {
  it('ends with its session', async () => {
    signedInAs('jana');
    const t = await render(<AuthLinks />);
    await settle();
    leaveSignInNotice({ adopted: 3, replaced: null });
    await t.rerender(<AuthLinks />);
    expect(signInNotice()).toEqual({ adopted: 3, replaced: null });
    signedInAs(null);
    await t.rerender(<AuthLinks />);
    expect(signInNotice()).toBeNull();
  });

  // Review of PR #195: a mail's link exchanged over a live session replaces it, with nobody signed out between.
  it('ends when another account’s session takes this one’s place', async () => {
    signedInAs('jana');
    const t = await render(<AuthLinks />);
    await settle();
    leaveSignInNotice({ adopted: 3, replaced: null });
    signedInAs('petr');
    await t.rerender(<AuthLinks />);
    expect(signInNotice()).toBeNull();
  });

  it('stays through the sign-in it is about, and while that session is renewed', async () => {
    signedInAs(null);
    const t = await render(<AuthLinks />);
    await settle();
    leaveSignInNotice({ adopted: 3, replaced: null });
    signedInAs('jana');
    await t.rerender(<AuthLinks />);
    expect(signInNotice()).toEqual({ adopted: 3, replaced: null });
    // A renewed session is a new object for the same account.
    signedInAs('jana');
    await t.rerender(<AuthLinks />);
    expect(signInNotice()).toEqual({ adopted: 3, replaced: null });
  });

  // Not known yet is not nobody: the app may be opening in the tab whose link has just signed the diver in.
  it('stays while the session has not been read', async () => {
    signedInAs(null, false);
    const t = await render(<AuthLinks />);
    await settle();
    leaveSignInNotice({ adopted: 3, replaced: null });
    signedInAs('jana');
    await t.rerender(<AuthLinks />);
    expect(signInNotice()).toEqual({ adopted: 3, replaced: null });
  });
});

// #163, the owner's call of 15 Dec: what an import left on the Dives list is about this phone's logbook,
// so it goes when that logbook does or another account's session comes. A session that ends by itself
// leaves the logbook where it is (review of PR #217); a sign-out erases it, and the erase puts the
// notice away (claim.test.ts).
describe('what an import left on the Dives list', () => {
  const IMPORTED: ImportReport = { kind: 'done', outcome: { imported: 3, alreadyThere: 0, failed: [] } };

  afterEach(() => {
    dismissImportNotice();
  });

  it('stays when the session ends by itself, since the logbook is still here', async () => {
    signedInAs('jana');
    const t = await render(<AuthLinks />);
    await settle();
    leaveImportNotice(IMPORTED);
    await t.rerender(<AuthLinks />);
    expect(importNotice()).toEqual(IMPORTED);
    const since = logbookChanges();
    signedInAs(null);
    await t.rerender(<AuthLinks />);
    expect(importNotice()).toEqual(IMPORTED);
    // An import or an export still on its way says what it did, too.
    expect(logbookChanges()).toBe(since);
  });

  it('ends when another account’s session takes this one’s place', async () => {
    signedInAs('jana');
    const t = await render(<AuthLinks />);
    await settle();
    leaveImportNotice(IMPORTED);
    signedInAs('petr');
    await t.rerender(<AuthLinks />);
    expect(importNotice()).toBeNull();
  });

  // Review of PR #201: an import still on its way when another account's session takes this one's place
  // answers about a logbook that is someone else's, and leaves nothing.
  it('leaves nothing from an import still on its way when the session is another account’s', async () => {
    signedInAs('jana');
    const t = await render(<AuthLinks />);
    await settle();
    const since = logbookChanges();
    signedInAs('petr');
    await t.rerender(<AuthLinks />);
    leaveImportNotice(IMPORTED, since);
    expect(importNotice()).toBeNull();
  });

  it('lets an import still on its way through a sign-in from nobody', async () => {
    signedInAs(null);
    const t = await render(<AuthLinks />);
    await settle();
    const since = logbookChanges();
    signedInAs('jana');
    await t.rerender(<AuthLinks />);
    leaveImportNotice(IMPORTED, since);
    expect(importNotice()).toEqual(IMPORTED);
  });

  // A guest's import goes into the account a sign-in from nobody makes (§7.4), so it is still true.
  it('stays through a sign-in from nobody, and while that session is renewed', async () => {
    signedInAs(null);
    const t = await render(<AuthLinks />);
    await settle();
    leaveImportNotice(IMPORTED);
    signedInAs('jana');
    await t.rerender(<AuthLinks />);
    expect(importNotice()).toEqual(IMPORTED);
    signedInAs('jana');
    await t.rerender(<AuthLinks />);
    expect(importNotice()).toEqual(IMPORTED);
  });
});
