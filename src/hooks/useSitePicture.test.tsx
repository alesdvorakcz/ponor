import { act, renderHook } from '@testing-library/react-native';
import { AppState, type AppStateStatus } from 'react-native';

import { fetchPicture, keptPicture } from '../platform/pictures';
import { useSitePicture } from './useSitePicture';

jest.mock('../platform/pictures', () => ({ keptPicture: jest.fn(), fetchPicture: jest.fn() }));
const kept = keptPicture as jest.Mock;
const fetched = fetchPicture as jest.Mock;

const pictures = (file = 'yongala.webp') => [{ file, width: 1320, height: 1152, top: 370, licence: 'public_domain' }];
const held = { current: null as null | ((state: AppStateStatus) => void) };

beforeEach(() => {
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
  fetched.mockRejectedValueOnce(new Error('no network')).mockResolvedValueOnce('file:///came.webp');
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
  expect(fetched).toHaveBeenCalledTimes(2);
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

it('is nothing for a place without a picture, and asks for nothing', async () => {
  const { result } = await renderHook(() => useSitePicture([]));
  expect(result.current).toBeNull();
  expect(fetched).not.toHaveBeenCalled();
});
