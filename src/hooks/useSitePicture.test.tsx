import { act, renderHook } from '@testing-library/react-native';
import { AppState, type AppStateStatus } from 'react-native';

import { dropPicture, fetchPicture, keptPicture } from '../platform/pictures';
import { useSitePicture } from './useSitePicture';
import { useWindowLayout } from './useWideLayout';

jest.mock('../platform/pictures', () => ({ keptPicture: jest.fn(), fetchPicture: jest.fn(), dropPicture: jest.fn() }));
jest.mock('./useWideLayout', () => ({ ...jest.requireActual('./useWideLayout'), useWindowLayout: jest.fn() }));
const windowed = useWindowLayout as jest.Mock;
const kept = keptPicture as jest.Mock;
const fetched = fetchPicture as jest.Mock;

const pictures = (file = 'yongala.webp') => [{ file, width: 1320, height: 1152, top: 370, licence: 'public_domain' }];
const held = { current: null as null | ((state: AppStateStatus) => void) };

beforeEach(() => {
  windowed.mockReturnValue({ wide: false, rail: 'none', pane: 393 });
  kept.mockReset().mockReturnValue(null);
  fetched.mockReset();
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_event, listener) => {
    held.current = listener as (state: AppStateStatus) => void;
    return { remove: jest.fn() } as never;
  });
});
afterEach(() => jest.restoreAllMocks());

const settled = () => act(async () => {});

it('has the kept file from the first frame, and asks for nothing', async () => {
  kept.mockReturnValue('file:///yongala.webp');
  const { result } = await renderHook(() => useSitePicture(pictures()));
  expect(result.current).toMatchObject({ uri: 'file:///yongala.webp', failed: false });
  expect(fetched).not.toHaveBeenCalled();
});

it('knows the picture at once and has the file when it comes', async () => {
  let come = (_uri: string) => {};
  fetched.mockReturnValue(new Promise<string>((done) => (come = done)));
  const list = pictures();
  const { result } = await renderHook(() => useSitePicture(list));
  expect(result.current).toMatchObject({ uri: null, failed: false, picture: { height: 1152 } });
  await act(async () => come('file:///came.webp'));
  expect(result.current).toMatchObject({ uri: 'file:///came.webp', failed: false });
});

it('says that it could not be had, and tries again when the diver comes back to the app', async () => {
  // Neither of its two files.
  fetched.mockRejectedValueOnce(new Error('no network')).mockRejectedValueOnce(new Error('no network')).mockResolvedValueOnce('file:///came.webp');
  const list = pictures();
  const { result } = await renderHook(() => useSitePicture(list));
  await settled();
  expect(result.current).toMatchObject({ uri: null, failed: true });
  await act(async () => {
    held.current?.('background');
    held.current?.('active');
  });
  await settled();
  expect(result.current).toMatchObject({ uri: 'file:///came.webp', failed: false });
  expect(fetched).toHaveBeenCalledTimes(3);
});

/** The phone drops a download while the app is away, and may say so only once the diver is back. */
it('tries once more when the download was cut off by leaving the app', async () => {
  let fail = (_error: Error) => {};
  fetched.mockReturnValueOnce(new Promise<string>((_done, no) => (fail = no))).mockRejectedValueOnce(new Error('suspended')).mockResolvedValueOnce('file:///came.webp');
  const list = pictures();
  const { result } = await renderHook(() => useSitePicture(list));
  await act(async () => {
    held.current?.('background');
    held.current?.('active');
  });
  await act(async () => fail(new Error('suspended')));
  await settled();
  expect(result.current).toMatchObject({ uri: 'file:///came.webp', failed: false });
  expect(fetched).toHaveBeenCalledTimes(3);
});

/** The two may come one right after the other, before the page has drawn the failure. */
it('tries once more when the diver is back in the moment the download fails', async () => {
  let fail = (_error: Error) => {};
  fetched.mockReturnValueOnce(new Promise<string>((_done, no) => (fail = no))).mockRejectedValueOnce(new Error('suspended')).mockResolvedValueOnce('file:///came.webp');
  const list = pictures();
  const { result } = await renderHook(() => useSitePicture(list));
  await act(async () => {
    held.current?.('background');
    fail(new Error('suspended'));
    for (let turns = 0; turns < 12; turns += 1) await Promise.resolve();
    held.current?.('active');
  });
  await settled();
  expect(result.current).toMatchObject({ uri: 'file:///came.webp', failed: false });
  expect(fetched).toHaveBeenCalledTimes(3);
});

it('drops a kept file that cannot be drawn, says so, and has it again after the return', async () => {
  kept.mockReturnValue('file:///yongala.webp');
  fetched.mockResolvedValueOnce('file:///again.webp');
  const list = pictures();
  const { result } = await renderHook(() => useSitePicture(list));
  await act(async () => result.current?.onUnreadable());
  expect(dropPicture).toHaveBeenCalledWith('yongala.webp');
  expect(result.current).toMatchObject({ uri: null, failed: true });
  await act(async () => {
    held.current?.('background');
    held.current?.('active');
  });
  await settled();
  expect(result.current).toMatchObject({ uri: 'file:///again.webp', failed: false });
});

it('never shows one place’s picture at another', async () => {
  fetched.mockImplementation((file: string) => (file === 'a.webp' ? Promise.resolve('file:///a') : new Promise(() => {})));
  const lists = { a: pictures('a.webp'), b: pictures('b.webp') };
  const { result, rerender } = await renderHook(({ list }: { list: unknown }) => useSitePicture(list), { initialProps: { list: lists.a } });
  await settled();
  expect(result.current?.uri).toBe('file:///a');
  await rerender({ list: lists.b });
  expect(result.current).toMatchObject({ uri: null, failed: false, picture: { file: 'b.webp' } });
});

// A phone's file has a dark, blurred upper edge for the bar. On a card, where no bar stands, that is a grey stripe.
it('takes the plain file in a window with the rail, and the other when the window is made narrow', async () => {
  fetched.mockImplementation((file: string) => Promise.resolve(`file:///${file}`));
  windowed.mockReturnValue({ wide: true, rail: 'narrow', pane: 800 });
  const list = pictures();
  const { result, rerender } = await renderHook(() => useSitePicture(list));
  await settled();
  expect(result.current).toMatchObject({ plain: true, uri: 'file:///yongala-plain.webp' });
  windowed.mockReturnValue({ wide: false, rail: 'none', pane: 500 });
  await rerender(undefined);
  await settled();
  expect(result.current).toMatchObject({ plain: false, uri: 'file:///yongala.webp' });
});

/** At sea with the other one kept, and in the minutes in which the app is out and the website with the new file is not. */
it.each([
  ['a card the phone’s file', 'full', 'yongala-plain.webp', { plain: false, uri: 'file:///yongala.webp' }],
  ['a phone’s page the plain file', 'none', 'yongala.webp', { plain: true, uri: 'file:///yongala-plain.webp' }],
])('gives %s when its own cannot be had', async (_what, rail, own, given) => {
  windowed.mockReturnValue({ wide: false, rail, pane: 800 });
  fetched.mockImplementation((file: string) => (file === own ? Promise.reject(new Error('404')) : Promise.resolve(`file:///${file}`)));
  const list = pictures();
  const { result } = await renderHook(() => useSitePicture(list));
  await settled();
  expect(result.current).toMatchObject({ ...given, failed: false });
  await act(async () => result.current?.onUnreadable());
  expect(dropPicture).toHaveBeenLastCalledWith(given.uri.slice('file:///'.length));
});

it('forgets a failure with the window it was in', async () => {
  const wide = { wide: true, rail: 'full', pane: 960 };
  fetched.mockRejectedValue(new Error('no network'));
  windowed.mockReturnValue(wide);
  const list = pictures();
  const { result, rerender } = await renderHook(() => useSitePicture(list));
  await settled();
  expect(result.current).toMatchObject({ failed: true });
  // Both are kept by now: another page has brought them.
  kept.mockImplementation((file: string) => `file:///${file}`);
  windowed.mockReturnValue({ wide: false, rail: 'none', pane: 500 });
  await rerender(undefined);
  await settled();
  windowed.mockReturnValue(wide);
  await rerender(undefined);
  await settled();
  expect(result.current).toMatchObject({ plain: true, uri: 'file:///yongala-plain.webp', failed: false });
});

it('is nothing for a place without a picture, and asks for nothing', async () => {
  const { result } = await renderHook(() => useSitePicture([]));
  expect(result.current).toBeNull();
  expect(fetched).not.toHaveBeenCalled();
});
