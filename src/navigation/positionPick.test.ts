import { router } from 'expo-router';

import {
  completePositionPick,
  forgetPositionPick,
  openPositionPicker,
  positionPickRequest,
  type PositionPickRequest,
} from './positionPick';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), canGoBack: jest.fn(), replace: jest.fn() },
}));

const mockPush = router.push as jest.Mock;
const mockBack = router.back as jest.Mock;
const mockCanGoBack = router.canGoBack as jest.Mock;
const mockReplace = router.replace as jest.Mock;
const AT = { latitude: 43.08416, longitude: 16.26286 };

function request(): PositionPickRequest & { onPlace: jest.Mock } {
  return { kind: 'site', name: 'Kut', start: null, onPlace: jest.fn() };
}

/** The token `openPositionPicker` handed to the router — the only way the screen learns it. */
function pushedToken(): string {
  return mockPush.mock.calls[mockPush.mock.calls.length - 1][0].params.token;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockCanGoBack.mockReturnValue(true);
});

it('registers the request under a fresh token and pushes the placing screen', () => {
  const asked = request();
  openPositionPicker(asked);
  const token = pushedToken();
  expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/pick/position', params: { token } });
  expect(positionPickRequest(token)).toBe(asked);
});

it('delivers a position once and goes back once', () => {
  const asked = request();
  openPositionPicker(asked);
  const token = pushedToken();
  completePositionPick(token, AT);
  completePositionPick(token, AT);
  expect(asked.onPlace).toHaveBeenCalledTimes(1);
  expect(asked.onPlace).toHaveBeenCalledWith(AT);
  expect(mockBack).toHaveBeenCalledTimes(1);
  expect(positionPickRequest(token)).toBeNull();
});

it('ignores a settled token', () => {
  const asked = request();
  openPositionPicker(asked);
  const token = pushedToken();
  forgetPositionPick(token);
  completePositionPick(token, AT);
  expect(asked.onPlace).not.toHaveBeenCalled();
  expect(mockBack).not.toHaveBeenCalled();
});

it('goes back on a token it never saw', () => {
  completePositionPick('lost-to-a-reload', AT);
  expect(mockBack).toHaveBeenCalledTimes(1);
});

it('goes back even when the page throws on the position', () => {
  const asked = request();
  asked.onPlace.mockImplementation(() => {
    throw new Error('the page is gone');
  });
  openPositionPicker(asked);
  expect(() => completePositionPick(pushedToken(), AT)).toThrow('the page is gone');
  expect(mockBack).toHaveBeenCalledTimes(1);
});

// #177: after a browser's reload there is no page under this one to go back to.
it('a token it never saw, with nothing under the page, opens the sites directory', () => {
  mockCanGoBack.mockReturnValue(false);
  completePositionPick('lost-to-a-browser-reload', AT);
  expect(mockReplace).toHaveBeenCalledWith('/sites');
  expect(mockBack).not.toHaveBeenCalled();
});
