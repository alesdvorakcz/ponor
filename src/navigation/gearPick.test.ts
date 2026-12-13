import { router } from 'expo-router';

import { completeGearPick, forgetGearPick, gearPickRequest, openNewGearItem } from './gearPick';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), canGoBack: jest.fn(), replace: jest.fn() },
}));

const mockPush = router.push as jest.Mock;
const mockBack = router.back as jest.Mock;
const mockCanGoBack = router.canGoBack as jest.Mock;
const mockReplace = router.replace as jest.Mock;

/** The token `openNewGearItem` handed to the router — the only way a page ever learns it. */
function pushedToken(): string {
  return mockPush.mock.calls[mockPush.mock.calls.length - 1][0].params.token;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockCanGoBack.mockReturnValue(true);
});

it('open registers the callback under a fresh token and pushes the new-item page with it', () => {
  const first = jest.fn();
  openNewGearItem(first);
  const token = pushedToken();
  expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/gear/new', params: { token } });
  expect(gearPickRequest(token)).toBe(first);
  openNewGearItem(jest.fn());
  expect(pushedToken()).not.toBe(token);
});

it('completing hands the id over once, however many times it is called, and closes the page once', () => {
  const onAdded = jest.fn();
  openNewGearItem(onAdded);
  const token = pushedToken();
  completeGearPick(token, 'gear-1');
  completeGearPick(token, 'gear-1');
  expect(onAdded).toHaveBeenCalledTimes(1);
  expect(onAdded).toHaveBeenCalledWith('gear-1');
  expect(mockBack).toHaveBeenCalledTimes(1);
  expect(gearPickRequest(token)).toBeNull();
});

it('completing a token it never saw closes the page and does not throw', () => {
  expect(() => completeGearPick('lost-to-a-reload', 'gear-1')).not.toThrow();
  expect(mockBack).toHaveBeenCalledTimes(1);
});

it('still closes the page when the form throws', () => {
  openNewGearItem(() => {
    throw new Error('form gone');
  });
  expect(() => completeGearPick(pushedToken(), 'gear-1')).toThrow('form gone');
  expect(mockBack).toHaveBeenCalledTimes(1);
});

it('forgetting settles the token, so a late completion hands nothing over and closes nothing', () => {
  const onAdded = jest.fn();
  openNewGearItem(onAdded);
  const token = pushedToken();
  forgetGearPick(token);
  completeGearPick(token, 'gear-1');
  expect(onAdded).not.toHaveBeenCalled();
  expect(mockBack).not.toHaveBeenCalled();
});

// #177: after a browser's reload there is no page under this one to go back to.
it('a token it never saw, with nothing under the page, opens Settings, as the page’s Cancel does', () => {
  mockCanGoBack.mockReturnValue(false);
  completeGearPick('lost-to-a-browser-reload', 'gear-1');
  expect(mockReplace).toHaveBeenCalledWith('/settings');
  expect(mockBack).not.toHaveBeenCalled();
});
