import { router } from 'expo-router';

import {
  clearPlacePick,
  completePlacePick,
  depthParam,
  PICK_DEPTH_MAX,
  firstParam,
  forgetPlacePick,
  openPlacePicker,
  placePickRequest,
  placePickSettled,
  type PlacePickRequest,
} from './placePick';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), dismiss: jest.fn() },
}));

const mockPush = router.push as jest.Mock;
const mockDismiss = router.dismiss as jest.Mock;

const dive = { entry: [], salinity: null, waterBody: null, siteId: null, diveId: null };

function request(kind: PlacePickRequest['kind'] = 'site'): PlacePickRequest & { onPick: jest.Mock; onClear: jest.Mock } {
  return { kind, selected: null, dive, onPick: jest.fn(), onClear: jest.fn() };
}

/** The token `openPlacePicker` handed to the router — the only way a screen ever learns it. */
function pushedToken(): string {
  return mockPush.mock.calls[mockPush.mock.calls.length - 1][0].params.token;
}

beforeEach(() => {
  jest.clearAllMocks();
});

it('open registers the request under a fresh token and pushes the picker for its kind', () => {
  const site = request('site');
  const center = request('center');
  openPlacePicker(site);
  const siteToken = pushedToken();
  expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/pick/site', params: { token: siteToken } });
  openPlacePicker(center);
  const centerToken = pushedToken();
  expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/pick/center', params: { token: centerToken } });
  expect(centerToken).not.toBe(siteToken);
  expect(placePickRequest(siteToken)).toBe(site);
  expect(placePickRequest(centerToken)).toBe(center);
});

it('complete hands the pick to onPick once, forgets the token and closes the given number of screens', () => {
  const req = request();
  openPlacePicker(req);
  const token = pushedToken();
  completePlacePick(token, { id: 'a', name: 'Blue Hole' }, 2);
  expect(req.onPick).toHaveBeenCalledTimes(1);
  expect(req.onPick).toHaveBeenCalledWith({ id: 'a', name: 'Blue Hole' });
  expect(placePickRequest(token)).toBeNull();
  expect(mockDismiss).toHaveBeenCalledWith(2);
});

// *Use this site* on a near-match's page: that page, the create page under it and the picker.
it('closes three screens from a site page stacked on the create page', () => {
  const req = request();
  openPlacePicker(req);
  completePlacePick(pushedToken(), { id: 'a', name: 'Blue Hole' }, 3);
  expect(req.onPick).toHaveBeenCalledWith({ id: 'a', name: 'Blue Hole' });
  expect(mockDismiss).toHaveBeenCalledWith(3);
});

// A second dismiss would pop the dive form under the picker and lose the half-typed dive.
it('a second complete for the same token does nothing at all — one onPick, one dismiss', () => {
  const req = request();
  openPlacePicker(req);
  const token = pushedToken();
  completePlacePick(token, { id: 'a', name: 'A' }, 1);
  completePlacePick(token, { id: 'b', name: 'B' }, 1);
  expect(req.onPick).toHaveBeenCalledTimes(1);
  expect(req.onPick).toHaveBeenCalledWith({ id: 'a', name: 'A' });
  expect(mockDismiss).toHaveBeenCalledTimes(1);
});

// *Clear* on the picker's *Selected* card (#156): the other answer a picker can give the form.
it('clear tells the form once, without a pick, and closes the picker', () => {
  const req = request();
  openPlacePicker(req);
  const token = pushedToken();
  clearPlacePick(token, 1);
  expect(req.onClear).toHaveBeenCalledTimes(1);
  expect(req.onPick).not.toHaveBeenCalled();
  expect(placePickRequest(token)).toBeNull();
  expect(placePickSettled(token)).toBe(true);
  expect(mockDismiss).toHaveBeenCalledTimes(1);
  expect(mockDismiss).toHaveBeenCalledWith(1);
});

it('one answer per token: a pick after a clear, or a clear after a pick, does nothing', () => {
  const cleared = request();
  openPlacePicker(cleared);
  const first = pushedToken();
  clearPlacePick(first, 1);
  clearPlacePick(first, 1);
  completePlacePick(first, { id: 'a', name: 'A' }, 1);
  expect(cleared.onClear).toHaveBeenCalledTimes(1);
  expect(cleared.onPick).not.toHaveBeenCalled();

  const picked = request();
  openPlacePicker(picked);
  const second = pushedToken();
  completePlacePick(second, { id: 'a', name: 'A' }, 1);
  clearPlacePick(second, 1);
  expect(picked.onClear).not.toHaveBeenCalled();
  expect(mockDismiss).toHaveBeenCalledTimes(2);
});

it('a clear closes the picker even when the form throws, or when nothing knows its token', () => {
  const req = request();
  req.onClear.mockImplementation(() => {
    throw new Error('form refused');
  });
  openPlacePicker(req);
  expect(() => clearPlacePick(pushedToken(), 1)).toThrow('form refused');
  expect(mockDismiss).toHaveBeenCalledTimes(1);
  expect(() => clearPlacePick('never-seen-either', 1)).not.toThrow();
  expect(mockDismiss).toHaveBeenCalledTimes(2);
});

// A JS reload under an open picker: the registry never saw this token, and the diver must be put
// back on the form rather than left on a picker that can do nothing.
it('an unknown token completes without throwing and still closes', () => {
  expect(() => completePlacePick('nope', { id: 'a', name: 'A' }, 2)).not.toThrow();
  expect(mockDismiss).toHaveBeenCalledWith(2);
});

it('forget drops the request', () => {
  openPlacePicker(request());
  const token = pushedToken();
  forgetPlacePick(token);
  expect(placePickRequest(token)).toBeNull();
});

// A pick that lands while ‹ Cancel is already taking the page away.
it('a complete after forget delivers nothing and closes nothing', () => {
  const req = request();
  openPlacePicker(req);
  const token = pushedToken();
  forgetPlacePick(token);
  completePlacePick(token, { id: 'a', name: 'A' }, 1);
  expect(req.onPick).not.toHaveBeenCalled();
  expect(mockDismiss).not.toHaveBeenCalled();
});

it('closes the screens even when onPick throws, and lets the error through', () => {
  const req = request();
  req.onPick.mockImplementation(() => {
    throw new Error('form refused');
  });
  openPlacePicker(req);
  const token = pushedToken();
  expect(() => completePlacePick(token, { id: 'a', name: 'A' }, 2)).toThrow('form refused');
  expect(mockDismiss).toHaveBeenCalledWith(2);
  completePlacePick(token, { id: 'a', name: 'A' }, 2);
  expect(mockDismiss).toHaveBeenCalledTimes(1);
});

it('firstParam reads a route param sent as one string or as several', () => {
  expect(firstParam('a')).toBe('a');
  expect(firstParam(['a', 'b'])).toBe('a');
  expect(firstParam(undefined)).toBeUndefined();
});

// The half-written new site under a match's own page asks this before it asks the diver (#143).
it('says whether a pick has been answered, which a token it never saw has not', () => {
  openPlacePicker(request());
  const token = pushedToken();
  expect(placePickSettled(token)).toBe(false);
  completePlacePick(token, { id: 's1', name: 'Vis' }, 3);
  expect(placePickSettled(token)).toBe(true);
  expect(placePickSettled('never-seen')).toBe(false);
});

it("depthParam reads '3' as 3 and ['2','5'] as 2", () => {
  expect(depthParam('3', 1)).toBe(3);
  expect(depthParam(['2', '5'], 1)).toBe(2);
});

it("depthParam falls back for undefined, '', '0', '-1', '1.5' and 'abc'", () => {
  for (const bad of [undefined, '', '0', '-1', '1.5', 'abc']) expect(depthParam(bad, 7)).toBe(7);
});

it('complete closes four screens when asked to', () => {
  const r = request();
  openPlacePicker(r);
  completePlacePick(pushedToken(), { id: 'a', name: 'A' }, 4);
  expect(mockDismiss).toHaveBeenCalledWith(4);
});

it('complete given 0 or NaN closes one screen', () => {
  for (const bad of [0, NaN]) {
    mockDismiss.mockClear();
    const r = request();
    openPlacePicker(r);
    completePlacePick(pushedToken(), { id: 'a', name: 'A' }, bad);
    expect(mockDismiss).toHaveBeenCalledWith(1);
  }
});

it('depthParam falls back above PICK_DEPTH_MAX', () => {
  expect(PICK_DEPTH_MAX).toBe(4);
  expect(depthParam('4', 1)).toBe(4);
  expect(depthParam('5', 1)).toBe(1);
  expect(depthParam('99', 1)).toBe(1);
});
