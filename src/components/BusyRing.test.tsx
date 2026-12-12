import { render, screen, waitFor } from '@testing-library/react-native';
import { AccessibilityInfo, Animated } from 'react-native';

import { BusyRing } from './BusyRing';

afterEach(() => jest.restoreAllMocks());

describe('BusyRing', () => {
  it('draws the ring and starts turning', async () => {
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
    const loop = jest.spyOn(Animated, 'loop');
    await render(<BusyRing />);
    expect(screen.getByTestId('busy-ring')).toBeTruthy();
    expect(loop).toHaveBeenCalled();
  });

  it('turns no more once Reduce motion is on', async () => {
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
    const stop = jest.fn();
    const loop = jest.spyOn(Animated, 'loop').mockReturnValue({ start: jest.fn(), stop, reset: jest.fn() } as unknown as Animated.CompositeAnimation);
    await render(<BusyRing size={18} onAction />);
    // The first frame turns (the answer arrives a tick later), then the setting stops the loop.
    await waitFor(() => expect(stop).toHaveBeenCalled());
    const calls = loop.mock.calls.length;
    expect(calls).toBe(1);
    expect(screen.getByTestId('busy-ring')).toBeTruthy();
  });
});
