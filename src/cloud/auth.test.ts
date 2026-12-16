import { setActiveLanguage } from '../i18n';
import {
  AuthApiError,
  AuthRetryableFetchError,
  type SupabaseClient,
} from '@supabase/supabase-js';

import {
  accountDeletedDeviceKept,
  authenticate,
  completeAuthLink,
  credentialRefusal,
  isAuthLink,
  openAuthLink,
  CONFIRMATION_REDIRECT,
  confirmationRequired,
  confirmedLate,
  credentialsRejected,
  deleteAccount,
  deleteAccountFailed,
  deleteAccountUnavailable,
  DELETE_ACCOUNT_RPC,
  emailMalformed,
  emailRequired,
  emailTaken,
  endSession,
  keptLogbookRefused,
  messageFor,
  linkExpired,
  linkNotValid,
  linkFailed,
  mailFailed,
  mailsUsedUp,
  passwordChangeFailed,
  passwordRequired,
  passwordTooWeak,
  requestPasswordReset,
  resetFailed,
  samePassword,
  setNewPassword,
  serverUnreachable,
  signInFailed,
  signOutFailed,
  signOutUnavailable,
  signUpFailed,
  signupDisabled,
  startOver,
  startOverFailed,
  startOverUnavailable,
  startOverUnpushed,
  tooManyTries,
  unpushedChanges,
  wipeFailed,
  type AuthMode,
} from './auth';
import { localLogbook, type LocalLogbook } from './localLogbook';
import { forgetNewPassword, newPasswordSaved, oweNewPassword } from '../platform/newPasswordOwed';
import { fakeRequest, FakeSyncServer } from '../testing/fakeSyncServer';

// What the browser keeps and a phone does not (#173). Its own tests are `newPasswordOwed.web.test.ts`'s
// and `linkTab.web.test.ts`'s; here it is when each is asked for.
jest.mock('../platform/newPasswordOwed', () => ({ oweNewPassword: jest.fn(), newPasswordSaved: jest.fn(), forgetNewPassword: jest.fn() }));
const mockLinkFailed = jest.fn();
const mockMarkUsed = jest.fn();
const mockTakenBack = jest.fn();
jest.mock('../platform/linkTab', () => ({
  tellLinkFailed: (why: string) => mockLinkFailed(why),
  markLinkUsed: (url: string) => mockMarkUsed(url),
  forgetTurnedAway: (userId: string) => mockTakenBack(userId),
}));
// The keychain, where a phone keeps whose new password it asked for (#176).
const mockKept = new Map<string, string>();
jest.mock('./sessionStore', () => ({
  sessionStore: {
    getItem: async (key: string) => mockKept.get(key) ?? null,
    setItem: async (key: string, value: string) => void mockKept.set(key, value),
    removeItem: async (key: string) => void mockKept.delete(key),
  },
}));
/** Where auth-js keeps the verifier of the mail last asked for. */
const VERIFIER = 'sb-test-auth-token-code-verifier';
beforeEach(() => {
  jest.clearAllMocks();
  mockKept.clear();
});

/**
 * **No real sign-in has ever been performed from this tree, and none can be.** There are no
 * credentials for the owner's Supabase project here and none were sought; this repository is
 * public and the only key in it is the publishable one in a gitignored `.env`. Everything
 * below runs against a fake client.
 *
 * What keeps that from being a test of a fiction: the **errors are real**. `AuthApiError` and
 * `AuthRetryableFetchError` are the installed library's own classes with the codes its own
 * `ErrorCode` union declares, so `messageFor`'s mapping is checked against the shape a server
 * actually produces rather than against a hand-made object that agrees with it by
 * construction. `@supabase/supabase-js` is deliberately **not** mocked in this file for the
 * same reason.
 */

/** A distinguishable session. Nothing here reads its contents — `authenticate` decides on the
 * presence of one, which is precisely the property being tested. */
const SESSION = { access_token: 'fake', user: { id: 'u1' } } as never;
const USER = { id: 'u1', email: 'ales@example.com' } as never;

interface FakeAuth {
  signInWithPassword: jest.Mock;
  signUp: jest.Mock;
  signOut: jest.Mock;
  signInWithOtp: jest.Mock;
  exchangeCodeForSession: jest.Mock;
  updateUser: jest.Mock;
  getSession: jest.Mock;
}

/** A client with the calls this module makes and nothing else — the three `auth` ones, and
 * since M3j the one RPC (`delete_account`). Cast at this one boundary so no test below has
 * to. */
function fakeClient(): { client: SupabaseClient; auth: FakeAuth; rpc: jest.Mock } {
  const auth: FakeAuth = {
    signInWithPassword: jest.fn().mockResolvedValue({ data: { session: SESSION, user: USER }, error: null }),
    signUp: jest.fn().mockResolvedValue({ data: { session: null, user: USER }, error: null }),
    signOut: jest.fn().mockResolvedValue({ error: null }),
    signInWithOtp: jest.fn().mockResolvedValue({ data: { user: null, session: null }, error: null }),
    exchangeCodeForSession: jest
      .fn()
      .mockResolvedValue({ data: { session: SESSION, user: USER, redirectType: null }, error: null }),
    updateUser: jest.fn().mockResolvedValue({ data: { user: USER }, error: null }),
    getSession: jest.fn().mockResolvedValue({ data: { session: SESSION }, error: null }),
  };
  const rpc = jest
    .fn()
    .mockResolvedValue({ data: { deleted: true, dive_sites_kept: 0, dive_centers_kept: 0 }, error: null });
  // As supabase-js hands a request back: a header may be put on it before it is awaited (#186).
  const request = (...args: unknown[]) => fakeRequest(async () => rpc(...args));
  return { client: { auth, rpc: request } as unknown as SupabaseClient, auth, rpc };
}

/** A wired seam whose ports are spies, so the order and the fact of each call can be asserted
 * rather than inferred from a result. */
function wiredLogbook(
  over: { claim?: jest.Mock; wipe?: jest.Mock; startOver?: jest.Mock; erase?: jest.Mock } = {},
) {
  const claim = over.claim ?? jest.fn().mockResolvedValue({ kind: 'same' });
  const wipe = over.wipe ?? jest.fn().mockResolvedValue({ done: true });
  const startOver = over.startOver ?? jest.fn().mockResolvedValue({ done: true });
  const erase = over.erase ?? jest.fn().mockResolvedValue(undefined);
  const logbook: LocalLogbook = { wired: true, claim, wipe, startOver, erase };
  return { logbook, claim, wipe, startOver, erase };
}

const UNWIRED: LocalLogbook = { wired: false };

describe('credentialRefusal', () => {
  it('asks for the email before anything is sent', () => {
    expect(credentialRefusal({ email: '', password: 'hunter2' })).toEqual({
      // The row, not just the sentence: "Enter your email address." shipped under *Password*
      // until this screen was put on a phone and read.
      field: 'email',
      message: emailRequired(),
    });
  });

  /** A soft keyboard supplies these on its own, and an address of spaces is not an address. */
  it('treats a whitespace-only email as no email at all', () => {
    expect(credentialRefusal({ email: '   ', password: 'hunter2' })).toEqual({
      field: 'email',
      message: emailRequired(),
    });
  });

  it('asks for the password once there is an email', () => {
    expect(credentialRefusal({ email: 'ales@example.com', password: '' })).toEqual({
      field: 'password',
      message: passwordRequired(),
    });
  });

  /**
   * **A password of spaces is a password**, and this is the assertion that says the two rows
   * are not trimmed alike. Applying the email's rule to the password would silently reject —
   * and, worse, silently alter — a passphrase a diver chose, so that the same keystrokes that
   * created an account would not open it again.
   */
  it('accepts a password made of spaces, which the email rule would have refused', () => {
    expect(credentialRefusal({ email: 'ales@example.com', password: '   ' })).toBeNull();
  });

  it('lets a filled pair through', () => {
    expect(credentialRefusal({ email: 'ales@example.com', password: 'hunter2' })).toBeNull();
  });
});

describe('messageFor', () => {
  /**
   * The whole table, so a code that stops being mapped fails here rather than reaching a diver
   * as "Couldn't sign in. Try again." — which is a true sentence and tells them nothing.
   */
  it.each([
    ['invalid_credentials', credentialsRejected()],
    ['user_already_exists', emailTaken()],
    ['email_exists', emailTaken()],
    ['weak_password', passwordTooWeak()],
    ['email_address_invalid', emailMalformed()],
    ['validation_failed', emailMalformed()],
    ['signup_disabled', signupDisabled()],
    ['over_request_rate_limit', tooManyTries()],
    ['over_email_send_rate_limit', tooManyTries()],
    ['email_not_confirmed', confirmationRequired()],
  ])('answers %s with its own sentence', (code, expected) => {
    expect(messageFor(new AuthApiError('server text', 400, code), 'signIn')).toBe(expected);
  });

  /**
   * The one error a diver will misdiagnose. With confirmation switched on (owner's call, M2e)
   * an unconfirmed account answers a *correct* password with `email_not_confirmed`, and every
   * other thing on screen is a password field — so if this ever collapsed into
   * `credentialsRejected` a diver would retype a working password until they gave up.
   */
  it('never tells an unconfirmed account that its password is wrong', () => {
    const unconfirmed = messageFor(new AuthApiError('Email not confirmed', 400, 'email_not_confirmed'), 'signIn');
    expect(unconfirmed).not.toBe(credentialsRejected());
    expect(unconfirmed).toBe(confirmationRequired());
  });

  it('names the network when the request never completed', () => {
    expect(messageFor(new AuthRetryableFetchError('Failed to fetch', 0), 'signIn')).toBe(serverUnreachable());
    expect(messageFor(new AuthRetryableFetchError('Failed to fetch', 0), 'signUp')).toBe(serverUnreachable());
  });

  // PR #73's review: auth-js throws the same error for a server that answered with a 5xx
  // (`NETWORK_ERROR_CODES` in its fetch.ts), and that is the server-down case #8 is about. A
  // check narrowed to status 0, "no answer at all", would send it to *Couldn't sign in*.
  it('names the same two causes when the server answered with a 5xx', () => {
    expect(messageFor(new AuthRetryableFetchError('Service Unavailable', 503), 'signIn')).toBe(serverUnreachable());
    expect(messageFor(new AuthRetryableFetchError('HTTP 522', 522), 'signUp')).toBe(serverUnreachable());
  });

  // #8, in the owner's approved words: no answer at all, or a 5xx, comes back the same way when
  // the phone is offline and when the server is down, so the sentence names both and claims
  // neither. Deleting the account fails on any cause, so it names none.
  it('names both causes of a request that got no answer or a 5xx, and blames neither', () => {
    expect(serverUnreachable()).toBe(
      'Couldn’t reach the server — no connection here, or the server is down. Your logbook is safe on this phone; try again later.',
    );
    expect(deleteAccountFailed()).toBe('Couldn’t reach your account, so nothing was deleted. Try again later.');
  });

  it('falls back to the sentence for the act that failed, not to one sentence for both', () => {
    const unknown = new AuthApiError('teapot', 418, 'a_code_from_a_newer_server');
    expect(messageFor(unknown, 'signIn')).toBe(signInFailed());
    expect(messageFor(unknown, 'signUp')).toBe(signUpFailed());
  });

  it('says something for a thrown value that is not an error at all', () => {
    expect(messageFor('plain string', 'signIn')).toBe(signInFailed());
    expect(messageFor(null, 'signUp')).toBe(signUpFailed());
    expect(messageFor(undefined, 'signIn')).toBe(signInFailed());
  });
});

/**
 * **The password must not travel, and this is where that is enforced rather than intended.**
 *
 * The failure this defends is specific: a validation error can echo the input that produced
 * it, so a `messageFor` that returned `error.message` would put the secret on the screen, into
 * any screenshot of it, and — once §9 wires Sentry in M3 — into a breadcrumb on somebody
 * else's server. The password is planted inside the error's own text, which is exactly the
 * shape that would leak.
 */
describe('the password never comes back out', () => {
  const SECRET = 'correct-horse-battery-staple';

  const everyErrorShape = (): unknown[] => [
    new AuthApiError(`rejected: ${SECRET}`, 400, 'invalid_credentials'),
    new AuthApiError(`rejected: ${SECRET}`, 400, 'weak_password'),
    new AuthApiError(`rejected: ${SECRET}`, 422, 'validation_failed'),
    new AuthApiError(`rejected: ${SECRET}`, 400, 'a_code_from_a_newer_server'),
    new AuthRetryableFetchError(`rejected: ${SECRET}`, 0),
    new Error(`rejected: ${SECRET}`),
    `rejected: ${SECRET}`,
  ];

  it.each(['signIn', 'signUp'] as AuthMode[])('keeps it out of every mapped message (%s)', (mode) => {
    const shapes = everyErrorShape();
    // The sweep is worth nothing if it sweeps nothing, and it has to include the fallback arm
    // — the one an edit is most likely to "improve" into `error.message`.
    expect(shapes.length).toBeGreaterThanOrEqual(7);
    for (const shape of shapes) expect(messageFor(shape, mode)).not.toContain(SECRET);
  });

  it('keeps it out of what a failed attempt reports to the screen', async () => {
    const { client, auth } = fakeClient();
    auth.signInWithPassword.mockResolvedValue({
      data: { session: null, user: null },
      error: new AuthApiError(`rejected: ${SECRET}`, 400, 'invalid_credentials'),
    });

    const outcome = await authenticate(client, 'signIn', { email: 'a@b.c', password: SECRET }, UNWIRED);

    expect(outcome).toEqual({ kind: 'failed', message: credentialsRejected() });
  });

  /**
   * A `console.warn(error)` on a failed sign-in is a password-shaped string in a crash report,
   * because Sentry's React Native SDK turns console output into breadcrumbs by default. §9
   * wires Sentry in M3; this is decided now, because afterwards the leak is invisible from
   * this file.
   */
  it('says nothing on any console, on any path', async () => {
    const methods = ['log', 'info', 'warn', 'error', 'debug'] as const;
    const spies = methods.map((method) => jest.spyOn(console, method).mockImplementation(() => {}));

    try {
      const { client, auth } = fakeClient();
      const { logbook } = wiredLogbook({ claim: jest.fn().mockRejectedValue(new Error('nope')) });

      // A refusal, a rejection, a throw, a success with a failing adoption, and a sign-out —
      // every path out of this module, with the secret in hand on each of them.
      await authenticate(client, 'signIn', { email: '', password: SECRET }, logbook);
      auth.signInWithPassword.mockResolvedValueOnce({
        data: { session: null, user: null },
        error: new AuthApiError(`rejected: ${SECRET}`, 400, 'invalid_credentials'),
      });
      await authenticate(client, 'signIn', { email: 'a@b.c', password: SECRET }, logbook);
      auth.signInWithPassword.mockRejectedValueOnce(new Error(`exploded: ${SECRET}`));
      await authenticate(client, 'signIn', { email: 'a@b.c', password: SECRET }, logbook);
      await authenticate(client, 'signIn', { email: 'a@b.c', password: SECRET }, logbook);
      await endSession(client, logbook);

      for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
  });
});

describe('authenticate', () => {
  it('does not reach the network for a pair it can refuse itself', async () => {
    const { client, auth } = fakeClient();

    const outcome = await authenticate(client, 'signIn', { email: ' ', password: 'x' }, UNWIRED);

    // The field travels with the message, so the screen can put it under the row it names.
    expect(outcome).toEqual({ kind: 'failed', message: emailRequired(), field: 'email' });
    expect(auth.signInWithPassword).not.toHaveBeenCalled();
    expect(auth.signUp).not.toHaveBeenCalled();
  });

  /**
   * The pair of rules that are one line apart in the source and opposite in effect. An address
   * with a trailing space matches no account; a password with a trailing space **is** a
   * different password, and a client that quietly trimmed it would accept a passphrase at
   * sign-up and reject the same keystrokes at sign-in.
   */
  it('trims the email and leaves the password exactly as typed', async () => {
    const { client, auth } = fakeClient();

    await authenticate(client, 'signIn', { email: '  Ales@Example.com \n', password: '  hunter 2  ' }, UNWIRED);

    expect(auth.signInWithPassword).toHaveBeenCalledWith({
      email: 'Ales@Example.com',
      password: '  hunter 2  ',
    });
  });

  it('signs in through signInWithPassword and never through signUp', async () => {
    const { client, auth } = fakeClient();

    const outcome = await authenticate(client, 'signIn', { email: 'a@b.c', password: 'p' }, UNWIRED);

    expect(outcome).toEqual({ kind: 'signedIn', adopted: 0, replaced: null });
    expect(auth.signUp).not.toHaveBeenCalled();
  });

  it('creates an account through signUp and never through signInWithPassword', async () => {
    const { client, auth } = fakeClient();

    await authenticate(client, 'signUp', { email: 'a@b.c', password: 'p' }, UNWIRED);

    expect(auth.signUp).toHaveBeenCalledWith({
      email: 'a@b.c',
      password: 'p',
      options: { emailRedirectTo: CONFIRMATION_REDIRECT },
    });
    expect(auth.signInWithPassword).not.toHaveBeenCalled();
  });

  /**
   * **The redirect is passed, and it is the app's own scheme.**
   *
   * Omitting it is not an error anywhere: Supabase falls back to the project's Site URL, the
   * address is still confirmed server-side, and the diver is dropped on whatever that setting
   * says — `http://localhost:3000` on a fresh project. The account works, the landing is dead,
   * and nothing raises. That is what happened on this project's first real sign-up.
   *
   * Two assertions rather than one, because they fail for different reasons: the first says the
   * option is *sent*, the second says the value still matches `app.config.ts`. A scheme rename
   * that updated only the config would leave the first green.
   */
  it('sends the confirmation back to the app, at the scheme app.config.ts publishes', async () => {
    const { client, auth } = fakeClient();

    await authenticate(client, 'signUp', { email: 'a@b.c', password: 'p' }, UNWIRED);

    const [args] = auth.signUp.mock.calls[0] as [{ options?: { emailRedirectTo?: string } }];
    expect(args.options?.emailRedirectTo).toBe(CONFIRMATION_REDIRECT);

    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const appConfig = require('../../app.config.ts') as { default: { scheme: string } };
    expect(CONFIRMATION_REDIRECT).toBe(`${appConfig.default.scheme}://`);
  });

  /**
   * §7.4's adoption: "every local row is marked dirty and pushed", and the count is what the
   * app says out loud afterwards.
   */
  it('adopts this phone’s rows on a sign-in and reports how many dives went', async () => {
    const { client } = fakeClient();
    const { logbook, claim } = wiredLogbook({ claim: jest.fn().mockResolvedValue({ kind: 'adopted', dives: 4 }) });

    const outcome = await authenticate(client, 'signIn', { email: 'a@b.c', password: 'p' }, logbook);

    expect(claim).toHaveBeenCalledTimes(1);
    expect(outcome).toEqual({ kind: 'signedIn', adopted: 4, replaced: null });
  });

  /**
   * §1: an auth failure never blocks logging, and §7.4 makes the adoption "a statement, not a
   * dialog" — so a wall built out of a failed adoption is still a wall. Both ways it can fail
   * leave the diver signed in with nothing said.
   */
  it('signs the diver in even when the adoption rejects', async () => {
    const { client } = fakeClient();
    const { logbook } = wiredLogbook({ claim: jest.fn().mockRejectedValue(new Error('database is locked')) });

    await expect(authenticate(client, 'signIn', { email: 'a@b.c', password: 'p' }, logbook)).resolves.toEqual({
      kind: 'signedIn',
      adopted: 0,
      replaced: null,
    });
  });

  /**
   * **#115: the one sign-in that must be a wall.** The phone keeps another account's logbook with
   * rows that account has not received, so the session that has just arrived is ended again on
   * this phone, and the refusal names whose sign-in would send them.
   */
  it('ends the session on this phone and says whose changes wait, when the claim refuses (#115)', async () => {
    const { client, auth } = fakeClient();
    auth.signInWithPassword.mockResolvedValueOnce({
      data: { session: { access_token: 'fake', user: { id: 'u1', email: 'petr@example.com' } }, user: USER },
      error: null,
    });
    const previous = { id: 'u0', email: 'jana@example.com' };
    const { logbook, claim } = wiredLogbook({ claim: jest.fn().mockResolvedValue({ kind: 'refused', previous, pending: 3 }) });

    const outcome = await authenticate(client, 'signIn', { email: 'petr@example.com', password: 'p' }, logbook);

    expect(claim).toHaveBeenCalledWith({ id: 'u1', email: 'petr@example.com' });
    expect(auth.signOut).toHaveBeenCalledWith({ scope: 'local' });
    expect(outcome).toEqual({
      kind: 'refused',
      previous,
      pending: 3,
      email: 'petr@example.com',
      message: 'Not signed in: 3 changes in the logbook of jana@example.com haven’t been sent. Sign in as jana@example.com first to send them.',
    });
  });

  it('refuses all the same when ending the session throws, and says the unnamed sentence for an account with no address', async () => {
    const { client, auth } = fakeClient();
    auth.signOut.mockRejectedValue(new Error('keychain'));
    const { logbook } = wiredLogbook({
      claim: jest.fn().mockResolvedValue({ kind: 'refused', previous: { id: 'u0', email: null }, pending: 1 }),
    });

    await expect(authenticate(client, 'signIn', { email: 'a@b.c', password: 'p' }, logbook)).resolves.toEqual({
      kind: 'refused',
      previous: { id: 'u0', email: null },
      pending: 1,
      email: null,
      message: 'Not signed in: 1 change in the logbook on this phone hasn’t been sent. Sign in to the account it came from first to send it.',
    });
  });

  it('reports whose logbook was erased to make room, and adopts nothing (#115)', async () => {
    const { client, auth } = fakeClient();
    const previous = { id: 'u0', email: 'jana@example.com' };
    const { logbook } = wiredLogbook({ claim: jest.fn().mockResolvedValue({ kind: 'replaced', previous }) });

    await expect(authenticate(client, 'signIn', { email: 'a@b.c', password: 'p' }, logbook)).resolves.toEqual({
      kind: 'signedIn',
      adopted: 0,
      replaced: previous,
    });
    expect(auth.signOut).not.toHaveBeenCalled();
  });

  it('hands the claim the account and the address its session reports (#115)', async () => {
    const { client, auth } = fakeClient();
    auth.signInWithPassword.mockResolvedValue({
      data: { session: { access_token: 'fake', user: { id: 'u7', email: ' petr@example.com ' } }, user: USER },
      error: null,
    });
    const { logbook, claim } = wiredLogbook();

    await authenticate(client, 'signIn', { email: 'petr@example.com', password: 'p' }, logbook);

    expect(claim).toHaveBeenCalledWith({ id: 'u7', email: 'petr@example.com' });
  });

  it('signs the diver in when the local-logbook seam is not wired at all', async () => {
    const { client } = fakeClient();

    await expect(authenticate(client, 'signIn', { email: 'a@b.c', password: 'p' }, UNWIRED)).resolves.toEqual({
      kind: 'signedIn',
      adopted: 0,
      replaced: null,
    });
  });

  /**
   * The owner switched email confirmation **on** (M2e), so this is the ordinary result of
   * creating an account: a user, no session, and a link waiting in an inbox.
   */
  it('reports a sign-up as a confirmation waiting, with the address it went to', async () => {
    const { client, auth } = fakeClient();
    auth.signUp.mockResolvedValue({ data: { session: null, user: USER }, error: null });

    const outcome = await authenticate(client, 'signUp', { email: ' ales@example.com ', password: 'p' }, UNWIRED);

    // The NORMALISED address, which is what the mail went to and what the diver has to be able
    // to check against the one they meant to type.
    expect(outcome).toEqual({ kind: 'confirmationSent', email: 'ales@example.com' });
  });

  /**
   * Nothing to push to until the address is confirmed. Adopting here would leave a device full
   * of dirty rows and no account, and would put "4 dives were added to your logbook" on screen
   * about a logbook that does not exist yet.
   */
  it('adopts nothing when a sign-up only sent a confirmation', async () => {
    const { client, auth } = fakeClient();
    auth.signUp.mockResolvedValue({ data: { session: null, user: USER }, error: null });
    const { logbook, claim } = wiredLogbook({ claim: jest.fn().mockResolvedValue({ kind: 'adopted', dives: 4 }) });

    await authenticate(client, 'signUp', { email: 'a@b.c', password: 'p' }, logbook);

    expect(claim).not.toHaveBeenCalled();
  });

  /**
   * The session decides which arm, not the mode — so if the owner ever switches confirmation
   * off again, sign-up starts signing divers in and adopting their dives on the same line of
   * code, instead of this app carrying a hard-coded copy of a project setting.
   */
  it('treats a sign-up that DID return a session as a sign-in, adoption and all', async () => {
    const { client, auth } = fakeClient();
    auth.signUp.mockResolvedValue({ data: { session: SESSION, user: USER }, error: null });
    const { logbook, claim } = wiredLogbook({ claim: jest.fn().mockResolvedValue({ kind: 'adopted', dives: 2 }) });

    const outcome = await authenticate(client, 'signUp', { email: 'a@b.c', password: 'p' }, logbook);

    expect(outcome).toEqual({ kind: 'signedIn', adopted: 2, replaced: null });
    expect(claim).toHaveBeenCalledTimes(1);
  });

  it('reports a sign-in that came back with no session rather than believing it', async () => {
    const { client, auth } = fakeClient();
    auth.signInWithPassword.mockResolvedValue({ data: { session: null, user: null }, error: null });

    await expect(authenticate(client, 'signIn', { email: 'a@b.c', password: 'p' }, UNWIRED)).resolves.toEqual({
      kind: 'failed',
      message: signInFailed(),
    });
  });

  it('reports a sign-up that came back with neither user nor session', async () => {
    const { client, auth } = fakeClient();
    auth.signUp.mockResolvedValue({ data: { session: null, user: null }, error: null });

    await expect(authenticate(client, 'signUp', { email: 'a@b.c', password: 'p' }, UNWIRED)).resolves.toEqual({
      kind: 'failed',
      message: signUpFailed(),
    });
  });

  it('turns a throw from underneath the client into a sentence instead of an exception', async () => {
    const { client, auth } = fakeClient();
    auth.signInWithPassword.mockRejectedValue(new AuthRetryableFetchError('Network request failed', 0));

    await expect(authenticate(client, 'signIn', { email: 'a@b.c', password: 'p' }, UNWIRED)).resolves.toEqual({
      kind: 'failed',
      message: serverUnreachable(),
    });
  });
});

/**
 * **The day's mails** (#14). The provider refuses everything over its daily hundred, and a new
 * account needs a mail, so both calls that send one ask first and send nothing on a yes.
 */
describe('a mail that can’t go today', () => {
  const PAIR = { email: 'ales@example.com', password: 'hunter2' };
  const yes = { data: true, error: null };
  const no = { data: false, error: null };

  it('makes no account and says why, under the pair', async () => {
    const { client, auth, rpc } = fakeClient();
    rpc.mockResolvedValueOnce(yes);
    expect(await authenticate(client, 'signUp', PAIR, UNWIRED)).toEqual({ kind: 'failed', message: mailsUsedUp('confirm') });
    expect(rpc).toHaveBeenCalledWith('mail_limit_reached', { p_mail: 'confirm' });
    expect(auth.signUp).not.toHaveBeenCalled();
  });

  it('asks about it only once the two rows are filled in', async () => {
    const { client, rpc } = fakeClient();
    expect(await authenticate(client, 'signUp', { ...PAIR, password: '' }, UNWIRED)).toEqual({
      kind: 'failed',
      message: passwordRequired(),
      field: 'password',
    });
    expect(rpc).not.toHaveBeenCalled();
  });

  it.each([
    ['there is room', () => Promise.resolve(no)],
    ['the limit is not known', () => Promise.resolve({ data: null, error: { code: 'PGRST202' } })],
    ['the question fails', () => Promise.reject(new TypeError('Network request failed'))],
  ])('sends when %s', async (_name, answer) => {
    const { client, auth, rpc } = fakeClient();
    rpc.mockImplementation(answer);
    expect(await authenticate(client, 'signUp', PAIR, UNWIRED)).toEqual({ kind: 'confirmationSent', email: PAIR.email });
    expect(await requestPasswordReset(client, PAIR.email)).toEqual({ kind: 'resetSent', email: PAIR.email });
    expect(auth.signUp).toHaveBeenCalledTimes(1);
    expect(auth.signInWithOtp).toHaveBeenCalledTimes(1);
  });

  it('never asks on the way to a sign-in, which needs no mail', async () => {
    const { client, rpc } = fakeClient();
    await authenticate(client, 'signIn', PAIR, UNWIRED);
    expect(rpc).not.toHaveBeenCalled();
  });

  // Before the address is even read, so the answer is the same whoever asks and whatever they typed,
  // and under the pair, since no address would change it.
  it('says so for a forgotten password before it asks for an address', async () => {
    const { client, auth, rpc } = fakeClient();
    rpc.mockResolvedValue(yes);
    const refused = { kind: 'failed', message: mailsUsedUp('reset'), field: 'password' };
    expect(await requestPasswordReset(client, '')).toEqual(refused);
    expect(await requestPasswordReset(client, 'ales@example.com')).toEqual(refused);
    expect(rpc).toHaveBeenCalledWith('mail_limit_reached', { p_mail: 'reset' });
    expect(auth.signInWithOtp).not.toHaveBeenCalled();
  });

  // The server answered, so it can be reached: what failed there is the mail it was sending (tried
  // against Supabase's own auth server, 2026-12-13). No answer, or another 5xx, stays the server's.
  it('blames the mail and not the connection when the server could not send it', async () => {
    const { client, auth } = fakeClient();
    const refusedMail = { data: { user: null, session: null }, error: new AuthRetryableFetchError('Error sending confirmation email', 500) };
    auth.signUp.mockResolvedValueOnce(refusedMail);
    expect(await authenticate(client, 'signUp', PAIR, UNWIRED)).toEqual({ kind: 'failed', message: mailFailed('confirm') });
    auth.signUp.mockRejectedValueOnce(refusedMail.error);
    expect(await authenticate(client, 'signUp', PAIR, UNWIRED)).toEqual({ kind: 'failed', message: mailFailed('confirm') });
    auth.signInWithOtp.mockResolvedValueOnce({ data: null, error: new AuthRetryableFetchError('Error sending recovery email', 500) });
    expect(await requestPasswordReset(client, PAIR.email)).toEqual({ kind: 'failed', message: mailFailed('reset'), field: 'password' });
  });

  it.each([0, 502, 503, 522])('still names the server for status %i', async (status) => {
    const { client, auth } = fakeClient();
    const error = new AuthRetryableFetchError('no', status);
    auth.signUp.mockResolvedValueOnce({ data: { user: null, session: null }, error });
    expect(await authenticate(client, 'signUp', PAIR, UNWIRED)).toEqual({ kind: 'failed', message: serverUnreachable() });
    auth.signInWithOtp.mockResolvedValueOnce({ data: null, error });
    expect(await requestPasswordReset(client, PAIR.email)).toEqual({ kind: 'failed', message: serverUnreachable() });
  });

  it('still names the server when a sign-in meets a 500, where no mail is sent', async () => {
    const { client, auth } = fakeClient();
    auth.signInWithPassword.mockResolvedValueOnce({ data: { user: null, session: null }, error: new AuthRetryableFetchError('no', 500) });
    expect(await authenticate(client, 'signIn', PAIR, UNWIRED)).toEqual({ kind: 'failed', message: serverUnreachable() });
  });

  it('says it in the owner’s approved words', () => {
    expect(mailsUsedUp('confirm')).toBe(
      'We can’t send any more emails today. The account wasn’t created; try again tomorrow. Your logbook stays on this phone.',
    );
    expect(mailFailed('confirm')).toBe('Couldn’t send the email just now. The account wasn’t created; try again later.');
    expect(mailsUsedUp('reset')).toBe('We can’t send any more emails today. Try again tomorrow.');
    expect(mailFailed('reset')).toBe('Couldn’t send the email just now. Try again later.');
  });
});

/**
 * §7.4's sign-out, which is "the one destructive action in v1" and is therefore the one place
 * an ordering mistake destroys something.
 */
describe('endSession', () => {
  /**
   * **The order is the safety property.** Wiping first means the two ways this can fail are
   * *nothing happened* and *the logbook went but the session stayed* — and neither of them is
   * a signed-out device still holding one person's logbook, which §7.4 names as "the only way
   * a second account could ever see them".
   */
  it('wipes this device before it ends the session, never after', async () => {
    const order: string[] = [];
    const { client, auth } = fakeClient();
    auth.signOut.mockImplementation(async () => {
      order.push('signOut');
      return { error: null };
    });
    const { logbook } = wiredLogbook({
      wipe: jest.fn().mockImplementation(async () => {
        order.push('wipe');
        return { done: true };
      }),
    });

    await expect(endSession(client, logbook)).resolves.toEqual({ ok: true });
    expect(order).toEqual(['wipe', 'signOut']);
  });

  /**
   * Supabase signs out **globally** unless told otherwise, revoking every refresh token the
   * account has — so signing out on the phone would sign the diver out of the tablet too. §7
   * is built on one person owning several devices; one leaving must not evict the others.
   */
  it('signs out this device only', async () => {
    const { client, auth } = fakeClient();
    const { logbook } = wiredLogbook();

    await endSession(client, logbook);

    expect(auth.signOut).toHaveBeenCalledWith({ scope: 'local' });
  });

  /**
   * The refusal for a build whose seam is not wired (`localLogbook.ts`). The shipped seam is
   * wired from M2g, so this arm is now unreachable through the app and is kept for the same
   * reason `signOutUnavailable` is: the assertion that matters is the second one, and signing
   * out without wiping would leave the device holding a logbook that the confirmation dialog
   * had just promised to remove.
   */
  it('refuses to sign out at all when the device cannot be wiped yet', async () => {
    const { client, auth } = fakeClient();

    await expect(endSession(client, UNWIRED)).resolves.toEqual({
      ok: false,
      message: signOutUnavailable(),
    });
    expect(auth.signOut).not.toHaveBeenCalled();
  });

  it('leaves the session alone when the wipe itself rejects', async () => {
    const { client, auth } = fakeClient();
    const { logbook } = wiredLogbook({ wipe: jest.fn().mockRejectedValue(new Error('database is locked')) });

    await expect(endSession(client, logbook)).resolves.toEqual({ ok: false, message: wipeFailed() });
    expect(auth.signOut).not.toHaveBeenCalled();
  });

  it('says both halves when the logbook went and the session did not', async () => {
    const { client, auth } = fakeClient();
    auth.signOut.mockResolvedValue({ error: new AuthApiError('nope', 500, 'unexpected_failure') });
    const { logbook, wipe } = wiredLogbook();

    await expect(endSession(client, logbook)).resolves.toEqual({ ok: false, message: signOutFailed() });
    expect(wipe).toHaveBeenCalledTimes(1);
  });

  it('reports a throw from the client the same way it reports a returned error', async () => {
    const { client, auth } = fakeClient();
    auth.signOut.mockRejectedValue(new Error('storage exploded'));
    const { logbook } = wiredLogbook();

    await expect(endSession(client, logbook)).resolves.toEqual({ ok: false, message: signOutFailed() });
  });

  /**
   * §7.4's wipe refusing because this phone is still holding rows the account has not received
   * (`cloud/localLogbook.ts`). **It is not a failure**, and the two things it must not do are
   * both here: it must not end the session, and it must not be reported with `wipeFailed`,
   * whose sentence says the erase was attempted and could not be done.
   */
  it('keeps the session and says why when the device still owes the server', async () => {
    const { client, auth } = fakeClient();
    const { logbook } = wiredLogbook({ wipe: jest.fn().mockResolvedValue({ done: false, pending: 3 }) });

    // #74, in the owner's approved words, asserted as words: the push fell short for a reason this
    // module cannot see (offline, a server that is down, a refused row), so no cause is named.
    await expect(endSession(client, logbook)).resolves.toEqual({
      ok: false,
      message:
        'This phone has dives your account hasn’t received yet. Nothing was cleared, and you’re still signed in — try again later.',
    });
    expect(auth.signOut).not.toHaveBeenCalled();
  });

  /** The two refusals are different sentences, because they ask the diver for different things:
   * one is "try again later" (#74), the other is "this did not work". A single message for both
   * would tell a diver at sea that their phone is broken. */
  it('tells a refusal apart from a failed erase', async () => {
    expect(unpushedChanges()).not.toBe(wipeFailed());
    expect(unpushedChanges()).not.toBe(signOutFailed());
    expect(unpushedChanges()).not.toBe(signOutUnavailable());
  });
});

describe('startOver — §7.4’s second destructive act (M3j)', () => {
  /**
   * **The session's side of a start over is nothing at all**, which is the whole distinction
   * between this act and the two either side of it: §7.4's table says the account survives. A
   * start over that signed the diver out would leave them looking at a sign-in form after asking
   * to empty a logbook they are still the owner of.
   */
  it('empties the logbook and leaves the diver signed in', async () => {
    const { client, auth, rpc } = fakeClient();
    const { logbook, startOver: sweep } = wiredLogbook();

    await expect(startOver(logbook, { id: 'u1', email: null })).resolves.toEqual({ ok: true });

    expect(sweep).toHaveBeenCalledTimes(1);
    expect(auth.signOut).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
    // Named so the unused client cannot be read as an oversight: this function takes none.
    expect(client).toBeDefined();
  });

  /** It is the start-over sequence it runs, not the sign-out one — those differ by the
   * tombstones, which are the only thing that makes the deletion reach a second device. */
  it('runs the start-over sequence and never the plain wipe', async () => {
    const { logbook, wipe, startOver: sweep } = wiredLogbook();

    await startOver(logbook, { id: 'u1', email: null });

    expect(sweep).toHaveBeenCalledTimes(1);
    expect(wipe).not.toHaveBeenCalled();
  });

  /**
   * **The refusal is its own sentence, and this is the assertion that keeps it one.** Sign-out's
   * `unpushedChanges` says "nothing was cleared, and you're still signed in" — true there, and a
   * plain lie here, where the tombstones are written and the diver's logbook is already empty on
   * screen. Reusing it would be the app telling a diver nothing happened while they look at the
   * evidence that something did.
   */
  it('says what is true of a start over that could not be delivered', async () => {
    const { logbook } = wiredLogbook({
      startOver: jest.fn().mockResolvedValue({ done: false, pending: 3 }),
    });

    // #74, in the owner's approved words, asserted as words: no cause named, and no promise a row
    // the server keeps refusing could break (the deletion goes up once a sync gets through, not on
    // the next one, which may be refused too).
    await expect(startOver(logbook, { id: 'u1', email: null })).resolves.toEqual({
      ok: false,
      message: 'Deleted on this device. Your account hasn’t received the deletion yet — it goes up once a sync gets through.',
    });
    expect(startOverUnpushed()).not.toBe(unpushedChanges());
  });

  it('tells a refusal apart from an erase that rejected', async () => {
    const { logbook } = wiredLogbook({
      startOver: jest.fn().mockRejectedValue(new Error('database is locked')),
    });

    await expect(startOver(logbook, { id: 'u1', email: null })).resolves.toEqual({ ok: false, message: startOverFailed() });
    expect(startOverFailed()).not.toBe(startOverUnpushed());
  });

  it('refuses on a build whose seam is not wired', async () => {
    await expect(startOver(UNWIRED, { id: 'u1', email: null })).resolves.toEqual({
      ok: false,
      message: startOverUnavailable(),
    });
  });
});

describe('deleteAccount — §8’s App Store requirement (M3j)', () => {
  /**
   * ── **No account has ever been deleted from this repository.** ────────────────────────────
   *
   * There are no credentials for the owner's project here, none were sought, and his own
   * logbook is on it. Everything below drives a `rpc` spy; `cloud/localLogbook.test.ts` drives
   * `src/testing/fakeSyncServer.ts`, which models the foreign-key policy the migration
   * describes. Neither is Postgres, and the migration itself names the one statement nobody
   * here can verify — whether the role that runs it may delete from `auth.users` at all.
   */

  /**
   * **The call takes no arguments, and that is a security property rather than a signature.**
   * M2c: "it takes NO ARGUMENTS AT ALL, so there is no parameter through which another diver's
   * account could be named. The account it deletes is `auth.uid()` and can be nothing else."
   * Asserted on the argument list, because a caller passing an object the server ignores is how
   * a future one comes to pass an object it does not.
   */
  it('calls delete_account by name and hands it nothing', async () => {
    const { client, rpc } = fakeClient();
    const { logbook } = wiredLogbook();

    await deleteAccount(client, logbook, 'u1');

    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc.mock.calls[0]).toEqual([DELETE_ACCOUNT_RPC, undefined]);
    expect(DELETE_ACCOUNT_RPC).toBe('delete_account');
  });

  /**
   * **The order, and it is M2e's rule rather than a preference**: a destructive action may not
   * run before the thing that makes it safe. If the deletion does not happen, nothing about the
   * device may change — and the call is the step that fails for ordinary reasons, where the
   * local delete is not.
   */
  it('deletes the account, then the device, then the session', async () => {
    const order: string[] = [];
    const { client, auth, rpc } = fakeClient();
    rpc.mockImplementation(async () => {
      order.push('rpc');
      return { data: { deleted: true, dive_sites_kept: 0, dive_centers_kept: 0 }, error: null };
    });
    auth.signOut.mockImplementation(async () => {
      order.push('signOut');
      return { error: null };
    });
    const { logbook } = wiredLogbook({
      erase: jest.fn().mockImplementation(async () => {
        order.push('erase');
      }),
    });

    await deleteAccount(client, logbook, 'u1');

    expect(order).toEqual(['rpc', 'erase', 'signOut']);
  });

  /**
   * **The push-first gate is deliberately absent here, and this is what says so.**
   * `localLogbook.erase` carries the argument; the short of it is that the gate keeps the
   * promise that the logbook comes back on the next sign-in, and there is no next sign-in — so
   * `wipe` would push a whole logbook to a server that has already destroyed it, then refuse the
   * erase because the push failed, and leave the logbook on the phone.
   */
  it('erases without the gate, and never through the gated wipe', async () => {
    const { client } = fakeClient();
    const { logbook, erase, wipe } = wiredLogbook();

    await deleteAccount(client, logbook, 'u1');

    expect(erase).toHaveBeenCalledTimes(1);
    expect(wipe).not.toHaveBeenCalled();
  });

  /**
   * §5, and `delete_account` computes these counts before the delete for exactly this: "so the
   * app can tell a departing diver what it is leaving behind".
   */
  it('reports what the account left behind in the community catalogue', async () => {
    const { client, rpc } = fakeClient();
    rpc.mockResolvedValue({
      data: { deleted: true, dive_sites_kept: 3, dive_centers_kept: 1 },
      error: null,
    });
    const { logbook } = wiredLogbook();

    await expect(deleteAccount(client, logbook, 'u1')).resolves.toEqual({
      kind: 'deleted',
      sitesKept: 3,
      centresKept: 1,
    });
  });

  /**
   * #54, pick B, against the fake server's model of the SQL: what stays — and is counted in the
   * sentence a departing diver reads — is what they shared, public or still in review. What nobody
   * else ever saw (kept to themselves, taken back, turned down, or deleted while it waited) is
   * erased with the account.
   */
  it('counts places still in review among those kept, and not the ones nobody else saw (#54)', async () => {
    const server = new FakeSyncServer();
    const id = (n: number) => `01900000-0000-7000-8000-00000000000${n}`;
    const mine = { created_by: server.uid, name: 'Mine', description: 'Written by the diver' };
    server.seed('dive_sites', { id: id(1), ...mine });
    server.seed('dive_sites', { id: id(2), status: 'pending', ...mine });
    server.seed('dive_sites', { id: id(3), status: 'private', ...mine });
    server.seed('dive_sites', { id: id(4), status: 'private', rejected_at: server.now(), rejection_note: 'A harbour', ...mine });
    server.seed('dive_centers', { id: id(5), status: 'pending', ...mine });
    server.seed('dive_centers', { id: id(6), status: 'private', ...mine });
    server.seed('dive_sites', { id: id(7), status: 'private', created_by: 'someone else', name: 'Theirs' });
    server.seed('dive_sites', { id: id(8), status: 'pending', deleted_at: server.now(), ...mine });
    server.seed('dive_centers', { id: id(9), status: 'pending', deleted_at: server.now(), ...mine });
    const { client, rpc } = fakeClient();
    rpc.mockImplementation((name: string, args?: Record<string, unknown>) => server.call(name, args));

    await expect(deleteAccount(client, wiredLogbook().logbook, 'u1')).resolves.toEqual({
      kind: 'deleted',
      sitesKept: 2,
      centresKept: 1,
    });

    expect(server.row('dive_sites', id(2))).toMatchObject({ status: 'pending', created_by: null, name: 'Mine', deleted_at: null });
    expect(server.row('dive_centers', id(5))).toMatchObject({ status: 'pending', created_by: null, deleted_at: null });
    const erased = { name: null, description: null, deleted_at: server.now() };
    expect(server.row('dive_sites', id(3))).toMatchObject(erased);
    expect(server.row('dive_sites', id(4))).toMatchObject({ ...erased, rejection_note: null });
    expect(server.row('dive_centers', id(6))).toMatchObject(erased);
    expect(server.row('dive_sites', id(8))).toMatchObject(erased);
    expect(server.row('dive_centers', id(9))).toMatchObject(erased);
    expect(server.row('dive_sites', id(7))).toMatchObject({ name: 'Theirs', created_by: 'someone else' });
  });

  /** A server answering in a shape this build does not know still deleted an account. The
   * counts are the part that may go missing, never the outcome. */
  it('still reports the deletion when the counts are unreadable', async () => {
    const { client, rpc } = fakeClient();
    const { logbook } = wiredLogbook();

    for (const data of [null, 'true', { deleted: true }, { dive_sites_kept: 'lots' }, { dive_sites_kept: -2 }]) {
      rpc.mockResolvedValue({ data, error: null });
      await expect(deleteAccount(client, logbook, 'u1')).resolves.toEqual({
        kind: 'deleted',
        sitesKept: 0,
        centresKept: 0,
      });
    }
  });

  /**
   * **The offline case, and nothing at all may have happened.** A diver on a boat presses
   * *Delete account*; the call never lands. The device must be untouched and the session must
   * survive — a wipe here would destroy a logbook for an act that did not occur.
   */
  it('touches neither the device nor the session when the call is refused', async () => {
    const { client, auth, rpc } = fakeClient();
    rpc.mockResolvedValue({ data: null, error: { message: 'fetch failed', code: '08006' } });
    const { logbook, erase } = wiredLogbook();

    await expect(deleteAccount(client, logbook, 'u1')).resolves.toEqual({
      kind: 'failed',
      message: deleteAccountFailed(),
      accountGone: false,
    });
    expect(erase).not.toHaveBeenCalled();
    expect(auth.signOut).not.toHaveBeenCalled();
  });

  it('reports a throw from the client the same way it reports a returned error', async () => {
    const { client, rpc } = fakeClient();
    rpc.mockRejectedValue(new Error('storage exploded'));
    const { logbook, erase } = wiredLogbook();

    await expect(deleteAccount(client, logbook, 'u1')).resolves.toEqual({
      kind: 'failed',
      message: deleteAccountFailed(),
      accountGone: false,
    });
    expect(erase).not.toHaveBeenCalled();
  });

  /** A token that ran out with no signal to renew it reads as nobody's session, and nobody has left
   * (#189): the diver is told to try again later, and not that the account has changed. */
  it('reports a session it could not renew for want of signal as out of reach', async () => {
    const { client, auth, rpc } = fakeClient();
    auth.getSession.mockResolvedValue({
      data: { session: null },
      error: new AuthRetryableFetchError('Failed to fetch', 0),
    });
    const { logbook, erase } = wiredLogbook();

    await expect(deleteAccount(client, logbook, 'u1')).resolves.toEqual({
      kind: 'failed',
      message: deleteAccountFailed(),
      accountGone: false,
    });
    expect(rpc).not.toHaveBeenCalled();
    expect(erase).not.toHaveBeenCalled();
    expect(auth.signOut).not.toHaveBeenCalled();
  });

  /**
   * **This module never builds a message out of what a server wrote**, and the RPC is a new way
   * for one to arrive. The same check `messageFor` gets, with a password planted in the error:
   * a `.rpc()` failure can echo whatever was in the request, and §9 wires Sentry in M3.
   */
  it('never puts the server’s own words in front of a diver', async () => {
    const { client, rpc } = fakeClient();
    rpc.mockResolvedValue({
      data: null,
      error: { message: 'failed for user with password correct-horse-battery-staple', code: 'P0001' },
    });
    const { logbook } = wiredLogbook();

    const outcome = await deleteAccount(client, logbook, 'u1');

    expect(outcome).toEqual({ kind: 'failed', message: deleteAccountFailed(), accountGone: false });
    expect(JSON.stringify(outcome)).not.toContain('correct-horse-battery-staple');
  });

  /**
   * **The one unrepairable state gets its own sentence.** The account is gone and this device
   * still holds a copy, and no amount of trying again brings back an account to re-sync it
   * against — so the message names the only remedy left, which is the diver's.
   */
  it('says so when the account went and the device could not be cleared', async () => {
    const { client, auth } = fakeClient();
    const { logbook } = wiredLogbook({
      erase: jest.fn().mockRejectedValue(new Error('database is locked')),
    });

    // The one failure after which the account is gone: the page says so, and keeps saying it once the
    // session has ended (#163).
    await expect(deleteAccount(client, logbook, 'u1')).resolves.toEqual({
      kind: 'failed',
      message: accountDeletedDeviceKept(),
      accountGone: true,
    });
    // The session still goes: leaving one in place adds a device that goes on trying to sync
    // to a logbook nobody can reach.
    expect(auth.signOut).toHaveBeenCalledWith({ scope: 'local' });
    expect(accountDeletedDeviceKept()).not.toBe(deleteAccountFailed());
  });

  /**
   * **Refused before the account is touched**, which is the same ordering rule the whole
   * function is built on: a build that cannot clear the phone must not be able to delete the
   * account it would then be holding a logbook for.
   */
  it('does not call the RPC at all on a build whose seam is not wired', async () => {
    const { client, rpc } = fakeClient();

    await expect(deleteAccount(client, UNWIRED, 'u1')).resolves.toEqual({
      kind: 'failed',
      message: deleteAccountUnavailable(),
      accountGone: false,
    });
    expect(rpc).not.toHaveBeenCalled();
  });

  /** `scope: 'local'`, and a sign-out that fails afterwards does not turn a deletion that
   * happened into one that did not — the token authenticates an account that no longer
   * exists, so there is nothing for a sentence about it to be about. */
  it('ends the session locally, and a failure to do so is not reported', async () => {
    const { client, auth } = fakeClient();
    auth.signOut.mockRejectedValue(new Error('keychain refused'));
    const { logbook } = wiredLogbook();

    await expect(deleteAccount(client, logbook, 'u1')).resolves.toEqual({
      kind: 'deleted',
      sitesKept: 0,
      centresKept: 0,
    });
    expect(auth.signOut).toHaveBeenCalledWith({ scope: 'local' });
  });
});

/**
 * The state of the seam this build actually ships with, asserted rather than assumed — every
 * behaviour above is a claim about the app only while this holds.
 *
 * M2e wrote this test the other way round (`wired` was `false`, and the test said out loud that
 * it was "meant to be deleted by whoever wires it"). M2g wired it, so the assertion turns over
 * rather than going away: `endSession`'s `signOutUnavailable` arm is now unreachable through
 * the app, and if this ever flipped back, that is the sentence a diver would meet at the one
 * control §7.4 calls destructive.
 */
describe('the shipped local-logbook seam', () => {
  it('is wired, so the app in this tree really erases on sign-out', () => {
    expect(localLogbook.wired).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------
// Password reset and the email link (2026-11-14)
// ---------------------------------------------------------------------------------------

/**
 * A forgotten password used to have no way back from inside the app. The reset mail goes back
 * to the app's own scheme — the same `ponor://` the confirmation mail already uses — and the
 * link it carries is what `completeAuthLink` below turns into a session.
 */
describe('requestPasswordReset', () => {
  it('refuses an empty address under the email row, without asking for a mail', async () => {
    const { client, auth } = fakeClient();
    expect(await requestPasswordReset(client, '  ')).toEqual({ kind: 'failed', message: emailRequired(), field: 'email' });
    expect(auth.signInWithOtp).not.toHaveBeenCalled();
  });

  it('asks for the reset mail for the trimmed address, back to the app', async () => {
    const { client, auth } = fakeClient();
    const outcome = await requestPasswordReset(client, '  Ales@Example.com \n');
    // A magic link, and for an account that exists alone: asked for as a reset, its link would stop
    // working five minutes after this press, however soon the mail is opened (#176).
    expect(auth.signInWithOtp).toHaveBeenCalledWith({
      email: 'Ales@Example.com',
      options: { shouldCreateUser: false, emailRedirectTo: CONFIRMATION_REDIRECT },
    });
    // The address goes back on screen, so a typo in it is caught by the diver reading it.
    expect(outcome).toEqual({ kind: 'resetSent', email: 'Ales@Example.com' });
  });

  // The server's refusal of a magic link is one and the same for an address that is none and for one
  // without an account, and the second is not passed on. So the app looks at the first itself (found
  // in review: a typo was answered with *Check your email*).
  it.each(['jana', 'jana@', '@example.com', 'jana@example,com', 'jana example.com', 'jana@exa mple.com', 'jana@example..com'])(
    'says so when %s is no address, and asks for no mail',
    async (typed) => {
      const { client, auth } = fakeClient();
      expect(await requestPasswordReset(client, typed)).toEqual({ kind: 'failed', message: emailMalformed(), field: 'email' });
      expect(auth.signInWithOtp).not.toHaveBeenCalled();
    },
  );

  it.each(['jana@example.com', 'jana.novakova+dives@sub.example.co.uk', "o'neil@example.com", 'jana@xn--hkyrky-ptac70bc.example'])(
    'takes %s for the address it is',
    async (typed) => {
      const { client } = fakeClient();
      expect(await requestPasswordReset(client, typed)).toEqual({ kind: 'resetSent', email: typed });
    },
  );

  // Asked as a reset, the server said nothing about an address nobody has an account at. A magic link
  // is refused there, and passing that on would tell anybody whose address has one.
  it('answers an address with no account exactly as one with an account', async () => {
    const { client, auth } = fakeClient();
    auth.signInWithOtp.mockResolvedValueOnce({
      data: { user: null, session: null },
      error: new AuthApiError('Signups not allowed for otp', 422, 'otp_disabled'),
    });
    expect(await requestPasswordReset(client, 'nobody@example.com')).toEqual({ kind: 'resetSent', email: 'nobody@example.com' });
  });

  it('says what went wrong in the app’s own words, and never the server’s', async () => {
    const { client, auth } = fakeClient();
    auth.signInWithOtp.mockResolvedValueOnce({
      data: null,
      error: new AuthApiError('For security purposes…', 429, 'over_email_send_rate_limit'),
    });
    expect(await requestPasswordReset(client, 'a@b.c')).toEqual({ kind: 'failed', message: tooManyTries() });

    auth.signInWithOtp.mockRejectedValueOnce(new AuthRetryableFetchError('Network request failed', 0));
    expect(await requestPasswordReset(client, 'a@b.c')).toEqual({ kind: 'failed', message: serverUnreachable() });

    auth.signInWithOtp.mockResolvedValueOnce({ data: null, error: new AuthApiError('?', 500, 'unexpected_failure') });
    expect(await requestPasswordReset(client, 'a@b.c')).toEqual({ kind: 'failed', message: resetFailed() });
  });
});

/**
 * The link in either mail opens the app as `ponor://?code=…` — PKCE, so the code is worth
 * nothing without the verifier this phone stored when it asked for the mail, and a link made up
 * by anyone else cannot sign this phone into their account.
 */
describe('completeAuthLink', () => {
  it('leaves alone a link that is not about signing in', async () => {
    const { client, auth } = fakeClient();
    const { logbook, claim } = wiredLogbook();
    for (const url of ['ponor://account', 'ponor://', 'exp+ponor://expo-development-client/?url=http%3A%2F%2F192.168.1.2%3A8081']) {
      expect(await completeAuthLink(client, url, logbook)).toEqual({ kind: 'notAuthLink' });
    }
    expect(auth.exchangeCodeForSession).not.toHaveBeenCalled();
    expect(claim).not.toHaveBeenCalled();
  });

  // The confirmation mail's link signs the diver in, and their phone's dives go to the account
  // exactly as they do on a password sign-in (§7.4).
  it('signs in with a confirmation link, adopting this phone’s dives', async () => {
    const { client, auth } = fakeClient();
    const { logbook } = wiredLogbook({ claim: jest.fn().mockResolvedValue({ kind: 'adopted', dives: 3 }) });
    const outcome = await completeAuthLink(client, 'ponor://?code=abc-123', logbook);
    expect(auth.exchangeCodeForSession).toHaveBeenCalledWith('abc-123');
    expect(outcome).toEqual({ kind: 'signedIn', adopted: 3, replaced: null });
  });

  it('reads the code off a Czech mail’s link, where the language stands beside it (#14)', async () => {
    const { client, auth } = fakeClient();
    const { logbook } = wiredLogbook();
    await completeAuthLink(client, 'ponor:?code=abc-123&lang=cs', logbook);
    expect(auth.exchangeCodeForSession).toHaveBeenCalledWith('abc-123');
  });

  // The reset mail's link signs in too — the diver has just proved they hold the address — and
  // says that what they came for is a new password.
  it('reports a reset link as a recovery, signed in and adopting all the same', async () => {
    const { client, auth } = fakeClient();
    auth.exchangeCodeForSession.mockResolvedValueOnce({
      data: { session: SESSION, user: USER, redirectType: 'recovery' },
      error: null,
    });
    const { logbook } = wiredLogbook({ claim: jest.fn().mockResolvedValue({ kind: 'adopted', dives: 1 }) });
    expect(await completeAuthLink(client, 'ponor://?code=r-9', logbook)).toEqual({ kind: 'recovery', adopted: 1, replaced: null });
  });

  it('refuses a link’s sign-in as a form’s is refused, a reset link’s too, and ends the session (#115)', async () => {
    const { client, auth } = fakeClient();
    auth.exchangeCodeForSession.mockResolvedValueOnce({
      data: { session: SESSION, user: USER, redirectType: 'recovery' },
      error: null,
    });
    const previous = { id: 'u0', email: 'jana@example.com' };
    const { logbook } = wiredLogbook({ claim: jest.fn().mockResolvedValue({ kind: 'refused', previous, pending: 2 }) });

    const outcome = await completeAuthLink(client, 'ponor://?code=r-9', logbook);

    // `recovery`: the refusal used the reset link up, and the account screen says so after the way out.
    expect(outcome).toEqual({ kind: 'refused', previous, pending: 2, email: null, recovery: true, message: keptLogbookRefused(previous, 2) });
    expect(auth.signOut).toHaveBeenCalledWith({ scope: 'local' });
  });

  // What Supabase puts on the link when it will not honour it — query or fragment, both seen.
  // The server says the same of a link past its hour and of one that has done its work, pressed again
  // or opened ahead of the diver by a mail program that checks links. The second has confirmed the
  // address, and *Ask for a new one* alone sent that diver to sign up again, for a mail that the server
  // does not send to an account that is confirmed.
  it('says an old link no longer works and what to try, wherever the link carries the error', async () => {
    const { client, auth } = fakeClient();
    const expired = 'error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired';
    expect(await completeAuthLink(client, `ponor://?${expired}`, UNWIRED)).toEqual({ kind: 'failed', message: linkNotValid() });
    expect(await completeAuthLink(client, `ponor://#${expired}`, UNWIRED)).toEqual({ kind: 'failed', message: linkNotValid() });
    expect(linkNotValid()).toBe('That link no longer works. Try signing in with your password, or ask for a new one.');
    expect(await completeAuthLink(client, 'ponor://?error=server_error', UNWIRED)).toEqual({ kind: 'failed', message: linkFailed() });
    expect(auth.exchangeCodeForSession).not.toHaveBeenCalled();
  });

  // The code arrived but this phone cannot use it — most often because the mail was asked for
  // on another phone, or asked for twice. The address is confirmed either way; signing in with
  // the password still works, which is what the sentence says.
  it('says so when the code cannot be used here, and adopts nothing', async () => {
    const { client, auth } = fakeClient();
    const { logbook, claim } = wiredLogbook();
    auth.exchangeCodeForSession.mockResolvedValueOnce({
      data: { session: null, user: null, redirectType: null },
      error: new AuthApiError('invalid flow state', 404, 'flow_state_not_found'),
    });
    expect(await completeAuthLink(client, 'ponor://?code=x', logbook)).toEqual({ kind: 'failed', message: linkFailed() });

    auth.exchangeCodeForSession.mockResolvedValueOnce({
      data: { session: null, user: null, redirectType: null },
      error: new AuthApiError('expired', 400, 'flow_state_expired'),
    });
    expect(await completeAuthLink(client, 'ponor://?code=x', logbook)).toEqual({ kind: 'failed', message: confirmedLate(), confirmed: true });

    auth.exchangeCodeForSession.mockRejectedValueOnce(new AuthRetryableFetchError('Network request failed', 0));
    expect(await completeAuthLink(client, 'ponor://?code=x', logbook)).toEqual({ kind: 'failed', message: serverUnreachable() });
    expect(claim).not.toHaveBeenCalled();
  });
});

/**
 * The link's own half of `completeAuthLink`, for the browser tab that has no logbook to claim (#173).
 */
describe('openAuthLink', () => {
  const recovery = { data: { session: SESSION, user: USER, redirectType: 'recovery' }, error: null };

  it('answers with the session, and whether a new password is what it was for', async () => {
    const { client, auth } = fakeClient();
    expect(await openAuthLink(client, 'https://ponor.app/?code=abc')).toEqual({ kind: 'opened', session: SESSION, recovery: false });
    auth.exchangeCodeForSession.mockResolvedValueOnce(recovery);
    expect(await openAuthLink(client, 'https://ponor.app/?code=r-9')).toEqual({ kind: 'opened', session: SESSION, recovery: true });
  });

  it('remembers that a new password is owed after a reset link, and after any other that it is not', async () => {
    const { client, auth } = fakeClient();
    await openAuthLink(client, 'https://ponor.app/?code=abc');
    expect(forgetNewPassword).toHaveBeenCalledTimes(1);
    expect(oweNewPassword).not.toHaveBeenCalled();
    auth.exchangeCodeForSession.mockResolvedValueOnce(recovery);
    await openAuthLink(client, 'https://ponor.app/?code=r-9');
    expect(oweNewPassword).toHaveBeenCalledWith('u1');
    expect(forgetNewPassword).toHaveBeenCalledTimes(1);
  });

  it('says a link was not used when the server never answered, and keeps it usable', async () => {
    const { client, auth } = fakeClient();
    auth.exchangeCodeForSession.mockResolvedValueOnce({
      data: { session: null, user: null, redirectType: null },
      error: new AuthRetryableFetchError('Load failed', 0),
    });
    Object.assign(auth, { storageKey: 'sb-test-auth-token' });
    mockKept.set(VERIFIER, '"v"');
    auth.exchangeCodeForSession.mockReset().mockImplementationOnce(async () => {
      mockKept.delete(VERIFIER);
      return { data: { session: null, user: null, redirectType: null }, error: new AuthRetryableFetchError('Load failed', 0) };
    });
    expect(await openAuthLink(client, 'https://ponor.app/?code=x')).toEqual({ kind: 'failed', message: serverUnreachable(), used: false });
    expect(mockKept.get(VERIFIER)).toBe('"v"');
    expect(mockMarkUsed).not.toHaveBeenCalled();
    expect(mockLinkFailed).not.toHaveBeenCalled();
  });

  it('says a link is used up when the server refused it', async () => {
    const { client, auth } = fakeClient();
    auth.exchangeCodeForSession.mockResolvedValueOnce({
      data: { session: null, user: null, redirectType: null },
      error: new AuthApiError('gone', 404, 'flow_state_not_found'),
    });
    expect(await openAuthLink(client, 'https://ponor.app/?code=x')).toEqual({ kind: 'failed', message: linkFailed(), used: true });
    expect(await openAuthLink(client, 'https://ponor.app/?error_code=otp_expired')).toEqual({ kind: 'failed', message: linkNotValid(), used: true });
    // The browser's other tab, waiting for this mail, learns of it too.
    expect(mockLinkFailed.mock.calls).toEqual([['unusable'], ['notValid']]);
    await openAuthLink(client, 'https://ponor.app/?code=good');
    expect(mockMarkUsed.mock.calls.map(([url]) => url)).toEqual(['https://ponor.app/?code=x', 'https://ponor.app/?error_code=otp_expired', 'https://ponor.app/?code=good']);
  });
});

/**
 * A magic link signs in and says nothing of a password, so the phone remembers whose it asked for (#176).
 */
describe('a link asked for with *Forgot password?*', () => {
  const JANA = { access_token: 'fake', user: { id: 'u1', email: 'jana@example.com' } };
  const signsIn = (auth: FakeAuth, session = JANA) =>
    auth.exchangeCodeForSession.mockResolvedValueOnce({ data: { session, user: session.user, redirectType: null }, error: null });

  it('is for a new password, once', async () => {
    const { client, auth } = fakeClient();
    await requestPasswordReset(client, 'Jana@Example.com');
    signsIn(auth);
    expect(await openAuthLink(client, 'ponor://?code=m-1')).toMatchObject({ kind: 'opened', recovery: true });
    signsIn(auth);
    expect(await openAuthLink(client, 'ponor://?code=c-2')).toMatchObject({ kind: 'opened', recovery: false });
  });

  it('is not what another account’s link is for', async () => {
    const { client, auth } = fakeClient();
    await requestPasswordReset(client, 'petr@example.com');
    signsIn(auth);
    expect(await openAuthLink(client, 'ponor://?code=c-1')).toMatchObject({ kind: 'opened', recovery: false });
  });

  it('is settled by signing in with a password, by a new account, and by signing out', async () => {
    const { client, auth } = fakeClient();
    const { logbook } = wiredLogbook();
    const acts = [
      () => authenticate(client, 'signIn', { email: 'jana@example.com', password: 'x' }, logbook),
      () => authenticate(client, 'signUp', { email: 'new@example.com', password: 'x' }, logbook),
      () => endSession(client, logbook),
    ];
    for (const act of acts) {
      await requestPasswordReset(client, 'jana@example.com');
      await act();
      signsIn(auth);
      expect(await openAuthLink(client, 'ponor://?code=c-1')).toMatchObject({ kind: 'opened', recovery: false });
    }
  });

  // The mail can be read before its request has answered, and an iPhone puts the tab that asked to
  // sleep meanwhile.
  it('is known before the server has answered', async () => {
    const { client, auth } = fakeClient();
    let keptThen: string[] = [];
    auth.signInWithOtp.mockImplementationOnce(async () => {
      keptThen = [...mockKept.values()];
      return { data: { user: null, session: null }, error: null };
    });
    await requestPasswordReset(client, 'jana@example.com');
    expect(keptThen).toEqual(['jana@example.com']);
  });

  it('is not waited for at an address with no account', async () => {
    const { client, auth } = fakeClient();
    auth.signInWithOtp.mockResolvedValueOnce({ data: { user: null, session: null }, error: new AuthApiError('no', 422, 'otp_disabled') });
    await requestPasswordReset(client, 'jana@example.com');
    expect(mockKept.has('ponor-reset-asked')).toBe(false);
  });

  // Before the address is confirmed, the server drops the sign-up's password as it is asked for a new
  // one, and takes no other from a second sign-up. Whatever link then signs the diver in, they have
  // no password until they choose one.
  it('stays asked for when the same address signs up once more', async () => {
    const { client, auth } = fakeClient();
    const { logbook } = wiredLogbook();
    await requestPasswordReset(client, 'jana@example.com');
    await authenticate(client, 'signUp', { email: ' Jana@Example.com', password: 'x' }, logbook);
    signsIn(auth);
    expect(await openAuthLink(client, 'ponor://?code=c-1')).toMatchObject({ kind: 'opened', recovery: true });
  });

  it('stays asked for when the mail could not go, and then no link sends the diver to a password they do not have', async () => {
    const { client, auth } = fakeClient();
    auth.signInWithOtp.mockResolvedValueOnce({ data: null, error: new AuthApiError('wait', 429, 'over_email_send_rate_limit') });
    expect((await requestPasswordReset(client, 'jana@example.com')).kind).toBe('failed');
    auth.exchangeCodeForSession.mockResolvedValueOnce({
      data: { session: null, user: null, redirectType: null },
      error: new AuthApiError('no verifier', 400, 'pkce_code_verifier_not_found'),
    });
    expect(await openAuthLink(client, 'ponor://?code=c-1')).toEqual({ kind: 'failed', message: linkExpired(), used: true });
  });

  /** A request that is refused, with auth-js's verifier written over and then deleted, as it does. */
  async function refusedFor(email: string, error: Error) {
    const { client, auth } = fakeClient();
    Object.assign(auth, { storageKey: 'sb-test-auth-token' });
    auth.signInWithOtp.mockImplementationOnce(async () => {
      mockKept.delete(VERIFIER);
      return { data: { user: null, session: null }, error };
    });
    await requestPasswordReset(client, email);
  }
  const WAIT = new AuthApiError('wait', 429, 'over_email_send_rate_limit');
  const NO_ACCOUNT = new AuthApiError('no', 422, 'otp_disabled');
  const OFFLINE = new AuthRetryableFetchError('Failed to fetch', 0);

  // Found in review: a press that came to nothing killed the link already on its way, a typo that
  // happens to be an address among them.
  it.each([
    ['pressed for an address with no account', 'jama@example.com', NO_ACCOUNT],
    ['pressed for another account too soon', 'petr@example.com', WAIT],
    ['pressed with no signal', 'petr@example.com', OFFLINE],
  ])('outlives another press that is refused: %s', async (_what, email, error) => {
    const { client } = fakeClient();
    await requestPasswordReset(client, 'jana@example.com');
    mockKept.set(VERIFIER, '"first"');
    await refusedFor(email, error);
    expect(mockKept.get(VERIFIER)).toBe('"first"');
    expect([...mockKept.values()]).toContain('jana@example.com');
  });

  // Seen against the real server: it writes the second request down before it refuses it, and then
  // checks the first mail's link against the second. So the second is not sent.
  it.each([null, NO_ACCOUNT])('is not asked for twice within the minute, and says to wait, account or none: %s', async (error) => {
    const { client, auth } = fakeClient();
    auth.signInWithOtp.mockResolvedValueOnce({ data: { user: null, session: null }, error });
    expect((await requestPasswordReset(client, 'jana@example.com')).kind).toBe('resetSent');
    const kept = new Map(mockKept);
    expect(await requestPasswordReset(client, 'Jana@example.com')).toEqual({ kind: 'failed', message: tooManyTries() });
    expect(auth.signInWithOtp).toHaveBeenCalledTimes(1);
    expect(mockKept).toEqual(kept);
    // Another address is another matter.
    expect((await requestPasswordReset(client, 'petr@example.com')).kind).toBe('resetSent');
  });

  it('can be asked for again at once when the mail did not go', async () => {
    const { client, auth } = fakeClient();
    auth.signInWithOtp.mockResolvedValueOnce({ data: null, error: OFFLINE });
    expect((await requestPasswordReset(client, 'jana@example.com')).kind).toBe('failed');
    expect((await requestPasswordReset(client, 'jana@example.com')).kind).toBe('resetSent');
  });

  // Nothing reached the server, so nothing about the account has changed, and a sign-up with the same
  // address that follows is an ordinary one.
  it('is not asked for by a press the server never heard of', async () => {
    await refusedFor('jana@example.com', OFFLINE);
    expect(mockKept.size).toBe(0);
  });

  it.each([WAIT, new AuthRetryableFetchError('Error sending magic link email', 500)])('is asked for by one it refused after all: %s', async (error) => {
    await refusedFor('jana@example.com', error);
    expect([...mockKept.values()]).toEqual(['jana@example.com']);
  });

  it('keeps the link of a sign-up alive when a second one is refused', async () => {
    const { client, auth } = fakeClient();
    Object.assign(auth, { storageKey: 'sb-test-auth-token' });
    mockKept.set(VERIFIER, '"first"');
    auth.signUp.mockImplementationOnce(async () => {
      mockKept.delete(VERIFIER);
      return { data: { session: null, user: null }, error: WAIT };
    });
    await authenticate(client, 'signUp', { email: 'jana@example.com', password: 'x' }, wiredLogbook().logbook);
    expect(mockKept.get(VERIFIER)).toBe('"first"');
  });

  // An error the server wrote into the address is read by the same rule as one it answers.
  // And never to sign in: this diver has no password to do it with.
  it.each(['flow_state_not_found', 'otp_expired'])('says to ask again whatever the address says went wrong: %s', async (code) => {
    const { client } = fakeClient();
    await requestPasswordReset(client, 'jana@example.com');
    expect(await openAuthLink(client, `ponor://?error=server_error&error_code=${code}`)).toEqual({ kind: 'failed', message: linkExpired(), used: true });
    expect(mockLinkFailed.mock.calls).toEqual([['expired']]);
  });

  it('has run out when it comes too late, and says to ask again', async () => {
    const { client, auth } = fakeClient();
    await requestPasswordReset(client, 'jana@example.com');
    auth.exchangeCodeForSession.mockResolvedValueOnce({
      data: { session: null, user: null, redirectType: null },
      error: new AuthApiError('expired', 400, 'flow_state_expired'),
    });
    expect(await openAuthLink(client, 'ponor://?code=m-1')).toEqual({ kind: 'failed', message: linkExpired(), used: true });
  });
});

/**
 * The server confirms the address as it makes the code, and only the code then runs out, five minutes
 * after the sign-up (#176). *Ask for a new one* sent the diver after a mail they do not need.
 */
describe('a confirmation link pressed too late', () => {
  // auth-js marks the verifier of a reset, which is all that tells a mail asked for before #176 apart
  // once its code has run out. The exchange deletes it.
  it('is not what a reset asked for by an older build is', async () => {
    const { client, auth } = fakeClient();
    Object.assign(auth, { storageKey: 'sb-test-auth-token' });
    mockKept.set('sb-test-auth-token-code-verifier', JSON.stringify('v3rifier/recovery'));
    auth.exchangeCodeForSession.mockImplementationOnce(async () => {
      mockKept.clear();
      return { data: { session: null, user: null, redirectType: null }, error: new AuthApiError('expired', 400, 'flow_state_expired') };
    });
    expect(await openAuthLink(client, 'ponor://?code=r-1')).toEqual({ kind: 'failed', message: linkExpired(), used: true });
  });

  it('says that the address is confirmed and to sign in with the password', async () => {
    const { client, auth } = fakeClient();
    const { logbook, claim } = wiredLogbook();
    auth.exchangeCodeForSession.mockResolvedValue({
      data: { session: null, user: null, redirectType: null },
      error: new AuthApiError('expired', 400, 'flow_state_expired'),
    });
    expect(await openAuthLink(client, 'ponor://?code=c-1')).toEqual({ kind: 'failed', message: confirmedLate(), used: true, confirmed: true });
    expect(await completeAuthLink(client, 'ponor://?code=c-1', logbook)).toEqual({ kind: 'failed', message: confirmedLate(), confirmed: true });
    expect(mockLinkFailed).toHaveBeenCalledWith('confirmedLate');
    expect(confirmedLate()).toBe('Your email is confirmed, but the link came too late to sign you in. Sign in with your password.');
    expect(claim).not.toHaveBeenCalled();
  });
});

/** Who is no longer asked for a new password, and who has given one (#173, a browser's record). */
describe('the new password a browser remembers', () => {
  // The form says it is saved before the record does (`NewPasswordForm.tsx`), so nothing here may.
  it('is not settled by the server’s yes alone', async () => {
    const { client } = fakeClient();
    expect(await setNewPassword(client, 'correct horse')).toEqual({ ok: true });
    expect(newPasswordSaved).not.toHaveBeenCalled();
  });

  // #173: the mail's tab goes on saying it was turned away until the logbook takes its account.
  it('comes with the account: a sign-in the logbook takes withdraws an earlier refusal, a refused one does not', async () => {
    const { client } = fakeClient();
    await authenticate(client, 'signIn', { email: 'a@b.c', password: 'x' }, wiredLogbook().logbook);
    expect(mockTakenBack).toHaveBeenCalledWith('u1');
    mockTakenBack.mockClear();
    const refused = wiredLogbook({ claim: jest.fn().mockResolvedValue({ kind: 'refused', previous: { id: 'u0', email: null }, pending: 1 }) });
    await authenticate(client, 'signIn', { email: 'a@b.c', password: 'x' }, refused.logbook);
    expect(mockTakenBack).not.toHaveBeenCalled();
  });

  it('is forgotten when the diver signs in with a password, signs out, or is turned away', async () => {
    const { client, auth } = fakeClient();
    const { logbook } = wiredLogbook();
    await authenticate(client, 'signIn', { email: 'a@b.c', password: 'x' }, logbook);
    expect(forgetNewPassword).toHaveBeenCalledTimes(1);
    await endSession(client, logbook);
    expect(forgetNewPassword).toHaveBeenCalledTimes(2);
    auth.exchangeCodeForSession.mockResolvedValueOnce({ data: { session: SESSION, user: USER, redirectType: 'recovery' }, error: null });
    const refused = wiredLogbook({ claim: jest.fn().mockResolvedValue({ kind: 'refused', previous: { id: 'u0', email: null }, pending: 1 }) });
    await completeAuthLink(client, 'https://ponor.app/?code=r-9', refused.logbook);
    expect(forgetNewPassword).toHaveBeenCalledTimes(3);
  });
});

describe('isAuthLink', () => {
  it('knows a mail link from every other link the app is opened with', () => {
    expect(isAuthLink('ponor://?code=abc')).toBe(true);
    // As the auth server really writes it, the language of #14's mails beside the code.
    expect(isAuthLink('ponor:?code=abc&lang=cs')).toBe(true);
    expect(isAuthLink('ponor://#error=access_denied&error_code=otp_expired')).toBe(true);
    expect(isAuthLink('ponor://?error=server_error')).toBe(true);
    expect(isAuthLink('ponor://account')).toBe(false);
    expect(isAuthLink('ponor://?code=')).toBe(false);
    expect(isAuthLink('exp+ponor://expo-development-client/?url=http%3A%2F%2F192.168.1.2%3A8081')).toBe(false);
  });
});

describe('setNewPassword', () => {
  it('refuses an empty password without asking the server', async () => {
    const { client, auth } = fakeClient();
    expect(await setNewPassword(client, '')).toEqual({ ok: false, message: passwordRequired() });
    expect(auth.updateUser).not.toHaveBeenCalled();
  });

  // Byte for byte, for `authenticate`'s own reason: a trimmed password is a different password.
  it('sets the password exactly as typed', async () => {
    const { client, auth } = fakeClient();
    expect(await setNewPassword(client, '  new pass  ')).toEqual({ ok: true });
    expect(auth.updateUser).toHaveBeenCalledWith({ password: '  new pass  ' });
  });

  it('says why a password was refused, in the app’s own words', async () => {
    const { client, auth } = fakeClient();
    auth.updateUser.mockResolvedValueOnce({ data: { user: null }, error: new AuthApiError('weak', 422, 'weak_password') });
    expect(await setNewPassword(client, 'a')).toEqual({ ok: false, message: passwordTooWeak() });
    auth.updateUser.mockResolvedValueOnce({ data: { user: null }, error: new AuthApiError('same', 422, 'same_password') });
    expect(await setNewPassword(client, 'a')).toEqual({ ok: false, message: samePassword() });
    auth.updateUser.mockRejectedValueOnce(new AuthRetryableFetchError('Network request failed', 0));
    expect(await setNewPassword(client, 'a')).toEqual({ ok: false, message: serverUnreachable() });
    auth.updateUser.mockResolvedValueOnce({ data: { user: null }, error: new AuthApiError('?', 500, 'unexpected_failure') });
    expect(await setNewPassword(client, 'a')).toEqual({ ok: false, message: passwordChangeFailed() });
  });
});

// ---------------------------------------------------------------------------------------
// Czech (M3h)
// ---------------------------------------------------------------------------------------

/**
 * **Asserted as words rather than against the functions themselves**, and the difference is the
 * whole value of it: every other test in this file compares `messageFor(...)` with the same
 * function it dispatches to, which pins the DISPATCH and can never fail over what a sentence
 * says. These two are the wording, in the language that has to be looked up for it.
 */
describe('in Czech', () => {
  afterEach(() => {
    setActiveLanguage('en');
  });

  it('says what it refuses in Czech, one sentence per cause', () => {
    setActiveLanguage('cs');
    expect(credentialRefusal({ email: '', password: 'x' })?.message).toBe(
      'Zadejte svoji e-mailovou adresu.',
    );
    expect(messageFor({ code: 'invalid_credentials' }, 'signIn')).toBe(
      'Tento e-mail a heslo neodpovídají žádnému účtu.',
    );
    expect(messageFor({ code: 'email_not_confirmed' }, 'signIn')).toBe(
      'Tento účet zatím není potvrzený. Otevřete odkaz v e-mailu, který na tu adresu přišel, a pak se přihlaste.',
    );
    // The two "anything else" sentences stay two, because they name what did not happen.
    expect(messageFor({ code: 'unheard_of' }, 'signIn')).toBe('Přihlášení se nezdařilo. Zkuste to znovu.');
    expect(messageFor({ code: 'unheard_of' }, 'signUp')).toBe('Účet se nepodařilo vytvořit. Zkuste to znovu.');
  });

  it('names both causes of a request that got no answer or a 5xx, and blames neither, in Czech (#8)', () => {
    setActiveLanguage('cs');
    expect(serverUnreachable()).toBe(
      'Server se nepodařilo kontaktovat — buď tu není připojení, nebo server nefunguje. Váš deník je v bezpečí v telefonu; zkuste to později.',
    );
    expect(deleteAccountFailed()).toBe('Váš účet se nepodařilo kontaktovat, takže se nic nesmazalo. Zkuste to znovu později.');
  });

  it('says why a mail can’t go, in the owner’s approved Czech (#14)', () => {
    setActiveLanguage('cs');
    expect(mailsUsedUp('confirm')).toBe(
      'Dnes už další e-mail poslat nemůžeme. Účet se nevytvořil, zkuste to prosím zítra. Váš deník zůstává v telefonu.',
    );
    expect(mailFailed('confirm')).toBe('E-mail se teď nepodařilo odeslat. Účet se nevytvořil, zkuste to později.');
    expect(mailsUsedUp('reset')).toBe('Dnes už další e-mail poslat nemůžeme. Zkuste to prosím zítra.');
    expect(mailFailed('reset')).toBe('E-mail se teď nepodařilo odeslat. Zkuste to později.');
  });

  it('names no cause when the account has not received what this phone holds, in Czech (#74)', () => {
    setActiveLanguage('cs');
    expect(unpushedChanges()).toBe(
      'Tento telefon má ponory, které váš účet ještě nedostal. Nic se nevymazalo a jste stále přihlášeni — zkuste to znovu později.',
    );
    expect(startOverUnpushed()).toBe('V tomto zařízení smazáno. Váš účet zatím smazání nedostal — odejde, jakmile se synchronizace podaří.');
  });
});
