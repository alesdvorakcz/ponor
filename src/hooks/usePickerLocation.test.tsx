import { act, renderHook } from '@testing-library/react-native';
import * as Linking from 'expo-linking';
import React from 'react';

import { grantedPosition, roughPosition } from '../platform/location';
import { locationPermission } from '../platform/locationPermission';
import { usePickerLocation, type PickerLocation } from './usePickerLocation';

jest.mock('../platform/location', () => ({ grantedPosition: jest.fn(), roughPosition: jest.fn() }));
jest.mock('../platform/locationPermission', () => ({ locationPermission: jest.fn() }));
jest.mock('expo-linking', () => ({ openSettings: jest.fn() }));

let onReturn: () => void;
jest.mock('./useForegroundReturn', () => ({
  useForegroundReturn: (cb: () => void) => {
    onReturn = cb;
  },
}));

let onChange: () => void;
jest.mock('./useLocationAccessChange', () => ({
  useLocationAccessChange: (cb: () => void) => {
    onChange = cb;
  },
}));

const permission = locationPermission as jest.Mock;
const granted = grantedPosition as jest.Mock;
const rough = roughPosition as jest.Mock;
const openSettings = Linking.openSettings as jest.Mock;

const FIX = { latitude: 50, longitude: 14 };

/** A promise the test settles by hand, so a state in between can be looked at. */
const realUseState = React.useState;

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

/** Lets every pending promise run. */
async function settle() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
}

afterEach(() => {
  jest.restoreAllMocks();
});

beforeEach(() => {
  jest.resetAllMocks();
  openSettings.mockResolvedValue(undefined);
});

describe('usePickerLocation', () => {
  it('granted: reads the position without asking', async () => {
    permission.mockResolvedValue('granted');
    const fix = deferred<typeof FIX | null>();
    granted.mockReturnValue(fix.promise);
    const seen: string[] = [];
    const { result } = await renderHook(() => {
      const hook = usePickerLocation(true);
      if (seen[seen.length - 1] !== hook.location.state) seen.push(hook.location.state);
      return hook;
    });
    await settle();
    expect(result.current.location).toEqual({ state: 'locating' });
    await act(async () => fix.resolve(FIX));
    expect(result.current.location).toEqual({ state: 'on', fix: FIX });
    expect(seen).toEqual(['reading', 'locating', 'on']);
    expect(rough).not.toHaveBeenCalled();
  });

  it('granted but no fix: the try-again row in the slot', async () => {
    permission.mockResolvedValue('granted');
    granted.mockResolvedValue(null);
    const { result } = await renderHook(() => usePickerLocation(true));
    await settle();
    expect(result.current.location).toEqual({ state: 'refused', reason: 'failed', at: 'slot' });
    expect(granted).toHaveBeenCalledTimes(1);
  });

  it.each(['undetermined', 'unknown'])('%s: the row that asks, and nothing asked', async (state) => {
    permission.mockResolvedValue(state);
    const { result } = await renderHook(() => usePickerLocation(true));
    await settle();
    expect(result.current.location).toEqual({ state: 'ask' });
    expect(rough).not.toHaveBeenCalled();
    expect(granted).not.toHaveBeenCalled();
  });

  it.each(['denied', 'servicesOff'] as const)('%s at open: the row at the end', async (reason) => {
    permission.mockResolvedValue(reason);
    const { result } = await renderHook(() => usePickerLocation(true));
    await settle();
    expect(result.current.location).toEqual({ state: 'refused', reason, at: 'end' });
    expect(rough).not.toHaveBeenCalled();
  });

  async function asked(outcome: unknown): Promise<PickerLocation> {
    permission.mockResolvedValue('undetermined');
    rough.mockResolvedValue(outcome);
    const { result } = await renderHook(() => usePickerLocation(true));
    await settle();
    await act(async () => result.current.ask());
    await settle();
    return result.current.location;
  }

  it('ask: rough position found turns it on', async () => {
    expect(await asked({ found: true, ...FIX })).toEqual({ state: 'on', fix: FIX });
  });

  it.each([
    ['denied', 'denied'],
    ['servicesOff', 'servicesOff'],
    ['timedOut', 'failed'],
    ['imprecise', 'failed'],
    ['failed', 'failed'],
  ])('ask: a %s answer moves the row to the end as %s', async (answer, reason) => {
    expect(await asked({ found: false, reason: answer })).toEqual({ state: 'refused', reason, at: 'end' });
  });

  it('ask: a thrown answer is a failure, not a crash', async () => {
    permission.mockResolvedValue('undetermined');
    rough.mockRejectedValue(new Error('boom'));
    const { result } = await renderHook(() => usePickerLocation(true));
    await settle();
    await act(async () => result.current.ask());
    await settle();
    expect(result.current.location).toEqual({ state: 'refused', reason: 'failed', at: 'end' });
  });

  it('a second ask while asking asks once', async () => {
    permission.mockResolvedValue('undetermined');
    const answer = deferred<unknown>();
    rough.mockReturnValue(answer.promise);
    const { result } = await renderHook(() => usePickerLocation(true));
    await settle();
    await act(async () => result.current.ask());
    expect(result.current.location).toEqual({ state: 'asking', at: 'slot' });
    await act(async () => result.current.ask());
    expect(rough).toHaveBeenCalledTimes(1);
    await act(async () => answer.resolve({ found: true, ...FIX }));
    expect(result.current.location).toEqual({ state: 'on', fix: FIX });
  });

  // #153 and the anti-goal of a list that shifts under the thumb: the ring turns on the row that was
  // pressed, where it stands, and the row moves only once the phone has answered.
  it.each([
    ['a refusal at the end', 'denied', null, 'end'],
    ['a fix that did not come, in the slot', 'granted', null, 'slot'],
    ['the row that asks, in the slot', 'undetermined', undefined, 'slot'],
  ] as const)('a press on %s asks where the row stands', async (_label, standing, fix, at) => {
    permission.mockResolvedValue(standing);
    granted.mockResolvedValue(fix);
    const answer = deferred<unknown>();
    rough.mockReturnValue(answer.promise);
    const { result } = await renderHook(() => usePickerLocation(true));
    await settle();
    await act(async () => result.current.ask());
    expect(result.current.location).toEqual({ state: 'asking', at });
    await act(async () => answer.resolve({ found: false, reason: 'timedOut' }));
    expect(result.current.location).toEqual({ state: 'refused', reason: 'failed', at: 'end' });
  });

  it('ask from a refusal asks again', async () => {
    permission.mockResolvedValue('denied');
    rough.mockResolvedValue({ found: true, ...FIX });
    const { result } = await renderHook(() => usePickerLocation(true));
    await settle();
    await act(async () => result.current.ask());
    await settle();
    expect(result.current.location).toEqual({ state: 'on', fix: FIX });
  });

  it('coming back with access granted turns the row into Near you', async () => {
    permission.mockResolvedValue('denied');
    const { result } = await renderHook(() => usePickerLocation(true));
    await settle();
    permission.mockResolvedValue('granted');
    granted.mockResolvedValue(FIX);
    await act(async () => onReturn());
    await settle();
    expect(result.current.location).toEqual({ state: 'on', fix: FIX });
  });

  // A browser's prompt changes no app state, so the map page's yes reaches the list only when the
  // list is focused again (review of PR #204): `recheck` is the same re-read, for the page to call.
  it('recheck, from the row that asks, turns it into Near you once access is granted', async () => {
    permission.mockResolvedValue('undetermined');
    const { result } = await renderHook(() => usePickerLocation(true));
    await settle();
    expect(result.current.location).toEqual({ state: 'ask' });
    permission.mockResolvedValue('granted');
    granted.mockResolvedValue(FIX);
    await act(async () => result.current.recheck());
    await settle();
    expect(result.current.location).toEqual({ state: 'on', fix: FIX });
    expect(rough).not.toHaveBeenCalled();
  });

  it('recheck while the phone is answering a press asks nothing more', async () => {
    permission.mockResolvedValue('undetermined');
    const answer = deferred<{ found: false; reason: 'denied' }>();
    rough.mockReturnValue(answer.promise);
    const { result } = await renderHook(() => usePickerLocation(true));
    await settle();
    await act(async () => result.current.ask());
    permission.mockClear();
    await act(async () => result.current.recheck());
    await settle();
    expect(permission).not.toHaveBeenCalled();
    expect(result.current.location).toEqual({ state: 'asking', at: 'slot' });
  });

  it('coming back with access still refused changes nothing', async () => {
    permission.mockResolvedValue('denied');
    const { result } = await renderHook(() => usePickerLocation(true));
    await settle();
    await act(async () => onReturn());
    await settle();
    expect(result.current.location).toEqual({ state: 'refused', reason: 'denied', at: 'end' });
    expect(granted).not.toHaveBeenCalled();
  });

  // The switch is in the browser's address bar and the page stays in view (#209): the diver has just
  // moved it, so the row follows it to a no as well.
  const DENIED = { state: 'refused', reason: 'denied', at: 'end' };
  const FAILED = { state: 'refused', reason: 'failed', at: 'slot' };
  it.each([
    ['the row that asks', 'undetermined', 'denied', DENIED],
    ['a refusal', 'denied', 'undetermined', { state: 'ask' }],
    ['a refusal', 'denied', 'granted', { state: 'on', fix: FIX }],
    ['the row that asks', 'undetermined', 'granted', { state: 'on', fix: FIX }],
    ['the row that asks', 'undetermined', 'unknown', { state: 'ask' }],
    ['a fix that failed', 'granted', 'denied', DENIED],
  ] as const)('changed in the address bar: %s (%s), now %s', async (_row, from, to, then) => {
    permission.mockResolvedValue(from);
    granted.mockResolvedValue(null);
    const { result } = await renderHook(() => usePickerLocation(true));
    await settle();
    expect(result.current.location).toEqual(from === 'granted' ? FAILED : from === 'denied' ? DENIED : { state: 'ask' });
    permission.mockResolvedValue(to);
    granted.mockResolvedValue(FIX);
    await act(async () => onChange());
    await settle();
    expect(result.current.location).toEqual(then);
    expect(rough).not.toHaveBeenCalled();
  });

  it('blocked while the fix was coming, the row says blocked and not *try again*', async () => {
    permission.mockResolvedValue('granted');
    const fix = deferred<typeof FIX | null>();
    granted.mockReturnValue(fix.promise);
    const { result } = await renderHook(() => usePickerLocation(true));
    await settle();
    permission.mockResolvedValue('denied');
    await act(async () => onChange());
    expect(result.current.location).toEqual({ state: 'locating' });
    await act(async () => fix.resolve(null));
    await settle();
    expect(result.current.location).toEqual(DENIED);
  });

  it('blocked and allowed again while the fix was coming, it looks for one once more', async () => {
    permission.mockResolvedValue('granted');
    const fix = deferred<typeof FIX | null>();
    granted.mockReturnValueOnce(fix.promise).mockResolvedValue(FIX);
    const { result } = await renderHook(() => usePickerLocation(true));
    await settle();
    await act(async () => onChange());
    await act(async () => fix.resolve(null));
    await settle();
    expect(result.current.location).toEqual({ state: 'on', fix: FIX });
    expect(granted).toHaveBeenCalledTimes(2);
  });

  it('location switched off for the whole phone while the fix was coming, the row says that', async () => {
    permission.mockResolvedValueOnce('granted').mockResolvedValue('servicesOff');
    granted.mockResolvedValue(null);
    const { result } = await renderHook(() => usePickerLocation(true));
    await settle();
    expect(result.current.location).toEqual({ state: 'refused', reason: 'servicesOff', at: 'end' });
  });

  it('put back to asking while the fix was coming, the row asks again', async () => {
    permission.mockResolvedValue('granted');
    const fix = deferred<typeof FIX | null>();
    granted.mockReturnValue(fix.promise);
    const { result } = await renderHook(() => usePickerLocation(true));
    await settle();
    permission.mockResolvedValue('undetermined');
    await act(async () => onChange());
    await act(async () => fix.resolve(null));
    await settle();
    expect(result.current.location).toEqual({ state: 'ask' });
  });

  it.each([
    ['undetermined', { state: 'ask' }],
    ['denied', DENIED],
    ['granted', { state: 'on', fix: FIX }],
  ] as const)('changed to %s while a press was being answered, the refusal it ends in goes by that', async (to, then) => {
    permission.mockResolvedValue('undetermined');
    const answer = deferred<{ found: false; reason: 'denied' }>();
    // Allowed, it looks once more, and finds the diver.
    rough.mockReturnValueOnce(answer.promise).mockResolvedValue({ found: true, ...FIX });
    const { result } = await renderHook(() => usePickerLocation(true));
    await settle();
    await act(async () => result.current.ask());
    permission.mockResolvedValue(to);
    await act(async () => onChange());
    expect(result.current.location).toEqual({ state: 'asking', at: 'slot' });
    await act(async () => answer.resolve({ found: false, reason: 'denied' }));
    await settle();
    expect(result.current.location).toEqual(then);
  });

  // A browser whose own access the system has switched off refuses whatever it allows the page.
  it('allowed while a press was being answered and refused all the same, the row says so where a press leaves it', async () => {
    permission.mockResolvedValue('denied');
    openSettings.mockRejectedValue(new Error('no settings page'));
    const first = deferred<{ found: false; reason: 'denied' }>();
    rough.mockReturnValueOnce(first.promise).mockResolvedValue({ found: false, reason: 'denied' });
    const seen: PickerLocation[] = [];
    const { result } = await renderHook(() => {
      const hook = usePickerLocation(true);
      if (seen[seen.length - 1] !== hook.location) seen.push(hook.location);
      return hook;
    });
    await settle();
    seen.length = 0;
    await act(async () => result.current.openSettings());
    permission.mockResolvedValue('granted');
    await act(async () => onChange());
    await act(async () => first.resolve({ found: false, reason: 'denied' }));
    await settle();
    expect(rough).toHaveBeenCalledTimes(2);
    expect(granted).not.toHaveBeenCalled();
    // Pressed at the end it stays there, and never jumps to the slot and back.
    expect(seen).toEqual([{ state: 'asking', at: 'end' }, DENIED]);
  });

  it.each([
    ['granted', { state: 'refused', reason: 'failed', at: 'end' }],
    ['denied', DENIED],
  ] as const)('a press that took too long, with access changed to %s meanwhile', async (to, then) => {
    permission.mockResolvedValue('undetermined');
    const answer = deferred<{ found: false; reason: 'timedOut' }>();
    rough.mockReturnValue(answer.promise);
    const { result } = await renderHook(() => usePickerLocation(true));
    await settle();
    await act(async () => result.current.ask());
    permission.mockResolvedValue(to);
    await act(async () => onChange());
    await act(async () => answer.resolve({ found: false, reason: 'timedOut' }));
    await settle();
    expect(result.current.location).toEqual(then);
    expect(granted).not.toHaveBeenCalled();
  });

  // A window that comes back to the front may bring both at once, and the return's read is out first.
  it('changed while a return was being read, the row follows the change', async () => {
    permission.mockResolvedValue('undetermined');
    const { result } = await renderHook(() => usePickerLocation(true));
    await settle();
    const read = deferred<string>();
    permission.mockReturnValueOnce(read.promise).mockResolvedValue('denied');
    await act(async () => {
      onReturn();
      onChange();
    });
    await act(async () => read.resolve('undetermined'));
    await settle();
    expect(result.current.location).toEqual(DENIED);
  });

  it('changed while the page was still reading, the row is what it was changed to', async () => {
    const read = deferred<string>();
    permission.mockReturnValueOnce(read.promise).mockResolvedValue('denied');
    const { result } = await renderHook(() => usePickerLocation(true));
    await act(async () => onChange());
    await act(async () => read.resolve('undetermined'));
    await settle();
    expect(result.current.location).toEqual(DENIED);
  });

  // On a phone there is only the return, and a row moves there as the answer to the diver's own press.
  it.each([
    ['the row that asks', 'undetermined', 'denied', { state: 'ask' }],
    ['a refusal', 'denied', 'undetermined', DENIED],
    ['a fix that failed', 'granted', 'denied', FAILED],
    ['a fix that failed', 'granted', 'undetermined', FAILED],
  ] as const)('a plain return leaves the row where it is: %s (%s), now %s', async (_row, from, to, then) => {
    permission.mockResolvedValue(from);
    granted.mockResolvedValue(null);
    const { result } = await renderHook(() => usePickerLocation(true));
    await settle();
    permission.mockResolvedValue(to);
    await act(async () => onReturn());
    await settle();
    expect(result.current.location).toEqual(then);
  });

  it('blocked with a fix on, the fix stays', async () => {
    permission.mockResolvedValue('granted');
    granted.mockResolvedValue(FIX);
    const { result } = await renderHook(() => usePickerLocation(true));
    await settle();
    permission.mockResolvedValue('denied');
    await act(async () => onChange());
    await settle();
    expect(result.current.location).toEqual({ state: 'on', fix: FIX });
  });

  it('coming back while a fix is already on leaves it alone', async () => {
    permission.mockResolvedValue('granted');
    granted.mockResolvedValue(FIX);
    const { result } = await renderHook(() => usePickerLocation(true));
    await settle();
    permission.mockClear();
    await act(async () => onReturn());
    await settle();
    expect(permission).not.toHaveBeenCalled();
    expect(result.current.location).toEqual({ state: 'on', fix: FIX });
  });

  it('openSettings opens Settings, and asks instead when that fails', async () => {
    permission.mockResolvedValue('denied');
    rough.mockResolvedValue({ found: false, reason: 'denied' });
    const { result } = await renderHook(() => usePickerLocation(true));
    await settle();
    await act(async () => result.current.openSettings());
    await settle();
    expect(openSettings).toHaveBeenCalledTimes(1);
    expect(rough).not.toHaveBeenCalled();

    openSettings.mockRejectedValue(new Error('no settings page'));
    await act(async () => result.current.openSettings());
    await settle();
    expect(rough).toHaveBeenCalledTimes(1);
  });

  it('inactive, it reads nothing', async () => {
    permission.mockResolvedValue('granted');
    const { result } = await renderHook(() => usePickerLocation(false));
    await settle();
    expect(result.current.location).toEqual({ state: 'reading' });
    expect(permission).not.toHaveBeenCalled();
    expect(granted).not.toHaveBeenCalled();
    await act(async () => onReturn());
    await settle();
    expect(permission).not.toHaveBeenCalled();
  });

  /**
   * After unmount `result.current` is frozen and React does not warn on a late `setState`, so
   * nothing in the output shows a dropped answer. The state setter is wrapped instead: a late
   * answer that was not dropped would call it.
   */
  function watchSetter() {
    const setter = jest.fn();
    jest.spyOn(React, 'useState').mockImplementation(((init: unknown) => {
      const [value, set] = realUseState(init as never) as [unknown, (v: unknown) => void];
      return [
        value,
        (v: unknown) => {
          setter(v);
          set(v);
        },
      ];
    }) as typeof React.useState);
    return setter;
  }

  it('a late fix after unmount changes nothing', async () => {
    permission.mockResolvedValue('granted');
    const fix = deferred<typeof FIX | null>();
    granted.mockReturnValue(fix.promise);
    const setter = watchSetter();
    const { unmount } = await renderHook(() => usePickerLocation(true));
    await settle();
    await unmount();
    setter.mockClear();
    await act(async () => fix.resolve(FIX));
    expect(setter).not.toHaveBeenCalled();
  });

  it.each([
    ['a press', 'undetermined', { found: false, reason: 'denied' }],
    ['the page’s own', 'granted', null],
  ] as const)('left before %s look could be made once more, it is not', async (_whose, from, refusal) => {
    permission.mockResolvedValue(from);
    const answer = deferred<unknown>();
    const find = from === 'granted' ? granted : rough;
    find.mockReturnValue(answer.promise);
    const { result, unmount } = await renderHook(() => usePickerLocation(true));
    await settle();
    if (from !== 'granted') await act(async () => result.current.ask());
    permission.mockResolvedValue('granted');
    await act(async () => onChange());
    await unmount();
    await act(async () => answer.resolve(refusal));
    await settle();
    expect(find).toHaveBeenCalledTimes(1);
  });

  it('a late answer to a press after unmount changes nothing', async () => {
    permission.mockResolvedValue('undetermined');
    const answer = deferred<unknown>();
    rough.mockReturnValue(answer.promise);
    const setter = watchSetter();
    const { result, unmount } = await renderHook(() => usePickerLocation(true));
    await settle();
    await act(async () => result.current.ask());
    await unmount();
    setter.mockClear();
    await act(async () => answer.resolve({ found: true, ...FIX }));
    expect(setter).not.toHaveBeenCalled();
  });
});
