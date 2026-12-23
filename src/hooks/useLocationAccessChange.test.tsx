import { act, renderHook } from '@testing-library/react-native';

import { onLocationPermissionChange } from '../platform/locationPermissionChange';
import { useLocationAccessChange } from './useLocationAccessChange';

jest.mock('../platform/locationPermissionChange', () => ({ onLocationPermissionChange: jest.fn() }));

const listen = onLocationPermissionChange as jest.MockedFunction<typeof onLocationPermissionChange>;
const stop = jest.fn();

beforeEach(() => {
  stop.mockReset();
  listen.mockReset().mockReturnValue(stop);
});

it('listens once, and calls what the latest render handed over', async () => {
  const first = jest.fn();
  const later = jest.fn();
  const { rerender } = await renderHook(({ on }: { on: () => void }) => useLocationAccessChange(on), { initialProps: { on: first } });
  await rerender({ on: later });
  expect(listen).toHaveBeenCalledTimes(1);
  await act(async () => listen.mock.calls[0]?.[0]());
  expect(first).not.toHaveBeenCalled();
  expect(later).toHaveBeenCalledTimes(1);
});

it('stops when its screen goes', async () => {
  const { unmount } = await renderHook(() => useLocationAccessChange(jest.fn()));
  expect(stop).not.toHaveBeenCalled();
  await unmount();
  expect(stop).toHaveBeenCalledTimes(1);
});
