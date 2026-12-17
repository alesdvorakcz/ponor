import { act, renderHook } from '@testing-library/react-native';
import * as Linking from 'expo-linking';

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

const permission = locationPermission as jest.Mock;
const granted = grantedPosition as jest.Mock;
const rough = roughPosition as jest.Mock;
const openSettings = Linking.openSettings as jest.Mock;

const FIX = { latitude: 50, longitude: 14 };

/** A promise the test settles by hand, so a state in between can be looked at. */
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
    expect(result.current.location).toEqual({ state: 'asking' });
    await act(async () => result.current.ask());
    expect(rough).toHaveBeenCalledTimes(1);
    await act(async () => answer.resolve({ found: true, ...FIX }));
    expect(result.current.location).toEqual({ state: 'on', fix: FIX });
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

  it('coming back with access still refused changes nothing', async () => {
    permission.mockResolvedValue('denied');
    const { result } = await renderHook(() => usePickerLocation(true));
    await settle();
    await act(async () => onReturn());
    await settle();
    expect(result.current.location).toEqual({ state: 'refused', reason: 'denied', at: 'end' });
    expect(granted).not.toHaveBeenCalled();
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

  it('an answer after unmount changes nothing', async () => {
    permission.mockResolvedValue('granted');
    const fix = deferred<typeof FIX | null>();
    granted.mockReturnValue(fix.promise);
    const errors = jest.spyOn(console, 'error').mockImplementation(() => {});
    const { result, unmount } = await renderHook(() => usePickerLocation(true));
    await settle();
    await unmount();
    await act(async () => fix.resolve(FIX));
    expect(result.current.location).toEqual({ state: 'locating' });
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
  });
});
