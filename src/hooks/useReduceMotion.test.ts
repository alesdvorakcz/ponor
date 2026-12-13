import { act, renderHook, waitFor } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';

import { useReduceMotion } from './useReduceMotion';

function setup(initial: boolean) {
  let handler: (on: boolean) => void = () => {};
  const remove = jest.fn();
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(initial);
  jest.spyOn(AccessibilityInfo, 'addEventListener').mockImplementation(((_event: string, next: (on: boolean) => void) => {
    handler = next;
    return { remove };
  }) as unknown as typeof AccessibilityInfo.addEventListener);
  return { raise: (on: boolean) => handler(on), remove };
}

afterEach(() => jest.restoreAllMocks());

describe('useReduceMotion', () => {
  it('is true when the system says so', async () => {
    setup(true);
    const { result } = await renderHook(() => useReduceMotion());
    await waitFor(() => expect(result.current).toBe(true));
  });

  it('is false when it does not', async () => {
    setup(false);
    const { result } = await renderHook(() => useReduceMotion());
    expect(result.current).toBe(false);
  });

  it('follows reduceMotionChanged', async () => {
    const events = setup(false);
    const { result } = await renderHook(() => useReduceMotion());
    await act(async () => events.raise(true));
    expect(result.current).toBe(true);
    await act(async () => events.raise(false));
    expect(result.current).toBe(false);
  });

  it('removes its listener on unmount', async () => {
    const events = setup(false);
    const { unmount } = await renderHook(() => useReduceMotion());
    await unmount();
    expect(events.remove).toHaveBeenCalledTimes(1);
  });
});
