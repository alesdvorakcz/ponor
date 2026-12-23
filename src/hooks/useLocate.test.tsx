import { act, renderHook } from '@testing-library/react-native';

import { type MapPoint, type MapRegion } from '../domain/mapSites';
import { type PositionOutcome } from '../platform/location';
import { locationPermission, type LocationPermissionState } from '../platform/locationPermission';
import { standingRefusal, useLocate, type CameraNow, type LocatedFix } from './useLocate';

jest.mock('../platform/locationPermission', () => ({ locationPermission: jest.fn() }));

let onReturn: () => void;
jest.mock('./useForegroundReturn', () => ({
  useForegroundReturn: (back: () => void) => {
    onReturn = back;
  },
}));

let onChange: () => void;
jest.mock('./useLocationAccessChange', () => ({
  useLocationAccessChange: (changed: () => void) => {
    onChange = changed;
  },
}));

const permission = locationPermission as jest.MockedFunction<typeof locationPermission>;

const DAHAB = { latitude: 28.4955, longitude: 34.5178 };
const FOUND: PositionOutcome = { found: true, ...DAHAB };
const SHARM: MapRegion = { latitude: 27.86, longitude: 34.33, latitudeDelta: 0.3, longitudeDelta: 0.25 };

/** A promise the test settles by hand, so the time in between can be looked at. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const settle = () =>
  act(async () => {
    await new Promise((done) => setImmediate(done));
  });

interface Props {
  find: () => Promise<PositionOutcome>;
  go: (fix: LocatedFix) => void;
  opened?: MapPoint | null;
  moved?: (from: MapRegion, to: MapRegion) => boolean;
}

/** The hook over a camera the test moves, as a finger moves a map. */
async function locating(over: Partial<Props> = {}) {
  const camera: { now: CameraNow } = { now: SHARM };
  const props: Props = { find: jest.fn(async () => FOUND), go: jest.fn(), ...over };
  const hook = await renderHook((given: Props) => useLocate({ ...given, camera: () => camera.now }), { initialProps: props });
  await settle();
  return { ...hook, camera, props };
}

const press = async (hook: { result: { current: ReturnType<typeof useLocate> } }) => {
  await act(async () => hook.result.current.locate());
  await settle();
};

beforeEach(() => {
  permission.mockReset().mockResolvedValue('undetermined');
});

describe('the press', () => {
  it('finds the diver, goes there, and draws the dot from then on', async () => {
    const hook = await locating();
    expect(hook.result.current).toMatchObject({ granted: false, fix: null, locating: false });
    await press(hook);
    expect(hook.props.go).toHaveBeenCalledWith(DAHAB);
    expect(hook.result.current).toMatchObject({ granted: true, fix: DAHAB, refusal: null, locating: false });
  });

  it('two presses in one frame ask the phone once', async () => {
    const answer = deferred<PositionOutcome>();
    const find = jest.fn(() => answer.promise);
    const hook = await locating({ find });
    const { locate } = hook.result.current;
    await act(async () => {
      locate();
      locate();
    });
    expect(hook.result.current.locating).toBe(true);
    expect(find).toHaveBeenCalledTimes(1);
    await act(async () => answer.resolve(FOUND));
    expect(hook.result.current.locating).toBe(false);
    await press(hook);
    expect(find).toHaveBeenCalledTimes(2);
  });

  it('hands the fix to the go of the latest render, not the one of the press', async () => {
    const answer = deferred<PositionOutcome>();
    const atPress = jest.fn();
    const later = jest.fn();
    const hook = await locating({ find: () => answer.promise, go: atPress });
    await act(async () => hook.result.current.locate());
    await hook.rerender({ find: () => answer.promise, go: later });
    await act(async () => answer.resolve(FOUND));
    expect(atPress).not.toHaveBeenCalled();
    expect(later).toHaveBeenCalledWith(DAHAB);
  });

  it('moved while the phone looked, the map is left alone and the fix is kept', async () => {
    const answer = deferred<PositionOutcome>();
    const hook = await locating({ find: () => answer.promise });
    await act(async () => hook.result.current.locate());
    hook.camera.now = { ...SHARM, latitude: 27.7 };
    await act(async () => answer.resolve(FOUND));
    expect(hook.props.go).not.toHaveBeenCalled();
    expect(hook.result.current).toMatchObject({ granted: true, fix: DAHAB });
  });

  // **A flick still gliding at the press is not a move made after it** (final review): the map reports
  // where it stands only once it stops, so the end of the diver's own flick read as them moving on, and
  // the press did nothing. "I wandered off, bring me back" is what the button is for.
  it('pressed while the map still glides, goes to the diver once it is found', async () => {
    const answer = deferred<PositionOutcome>();
    const hook = await locating({ find: () => answer.promise });
    hook.camera.now = 'moving';
    await act(async () => hook.result.current.locate());
    hook.camera.now = { ...SHARM, latitude: 27.2 };
    await act(async () => answer.resolve(FOUND));
    expect(hook.props.go).toHaveBeenCalledWith(DAHAB);
  });

  it('goes though the same flick still glides when the phone answers', async () => {
    const hook = await locating();
    hook.camera.now = 'moving';
    await press(hook);
    expect(hook.props.go).toHaveBeenCalledWith(DAHAB);
  });

  it('is left alone by a map the diver is moving when the phone answers', async () => {
    const answer = deferred<PositionOutcome>();
    const hook = await locating({ find: () => answer.promise });
    await act(async () => hook.result.current.locate());
    hook.camera.now = 'moving';
    await act(async () => answer.resolve(FOUND));
    expect(hook.props.go).not.toHaveBeenCalled();
    expect(hook.result.current.fix).toEqual(DAHAB);
  });

  it('asks the screen what counts as moved, when it says', async () => {
    const answer = deferred<PositionOutcome>();
    const hook = await locating({ find: () => answer.promise, moved: () => false });
    await act(async () => hook.result.current.locate());
    hook.camera.now = { ...SHARM, latitude: 27.7 };
    await act(async () => answer.resolve(FOUND));
    expect(hook.props.go).toHaveBeenCalledWith(DAHAB);
  });

  it('something opened or placed on the map after the press keeps the map where it is; before it, not', async () => {
    const answer = deferred<PositionOutcome>();
    const hook = await locating({ find: () => answer.promise });
    await act(async () => hook.result.current.locate());
    await act(async () => hook.result.current.touched());
    await act(async () => answer.resolve(FOUND));
    expect(hook.props.go).not.toHaveBeenCalled();
    expect(hook.result.current).toMatchObject({ granted: true, fix: DAHAB, locating: false });
    await press(hook);
    expect(hook.props.go).toHaveBeenCalledTimes(1);
  });

  it('keeps the altitude a precise fix brings', async () => {
    const hook = await locating({ find: async () => ({ ...FOUND, altitude: 12 }) });
    await press(hook);
    expect(hook.result.current.fix).toEqual({ ...DAHAB, altitude: 12 });
  });

  it('an answer after the page was left does nothing', async () => {
    const answer = deferred<PositionOutcome>();
    const hook = await locating({ find: () => answer.promise });
    await act(async () => hook.result.current.locate());
    await hook.unmount();
    await act(async () => answer.resolve(FOUND));
    expect(hook.props.go).not.toHaveBeenCalled();
  });
});

describe('a refusal', () => {
  it('stands until a fix', async () => {
    const find = jest
      .fn<Promise<PositionOutcome>, []>()
      .mockResolvedValueOnce({ found: false, reason: 'timedOut' })
      .mockResolvedValueOnce({ found: false, reason: 'failed' })
      .mockResolvedValueOnce(FOUND);
    const hook = await locating({ find });
    await press(hook);
    expect(hook.result.current.refusal).toBe('timedOut');
    expect(hook.props.go).not.toHaveBeenCalled();
    await press(hook);
    expect(hook.result.current.refusal).toBe('failed');
    await press(hook);
    expect(hook.result.current.refusal).toBeNull();
  });

  it.each([
    ['denied', false],
    ['servicesOff', false],
    ['failed', true],
    ['timedOut', true],
  ] as const)('%s leaves the dot drawn: %s', async (reason, drawn) => {
    permission.mockResolvedValue('granted');
    const hook = await locating({ find: async () => ({ found: false, reason }) });
    expect(hook.result.current.granted).toBe(true);
    await press(hook);
    expect(hook.result.current.granted).toBe(drawn);
  });

  it('goes when the screen forgets it', async () => {
    const hook = await locating({ find: async () => ({ found: false, reason: 'denied' }) });
    await press(hook);
    await act(async () => hook.result.current.forgetRefusal());
    expect(hook.result.current.refusal).toBeNull();
  });

  it.each([
    ['denied', null],
    ['servicesOff', null],
    ['timedOut', 'timedOut'],
    ['failed', 'failed'],
  ] as const)('%s, after access is found granted on a return, is %s', async (reason, left) => {
    const hook = await locating({ find: async () => ({ found: false, reason }) });
    await press(hook);
    permission.mockResolvedValue('granted');
    await act(async () => onReturn());
    expect(hook.result.current).toMatchObject({ granted: true, refusal: left });
  });

  it.each([
    ['granted', 'denied', null],
    ['undetermined', 'denied', null],
    ['undetermined', 'servicesOff', null],
    ['undetermined', 'timedOut', 'timedOut'],
    ['denied', 'denied', 'denied'],
  ] as const)('the address bar changed to %s: %s is %s', async (to, reason, left) => {
    const hook = await locating({ find: async () => ({ found: false, reason }) });
    await press(hook);
    permission.mockResolvedValue(to);
    await act(async () => onChange());
    expect(hook.result.current).toMatchObject({ granted: to === 'granted', refusal: left });
  });

  // The browser gives up the position it was looking for, and says *denied* of a switch that no longer is.
  it.each([
    ['undetermined', { granted: false, asksAgain: true, refusal: null }],
    ['denied', { granted: false, asksAgain: false, refusal: 'denied' }],
  ] as const)('changed to %s while the phone looked, the refusal it ends in goes by that', async (to, left) => {
    permission.mockResolvedValue('granted');
    const answer = deferred<PositionOutcome>();
    const find = jest.fn(() => answer.promise);
    const hook = await locating({ find });
    await act(async () => hook.result.current.locate());
    permission.mockResolvedValue(to);
    await act(async () => onChange());
    await act(async () => answer.resolve({ found: false, reason: 'denied' }));
    await settle();
    expect(hook.result.current).toMatchObject(left);
    expect(find).toHaveBeenCalledTimes(1);
  });

  // The question answered with a yes is a change too, and so is a block taken back while the phone looks.
  it.each([
    ['finds the diver', FOUND, { granted: true, fix: DAHAB, refusal: null, locating: false }],
    ['is refused as well', { found: false, reason: 'denied' }, { granted: false, fix: null, refusal: 'denied', locating: false }],
    ['takes too long', { found: false, reason: 'timedOut' }, { granted: true, fix: null, refusal: 'timedOut', locating: false }],
  ] as const)('allowed while the phone looked and refused all the same, it looks once more: that %s', async (_what, second, left) => {
    const first = deferred<PositionOutcome>();
    const find = jest.fn<Promise<PositionOutcome>, []>().mockReturnValueOnce(first.promise).mockResolvedValue(second);
    const hook = await locating({ find });
    await act(async () => hook.result.current.locate());
    permission.mockResolvedValue('granted');
    await act(async () => onChange());
    await act(async () => first.resolve({ found: false, reason: 'denied' }));
    await settle();
    expect(find).toHaveBeenCalledTimes(2);
    expect(hook.result.current).toMatchObject(left);
  });

  it('left before it could look once more, it does not', async () => {
    const first = deferred<PositionOutcome>();
    const find = jest.fn(() => first.promise);
    const hook = await locating({ find });
    await act(async () => hook.result.current.locate());
    permission.mockResolvedValue('granted');
    await act(async () => onChange());
    await hook.unmount();
    await act(async () => first.resolve({ found: false, reason: 'denied' }));
    await settle();
    expect(find).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['blocked', 'denied', false],
    ['put back to asking', 'undetermined', true],
  ] as const)('%s while the phone looked, a position that still comes brings no dot', async (_what, to, asksAgain) => {
    permission.mockResolvedValue('granted');
    const answer = deferred<PositionOutcome>();
    const seen: boolean[] = [];
    const go = jest.fn();
    const hook = await renderHook(() => {
      const now = useLocate({ find: () => answer.promise, camera: () => SHARM, go });
      seen.push(now.granted);
      return now;
    });
    await settle();
    await act(async () => hook.result.current.locate());
    permission.mockResolvedValue(to);
    await act(async () => onChange());
    await settle();
    seen.length = 0;
    const read = deferred<LocationPermissionState>();
    permission.mockReturnValue(read.promise);
    await act(async () => answer.resolve(FOUND));
    await act(async () => read.resolve(to));
    await settle();
    expect(hook.result.current).toMatchObject({ granted: false, asksAgain, fix: DAHAB, refusal: null });
    // Not for a moment either: in a browser the dot follows the diver by itself, and would ask.
    expect(seen).not.toContain(true);
    expect(go).toHaveBeenCalledWith(DAHAB);
  });

  // A browser that grants for one visit may answer *undetermined* all along: a plain return is no news.
  it('a return that finds *undetermined* leaves it standing', async () => {
    const hook = await locating({ find: async () => ({ found: false, reason: 'denied' }) });
    await press(hook);
    await act(async () => onReturn());
    expect(hook.result.current).toMatchObject({ asksAgain: false, refusal: 'denied' });
  });

  it('put back to asking, it stays so through a return, until the diver answers', async () => {
    const hook = await locating();
    expect(hook.result.current.asksAgain).toBe(false);
    await act(async () => onChange());
    expect(hook.result.current.asksAgain).toBe(true);
    await act(async () => onReturn());
    expect(hook.result.current.asksAgain).toBe(true);
    permission.mockResolvedValue('denied');
    await act(async () => onChange());
    expect(hook.result.current.asksAgain).toBe(false);
  });
});

describe('the permission, read and never asked', () => {
  it.each([
    ['granted', true],
    ['denied', false],
    ['undetermined', false],
    ['servicesOff', false],
    ['unknown', false],
  ] as const)('%s as the screen opens draws the dot: %s', async (state: LocationPermissionState, drawn) => {
    permission.mockResolvedValue(state);
    expect((await locating()).result.current.granted).toBe(drawn);
  });

  it('turned off in Settings takes the dot away, and a read that failed leaves it', async () => {
    permission.mockResolvedValue('granted');
    const hook = await locating();
    permission.mockResolvedValue('unknown');
    await act(async () => onReturn());
    expect(hook.result.current.granted).toBe(true);
    permission.mockResolvedValue('denied');
    await act(async () => onReturn());
    expect(hook.result.current.granted).toBe(false);
  });

  // A browser's switch is in its address bar, so the page never leaves and there is no return (#209).
  it('changed in the address bar, the dot follows it both ways', async () => {
    const hook = await locating();
    permission.mockResolvedValue('granted');
    await act(async () => onChange());
    expect(hook.result.current.granted).toBe(true);
    permission.mockResolvedValue('denied');
    await act(async () => onChange());
    expect(hook.result.current.granted).toBe(false);
  });

  it('a read asked before a locate answered is dropped', async () => {
    const slow = deferred<LocationPermissionState>();
    permission.mockReturnValue(slow.promise);
    const hook = await locating();
    await press(hook);
    await act(async () => slow.resolve('undetermined'));
    expect(hook.result.current.granted).toBe(true);
  });
});

describe('a position the opening found', () => {
  it('stands in for the fix until a locate finds one', async () => {
    const hook = await locating({ opened: { latitude: 28, longitude: 34 } });
    expect(hook.result.current.fix).toEqual({ latitude: 28, longitude: 34 });
    expect(hook.props.go).not.toHaveBeenCalled();
    await press(hook);
    expect(hook.result.current.fix).toEqual(DAHAB);
  });

  it('reads the permission again when it arrives: the opening may just have been granted it', async () => {
    const hook = await locating({ opened: null });
    expect(hook.result.current.granted).toBe(false);
    permission.mockResolvedValue('granted');
    await hook.rerender({ ...hook.props, opened: DAHAB });
    await settle();
    expect(hook.result.current.granted).toBe(true);
  });
});

/**
 * **A fix is where the diver was** (round 1 of the review of PR #208). The Map tab is never closed: press
 * in the harbour, put the phone away, sail for an hour, and the map still stood on the harbour and said it
 * stood on them, with the live dot somewhere else.
 */
describe('a fix after a time away', () => {
  const away = async (milliseconds: number) => {
    const now = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + milliseconds);
    await act(async () => onReturn());
    now.mockRestore();
  };

  it('is where they are for ten minutes, and only where they were after', async () => {
    const hook = await locating();
    expect(hook.result.current.here).toBeNull();
    await press(hook);
    await away(599_000);
    expect(hook.result.current.here).toEqual(DAHAB);
    await away(601_000);
    expect(hook.result.current.here).toBeNull();
    // Kept all the same: the placing page's pin may stand on it, and its refusals stay put away.
    expect(hook.result.current.fix).toEqual(DAHAB);
    await press(hook);
    expect(hook.result.current.here).toEqual(DAHAB);
  });

  it('ages from when the opening found it, too', async () => {
    const hook = await locating({ opened: DAHAB });
    expect(hook.result.current.here).toEqual(DAHAB);
    await away(601_000);
    expect(hook.result.current.here).toBeNull();
  });
});

describe('what is left of the opening’s refusal', () => {
  const nothing = { fix: null, granted: false, asksAgain: false };

  it('stands while nothing outdates it', () => {
    expect(standingRefusal('denied', nothing)).toBe('denied');
    expect(standingRefusal(null, nothing)).toBeNull();
  });

  it('goes with a fix', () => {
    expect(standingRefusal('timedOut', { ...nothing, fix: DAHAB, granted: true })).toBeNull();
  });

  it('goes with a grant when it was about the permission, and only then', () => {
    expect(standingRefusal('denied', { ...nothing, granted: true })).toBeNull();
    expect(standingRefusal('servicesOff', { ...nothing, granted: true })).toBeNull();
    expect(standingRefusal('timedOut', { ...nothing, granted: true })).toBe('timedOut');
  });

  it('goes with a browser put back to asking when it was about the permission, and only then', () => {
    expect(standingRefusal('denied', { ...nothing, asksAgain: true })).toBeNull();
    expect(standingRefusal('timedOut', { ...nothing, asksAgain: true })).toBe('timedOut');
  });
});
