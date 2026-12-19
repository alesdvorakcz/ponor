import * as Location from 'expo-location';
import { Platform } from 'react-native';

import {
  COARSEST_USABLE_ALTITUDE_ACCURACY_M,
  COARSEST_USABLE_FIX_M,
  currentPosition,
  freshRoughPosition,
  GRANTED_POSITION_TIMEOUT_MS,
  grantedPosition,
  POSITION_ACCURACY,
  POSITION_REFUSALS,
  POSITION_TIMEOUT_MS,
  ROUGH_POSITION_MAX_AGE_MS,
  ROUGH_POSITION_TIMEOUT_MS,
  roughPosition,
} from './location';
import { locationPermission, requestLocationPermission } from './locationPermission';

/**
 * The one call this module makes to the device itself. Everything else expo-location exports —
 * `Accuracy` above all, which is what `POSITION_ACCURACY` is asserted against below — stays
 * the library's own, on `locationPermission.test.ts`'s reasoning: the device is faked, the
 * vocabulary is not.
 */
jest.mock('expo-location', () => ({
  ...jest.requireActual('expo-location'),
  getCurrentPositionAsync: jest.fn(),
  getLastKnownPositionAsync: jest.fn(),
}));

/**
 * **The permission owner is mocked, not re-driven through expo-location** — the same split
 * every screen test in this codebase makes with `db/dives`. What is being checked here is the
 * mapping from a permission state to what a diver waiting for a pin is told, and driving that
 * through a second module's internals would test both and pin neither: a change to how a
 * denial is *detected* would fail here as loudly as a change to what it *means*.
 */
jest.mock('./locationPermission', () => ({
  locationPermission: jest.fn(),
  requestLocationPermission: jest.fn(),
}));

const mockFix = Location.getCurrentPositionAsync as jest.Mock;
const mockLastKnown = Location.getLastKnownPositionAsync as jest.Mock;
const mockStanding = locationPermission as jest.Mock;
const mockRequest = requestLocationPermission as jest.Mock;

/** A position object shaped like the library's own — every field of `LocationObjectCoords`,
 * because the module destructures three of them and a fixture holding only those three would
 * agree with the code rather than with the device. */
function fixAt(
  latitude: number,
  longitude: number,
  accuracy: number | null = 8,
  altitude: number | null = null,
  altitudeAccuracy: number | null = null,
) {
  return {
    coords: { latitude, longitude, accuracy, altitude, altitudeAccuracy, heading: null, speed: null },
    timestamp: 1_756_000_000_000,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockStanding.mockResolvedValue('granted');
  mockRequest.mockResolvedValue('granted');
  mockFix.mockResolvedValue(fixAt(28.51234, 34.51234));
  mockLastKnown.mockResolvedValue(null);
});

// Only the two timeout tests fake anything, and a faked clock leaking into the next test in
// the file is the order-dependent green this codebase's own stubbing notes warn about.
// `useRealTimers()` is a no-op when nothing was faked.
afterEach(() => {
  jest.useRealTimers();
});

describe('a fix a diver can pin a new place with', () => {
  it('hands back the pair the device reported', async () => {
    expect(await currentPosition()).toEqual({ found: true, latitude: 28.51234, longitude: 34.51234 });
  });

  it('hands back the altitude the fix carries on iOS when the phone vouches for it', async () => {
    mockFix.mockResolvedValue(fixAt(28.5, 34.5, 8, 312.6, 8));
    expect(await currentPosition('ios')).toEqual({ found: true, latitude: 28.5, longitude: 34.5, altitude: 312.6 });
  });

  it('keeps a negative altitude and a zero one — below sea level and at it are answers', async () => {
    mockFix.mockResolvedValue(fixAt(31.5, 35.4, 8, -430.2, 5));
    expect(await currentPosition('ios')).toMatchObject({ found: true, altitude: -430.2 });
    mockFix.mockResolvedValue(fixAt(31.5, 35.4, 8, 0, 5));
    expect(await currentPosition('ios')).toMatchObject({ found: true, altitude: 0 });
  });

  // iOS reports an altitude it cannot vouch for (the simulator's 0) with a negative vertical
  // accuracy; a published site altitude must not be an unverified figure.
  it.each([-1, null, 0, Number.NaN])('says no altitude when its accuracy is %s', async (altitudeAccuracy) => {
    mockFix.mockResolvedValue(fixAt(28.5, 34.5, 8, 0, altitudeAccuracy));
    const outcome = await currentPosition('ios');
    expect(outcome).toEqual({ found: true, latitude: 28.5, longitude: 34.5 });
    expect(outcome).not.toHaveProperty('altitude');
  });

  it.each([null, Number.NaN, Number.POSITIVE_INFINITY])('says no altitude for %s', async (altitude) => {
    mockFix.mockResolvedValue(fixAt(28.5, 34.5, 8, altitude, 8));
    const outcome = await currentPosition('ios');
    expect(outcome).toEqual({ found: true, latitude: 28.5, longitude: 34.5 });
    expect(outcome).not.toHaveProperty('altitude');
  });

  it('keeps the altitude at the accuracy limit and drops it one metre past', async () => {
    mockFix.mockResolvedValue(fixAt(28.5, 34.5, 8, 312.6, COARSEST_USABLE_ALTITUDE_ACCURACY_M));
    expect(await currentPosition('ios')).toMatchObject({ altitude: 312.6 });
    mockFix.mockResolvedValue(fixAt(28.5, 34.5, 8, 312.6, 60));
    expect(await currentPosition('ios')).not.toHaveProperty('altitude');
  });

  // expo-location on Android passes height above the WGS 84 ellipsoid (~+45 m on the Adriatic),
  // not above sea level, so it is never offered as a site's altitude.
  it.each(['android', 'web'] as const)('never offers an altitude on %s, whatever the accuracy', async (os) => {
    mockFix.mockResolvedValue(fixAt(28.5, 34.5, 8, 312.6, 8));
    const outcome = await currentPosition(os);
    expect(outcome).toEqual({ found: true, latitude: 28.5, longitude: 34.5 });
    expect(outcome).not.toHaveProperty('altitude');
  });

  it('asks for ten-metre accuracy — the owner’s call, and one level of the library’s own scale', async () => {
    // A single deliberate fix rather than a tracking session, so `Balanced`'s hundred metres
    // is too coarse for an entry point somebody wants to find again and `BestForNavigation`
    // spins up sensors that buy nothing on one shot. Asserted against the library's own enum
    // rather than the number 4, so this states the decision instead of the encoding.
    await currentPosition();
    expect(mockFix).toHaveBeenCalledWith({ accuracy: Location.Accuracy.High });
    expect(POSITION_ACCURACY).toBe(Location.Accuracy.High);
  });

  // What this finds is stored, for everyone. `expo-location` asks a browser for a position of any age, so
  // a tab left open since the harbour would pin the site in the harbour.
  it('tells a browser that no kept position will do, and a phone nothing it does not read', async () => {
    mockFix.mockResolvedValue(fixAt(28.5, 34.5));
    await currentPosition('web');
    expect(mockFix).toHaveBeenLastCalledWith({ accuracy: POSITION_ACCURACY, maximumAge: 0, timeout: POSITION_TIMEOUT_MS });
    await currentPosition('ios');
    expect(mockFix).toHaveBeenLastCalledWith({ accuracy: POSITION_ACCURACY });
  });

  it('never asks for the permission it already has', async () => {
    // The read/request split, from the fix's side: a granted device is not sent through the
    // asking path at all, which is what keeps a routine tap from touching the one API that can
    // raise a system sheet.
    await currentPosition();
    expect(mockStanding).toHaveBeenCalledTimes(1);
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('asks when the standing answer is not a grant, and takes the fix when the diver allows it', async () => {
    mockStanding.mockResolvedValue('undetermined');
    mockRequest.mockResolvedValue('granted');
    expect(await currentPosition()).toEqual({ found: true, latitude: 28.51234, longitude: 34.51234 });
    expect(mockRequest).toHaveBeenCalledTimes(1);
  });
});

describe('what a permission that is not a grant means to a diver waiting for a pin', () => {
  it.each([
    ['servicesOff', 'servicesOff'],
    ['denied', 'denied'],
    // The sheet was dismissed without an answer. The permission genuinely is not granted, so
    // the `denied` sentence — which names where the switch is and invites another tap — is
    // true of it, and a sixth refusal would say the same thing in more words.
    ['undetermined', 'denied'],
    // A query that failed is not a diver who refused: sending them to change a setting they
    // may already have set would be the one unhelpful thing this mapping could do.
    ['unknown', 'failed'],
  ])('reports %s as %s', async (permission, reason) => {
    mockStanding.mockResolvedValue(permission);
    mockRequest.mockResolvedValue(permission);
    expect(await currentPosition()).toEqual({ found: false, reason });
    // ...and no fix was ever requested, which is the half that matters on a device where
    // asking anyway would throw or, worse, quietly return a cached position.
    expect(mockFix).not.toHaveBeenCalled();
  });
});

describe('a fix too rough to be a dive site', () => {
  it('refuses one worse than the threshold rather than printing it to five decimals', async () => {
    // §0.4's rule pointed at a different number. `formatCoordinates` renders five decimals —
    // about a metre — and §6 gives a dive no accuracy column to qualify that with, so a
    // half-kilometre fix stored here becomes a permanent one-metre claim. §5 settles it: a
    // dive's own point OUTRANKS the community site's pin on the personal map, so a rough one
    // does not add detail, it displaces something better.
    mockFix.mockResolvedValue(fixAt(28.5, 34.5, COARSEST_USABLE_FIX_M + 1));
    expect(await currentPosition()).toEqual({ found: false, reason: 'imprecise' });
  });

  it('takes one exactly at the threshold, which is the boundary the constant names', async () => {
    // The other side of the same line, so `>` cannot quietly become `>=` (or the reverse)
    // without a failure. A test that only checked a wildly bad fix would pass either way.
    mockFix.mockResolvedValue(fixAt(28.5, 34.5, COARSEST_USABLE_FIX_M));
    expect(await currentPosition()).toEqual({ found: true, latitude: 28.5, longitude: 34.5 });
  });

  it('takes a fix that reports no accuracy at all', async () => {
    // `accuracy` is documented nullable on web. Refusing for want of the number that says how
    // good a fix is would turn a missing measurement into a missing feature.
    mockFix.mockResolvedValue(fixAt(28.5, 34.5, null));
    expect(await currentPosition()).toEqual({ found: true, latitude: 28.5, longitude: 34.5 });
  });

  it('takes a fix whose accuracy is not a number this build can compare', async () => {
    // A `NaN` from a platform that reports "unknown" as one. `NaN > 100` is false, so the
    // threshold would let it through anyway — this pins that the guard reads it deliberately
    // rather than by accident of how `NaN` compares.
    mockFix.mockResolvedValue(fixAt(28.5, 34.5, Number.NaN));
    expect(await currentPosition()).toEqual({ found: true, latitude: 28.5, longitude: 34.5 });
  });
});

describe('a device that does not answer', () => {
  /**
   * What a promise that never settles is allowed to look like to an assertion.
   *
   * **A test that simply awaited it would hang rather than fail**, and Jest's own timeout is
   * faked along with everything else the moment `useFakeTimers` is on — so deleting the race
   * inside `withTimeout` would produce a suite that never ends instead of a red line. That is
   * a failure nobody can read: this hands the assertion a real-clock escape so the mutation
   * reports what it broke.
   */
  const STILL_WAITING = 'still waiting';

  function orStillWaiting(work: Promise<unknown>): Promise<unknown> {
    // Real timers, deliberately: this is the one thing in the test that must not be advanced
    // by the fake clock the subject is being driven with.
    jest.useRealTimers();
    return Promise.race([work, new Promise((resolve) => setTimeout(() => resolve(STILL_WAITING), 50))]);
  }

  it('gives up after the timeout rather than leaving the row locating for the rest of the dive', async () => {
    // `getCurrentPositionAsync` takes no timeout of its own and resolves only once the
    // platform has a fix good enough for the accuracy asked for — which, on a cold receiver
    // below deck, can be never. Driven with a promise that genuinely never settles, so the
    // race is what has to answer.
    jest.useFakeTimers();
    mockFix.mockReturnValue(new Promise(() => {}));
    const asked = currentPosition();
    await jest.advanceTimersByTimeAsync(POSITION_TIMEOUT_MS);
    await expect(orStillWaiting(asked)).resolves.toEqual({ found: false, reason: 'timedOut' });
  });

  it('is still waiting a moment before the timeout, so the ceiling is the one it declares', async () => {
    // The control for the test above: without it, `POSITION_TIMEOUT_MS` could be one
    // millisecond and every assertion in this file would still pass.
    jest.useFakeTimers();
    let settled = false;
    mockFix.mockReturnValue(new Promise(() => {}));
    const asked = currentPosition().then((outcome) => {
      settled = true;
      return outcome;
    });
    await jest.advanceTimersByTimeAsync(POSITION_TIMEOUT_MS - 1);
    expect(settled).toBe(false);
    await jest.advanceTimersByTimeAsync(1);
    await expect(orStillWaiting(asked)).resolves.toEqual({ found: false, reason: 'timedOut' });
  });

  it('reports a receiver that gave up as a failure rather than throwing into the form', async () => {
    // §1: this is called from a row on the dive form, and an exception escaping into a save
    // flow is how "never block a save" gets broken by accident.
    mockFix.mockRejectedValue(new Error('location unavailable'));
    await expect(currentPosition()).resolves.toEqual({ found: false, reason: 'failed' });
  });

  it.each([
    ['a latitude that is not a number', Number.NaN, 34.5],
    ['a longitude that is not a number', 28.5, Number.POSITIVE_INFINITY],
  ])('refuses %s rather than writing it to a dive', async (_case, latitude, longitude) => {
    // It should be unreachable — the native side types both as `number` — but this value is
    // about to be written to a dive and read back as a place, and catching it at the far end
    // would leave a `NaN` in the column with nothing on screen to say so.
    mockFix.mockResolvedValue(fixAt(latitude, longitude));
    expect(await currentPosition()).toEqual({ found: false, reason: 'failed' });
  });
});

it('refuses only in the words it declares, and reaches every one of them', async () => {
  // The completeness half, and the reason `POSITION_REFUSALS` is a list rather than a bare
  // union: the screen keys a sentence off each of these, so a reason invented inside this
  // module would reach a `Record` that has no entry for it — a control that did nothing and
  // said nothing, which is the exact failure the sentences exist to prevent.
  const paths: (() => void)[] = [
    () => mockStanding.mockResolvedValue('servicesOff'),
    () => mockStanding.mockResolvedValue('denied'),
    () => mockStanding.mockResolvedValue('unknown'),
    () => mockFix.mockResolvedValue(fixAt(28.5, 34.5, COARSEST_USABLE_FIX_M + 1)),
    () => mockFix.mockRejectedValue(new Error('location unavailable')),
  ];
  const refused = new Set<string>();
  for (const arrange of paths) {
    jest.clearAllMocks();
    mockStanding.mockResolvedValue('granted');
    mockRequest.mockImplementation((): Promise<string> => mockStanding());
    mockFix.mockResolvedValue(fixAt(28.5, 34.5));
    arrange();
    const outcome = await currentPosition();
    if (!outcome.found) refused.add(outcome.reason);
  }
  // The timeout is the one path a fake-timer-free sweep cannot drive, so it is added from its
  // own tests above rather than left out of the completeness claim.
  refused.add('timedOut');
  expect([...refused].sort()).toEqual([...POSITION_REFUSALS].sort());
});

describe('a rough position for Near me', () => {
  it('returns a recent last-known fix without asking for a new one', async () => {
    // Near me draws a list and stores nothing, so a ten-minute-old position is as good as a
    // fresh one and costs the diver no receiver warm-up.
    mockLastKnown.mockResolvedValue(fixAt(43.06, 16.18));
    expect(await roughPosition()).toEqual({ found: true, latitude: 43.06, longitude: 16.18 });
    expect(mockLastKnown).toHaveBeenCalledWith({ maxAge: 600_000 });
    expect(ROUGH_POSITION_MAX_AGE_MS).toBe(600_000);
    expect(mockFix).not.toHaveBeenCalled();
  });

  // The ten minutes hold in a browser too: left to itself, `expo-location` takes a position of any age there.
  it('tells a browser the same ten minutes', async () => {
    const os = jest.replaceProperty(Platform, 'OS', 'web');
    await roughPosition();
    expect(mockFix).toHaveBeenLastCalledWith({
      accuracy: Location.Accuracy.Balanced,
      maximumAge: ROUGH_POSITION_MAX_AGE_MS,
      timeout: ROUGH_POSITION_TIMEOUT_MS,
    });
    os.restore();
  });

  it('asks for a balanced fix when there is no recent one', async () => {
    await roughPosition();
    expect(mockFix).toHaveBeenCalledWith({ accuracy: Location.Accuracy.Balanced });
  });

  it('accepts a coarse fix', async () => {
    mockFix.mockResolvedValue(fixAt(43.06, 16.18, 3000));
    expect(await roughPosition()).toEqual({ found: true, latitude: 43.06, longitude: 16.18 });
  });

  it('gives up after its own, shorter timeout', async () => {
    jest.useFakeTimers();
    mockFix.mockReturnValue(new Promise(() => {}));
    const asked = roughPosition();
    await jest.advanceTimersByTimeAsync(ROUGH_POSITION_TIMEOUT_MS);
    expect(ROUGH_POSITION_TIMEOUT_MS).toBe(10_000);
    await expect(asked).resolves.toEqual({ found: false, reason: 'timedOut' });
  });

  it('reports a device with Location Services off', async () => {
    mockStanding.mockResolvedValue('servicesOff');
    mockRequest.mockResolvedValue('servicesOff');
    expect(await roughPosition()).toEqual({ found: false, reason: 'servicesOff' });
    expect(mockFix).not.toHaveBeenCalled();
  });

  it('reports a denied permission', async () => {
    mockStanding.mockResolvedValue('denied');
    mockRequest.mockResolvedValue('denied');
    expect(await roughPosition()).toEqual({ found: false, reason: 'denied' });
    expect(mockFix).not.toHaveBeenCalled();
  });

  it('reports a receiver that threw as a failure', async () => {
    mockFix.mockRejectedValue(new Error('location unavailable'));
    await expect(roughPosition()).resolves.toEqual({ found: false, reason: 'failed' });
  });

  it('reports coordinates that are not numbers as a failure', async () => {
    mockFix.mockResolvedValue(fixAt(Number.NaN, 16.18));
    expect(await roughPosition()).toEqual({ found: false, reason: 'failed' });
  });
});

/**
 * **The maps' *Show where I am*** (#159): as rough as the list's, and never old. The picker's map shows
 * about two kilometres, so a position from ten minutes ago, on a boat, opens it without the diver in it.
 */
describe('a fresh rough position for a map', () => {
  it('never takes the last known position', async () => {
    mockLastKnown.mockResolvedValue(fixAt(43.06, 16.18));
    mockFix.mockResolvedValue(fixAt(43.2, 16.4));
    expect(await freshRoughPosition()).toEqual({ found: true, latitude: 43.2, longitude: 16.4 });
    expect(mockLastKnown).not.toHaveBeenCalled();
    expect(mockFix).toHaveBeenCalledWith({ accuracy: Location.Accuracy.Balanced });
  });

  // expo-location asks a browser for a position of any age (`maximumAge: Infinity`), so a tab left open
  // since the harbour would answer with the harbour.
  it('tells a browser that no kept position will do', async () => {
    mockFix.mockResolvedValue(fixAt(43.2, 16.4));
    const os = jest.replaceProperty(Platform, 'OS', 'web');
    await freshRoughPosition();
    expect(mockFix).toHaveBeenLastCalledWith({ accuracy: Location.Accuracy.Balanced, maximumAge: 0, timeout: ROUGH_POSITION_TIMEOUT_MS });
    os.restore();
  });

  it('accepts a coarse fix', async () => {
    mockFix.mockResolvedValue(fixAt(43.06, 16.18, 3000));
    expect(await freshRoughPosition()).toEqual({ found: true, latitude: 43.06, longitude: 16.18 });
  });

  it('gives up after ten seconds', async () => {
    jest.useFakeTimers();
    mockFix.mockReturnValue(new Promise(() => {}));
    const asked = freshRoughPosition();
    await jest.advanceTimersByTimeAsync(10_000);
    await expect(asked).resolves.toEqual({ found: false, reason: 'timedOut' });
  });

  it.each(['servicesOff', 'denied'] as const)('reports %s without touching the receiver', async (state) => {
    mockStanding.mockResolvedValue(state);
    mockRequest.mockResolvedValue(state);
    expect(await freshRoughPosition()).toEqual({ found: false, reason: state });
    expect(mockFix).not.toHaveBeenCalled();
  });

  it('reports a receiver that threw as a failure', async () => {
    mockFix.mockRejectedValue(new Error('location unavailable'));
    await expect(freshRoughPosition()).resolves.toEqual({ found: false, reason: 'failed' });
  });
});

/**
 * **In a browser, asking and finding are one question** (review of PR #208). `expo-location` asks a browser
 * for the permission by asking it for a position, with no limit to the wait: one that was allowed and then
 * could not find the phone never answered, the ten seconds never began, and *Show where I am* turned its
 * ring until the page was loaded again.
 */
describe('a browser that has not been asked yet', () => {
  const ASKS = [
    ['a pin', () => currentPosition('web'), POSITION_TIMEOUT_MS],
    ['a map', () => freshRoughPosition(), ROUGH_POSITION_TIMEOUT_MS],
    ['the list', () => roughPosition(), ROUGH_POSITION_TIMEOUT_MS],
  ] as const;
  let os: ReturnType<typeof jest.replaceProperty>;
  beforeEach(() => {
    jest.clearAllMocks();
    os = jest.replaceProperty(Platform, 'OS', 'web');
    mockStanding.mockResolvedValue('undetermined');
    mockRequest.mockReturnValue(new Promise(() => {}));
    mockLastKnown.mockResolvedValue(null);
    mockFix.mockResolvedValue(fixAt(28.5, 34.5));
  });
  afterEach(() => {
    os.restore();
    jest.useRealTimers();
  });

  it.each(ASKS)('is asked for %s once, with a limit of its own', async (_what, ask, limit) => {
    expect(await ask()).toEqual({ found: true, latitude: 28.5, longitude: 34.5 });
    expect(mockRequest).not.toHaveBeenCalled();
    expect(mockFix).toHaveBeenCalledTimes(1);
    expect(mockFix).toHaveBeenCalledWith(expect.objectContaining({ timeout: limit }));
  });

  it.each(ASKS)('is believed about why it has nothing for %s', async (_what, ask) => {
    for (const [code, reason] of [[1, 'denied'], [2, 'failed'], [3, 'timedOut']] as const) {
      mockFix.mockRejectedValue({ code, message: 'no' });
      expect(await ask()).toEqual({ found: false, reason });
    }
  });

  // The browser's limit does not run while its question stands open, so a diver may take their time over
  // it. One who leaves it unanswered gets the button back, and a sentence, after a minute on top.
  it.each(ASKS)('is waited for a minute longer than its limit for %s, and no more', async (_what, ask, limit) => {
    jest.useFakeTimers();
    mockFix.mockReturnValue(new Promise(() => {}));
    let answer: unknown = 'waiting';
    void ask().then((said) => (answer = said));
    await jest.advanceTimersByTimeAsync(limit + 59_999);
    expect(answer).toBe('waiting');
    await jest.advanceTimersByTimeAsync(1);
    expect(answer).toEqual({ found: false, reason: 'timedOut' });
  });

  it('is waited for its limit alone once it has been allowed', async () => {
    jest.useFakeTimers();
    mockStanding.mockResolvedValue('granted');
    mockFix.mockReturnValue(new Promise(() => {}));
    const asked = freshRoughPosition();
    await jest.advanceTimersByTimeAsync(ROUGH_POSITION_TIMEOUT_MS);
    await expect(asked).resolves.toEqual({ found: false, reason: 'timedOut' });
  });

  it('is asked all the same when it cannot say whether it may', async () => {
    mockStanding.mockResolvedValue('unknown');
    expect(await freshRoughPosition()).toEqual({ found: true, latitude: 28.5, longitude: 34.5 });
  });

  it.each(['denied', 'servicesOff'] as const)('is not asked where it is when it has said %s', async (state) => {
    mockStanding.mockResolvedValue(state);
    mockRequest.mockResolvedValue(state);
    expect(await freshRoughPosition()).toEqual({ found: false, reason: state });
    expect(mockFix).not.toHaveBeenCalled();
  });
});

/**
 * **The Map tab's own question: where is the diver, if we may already know** (#158). Opening a map is
 * not a press on anything about location, so this must never be what spends iOS's one sheet (§3, M2m).
 */
describe('a position nobody asked for', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockStanding.mockResolvedValue('granted');
    mockLastKnown.mockResolvedValue(null);
    mockFix.mockResolvedValue(fixAt(50.087, 14.42));
  });
  afterEach(() => {
    expect(mockRequest).not.toHaveBeenCalled();
    jest.useRealTimers();
  });

  it.each(['denied', 'undetermined', 'servicesOff', 'unknown'])('is nothing while access is %s, and the device is not touched', async (standing) => {
    mockStanding.mockResolvedValue(standing);
    expect(await grantedPosition()).toBeNull();
    expect(mockLastKnown).not.toHaveBeenCalled();
    expect(mockFix).not.toHaveBeenCalled();
  });

  it('is the last known one when it is recent', async () => {
    mockLastKnown.mockResolvedValue(fixAt(27.26, 33.82));
    expect(await grantedPosition()).toEqual({ latitude: 27.26, longitude: 33.82 });
    expect(mockLastKnown).toHaveBeenCalledWith({ maxAge: ROUGH_POSITION_MAX_AGE_MS });
    expect(mockFix).not.toHaveBeenCalled();
  });

  it('is a rough fix when there is none', async () => {
    expect(await grantedPosition()).toEqual({ latitude: 50.087, longitude: 14.42 });
    // Android would otherwise raise a dialog of its own about location accuracy.
    expect(mockFix).toHaveBeenCalledWith({ accuracy: Location.Accuracy.Balanced, mayShowUserSettingsDialog: false });
  });

  // A map that opens on the diver says it stands on them (#159), so it must not open on where a browser
  // saw them two hours ago.
  it('tells a browser the same ten minutes', async () => {
    const os = jest.replaceProperty(Platform, 'OS', 'web');
    await grantedPosition();
    expect(mockFix).toHaveBeenLastCalledWith({
      accuracy: Location.Accuracy.Balanced,
      mayShowUserSettingsDialog: false,
      maximumAge: ROUGH_POSITION_MAX_AGE_MS,
    });
    os.restore();
  });

  it.each([
    ['the permission read', () => mockStanding.mockReturnValue(new Promise(() => {}))],
    ['the fix', () => mockFix.mockReturnValue(new Promise(() => {}))],
  ])('is nothing two seconds after the map began to wait for %s', async (_what, hang) => {
    jest.useFakeTimers();
    hang();
    let answer: unknown = 'waiting';
    void grantedPosition().then((said) => (answer = said));
    await jest.advanceTimersByTimeAsync(1_999);
    expect(answer).toBe('waiting');
    await jest.advanceTimersByTimeAsync(1);
    expect(answer).toBeNull();
    expect(GRANTED_POSITION_TIMEOUT_MS).toBe(2_000);
  });

  it('is nothing when the device throws or answers nonsense', async () => {
    mockFix.mockRejectedValue(new Error('location unavailable'));
    expect(await grantedPosition()).toBeNull();
    mockFix.mockResolvedValue(fixAt(Number.NaN, 14.42));
    expect(await grantedPosition()).toBeNull();
  });
});
