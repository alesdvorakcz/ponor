import { router } from 'expo-router';

import {
  completePositionPick,
  forgetPositionPick,
  openPositionPicker,
  positionPickRequest,
  type PositionPickRequest,
} from './positionPick';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn() },
}));

const mockPush = router.push as jest.Mock;
const mockBack = router.back as jest.Mock;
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
  expect(asked.onPlace).toHaveBeenCalledWith(AT, undefined);
  expect(mockBack).toHaveBeenCalledTimes(1);
  expect(positionPickRequest(token)).toBeNull();
});

it('hands the altitude to the page with the point', () => {
  const asked = request();
  openPositionPicker(asked);
  completePositionPick(pushedToken(), AT, 312);
  expect(asked.onPlace).toHaveBeenCalledWith(AT, 312);
});

it('hands no altitude when none was given', () => {
  const asked = request();
  openPositionPicker(asked);
  completePositionPick(pushedToken(), AT);
  expect(asked.onPlace).toHaveBeenCalledWith(AT, undefined);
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
