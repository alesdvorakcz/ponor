// The browser's file by its full name: Jest resolves `./linkTab` to the phone's, as Metro does for a
// phone.
import { act, renderHook } from '@testing-library/react-native';

import { dropLinkFromAddress, forgetTurnedAway, keepLinkKeys, linkUsedHere, markLinkUsed, onLookedAt, tellTurnedAway, turnedAwaySince, useTurnedAwayAt } from './linkTab.web';

const replaceState = jest.fn();
let stored: Record<string, string> = {};
const heard = new Map<string, Set<() => void>>();
const addEventListener = (type: string, listener: () => void) => heard.set(type, (heard.get(type) ?? new Set()).add(listener));
const removeEventListener = (type: string, listener: () => void) => heard.get(type)?.delete(listener);
const fire = (type: string) => act(async () => heard.get(type)?.forEach((listener) => listener()));
let visibilityState = 'visible';
let inThisTab: Record<string, string> = {};

beforeAll(() => {
  const localStorage = {
    get length() {
      return Object.keys(stored).length;
    },
    key: (i: number) => Object.keys(stored)[i] ?? null,
    getItem: (key: string) => stored[key] ?? null,
    setItem: (key: string, value: string) => void (stored[key] = value),
    removeItem: (key: string) => void delete stored[key],
  };
  const sessionStorage = {
    getItem: (key: string) => inThisTab[key] ?? null,
    setItem: (key: string, value: string) => void (inThisTab[key] = value),
  };
  Object.assign(globalThis, {
    window: { ...globalThis.window, history: { replaceState }, location: { pathname: '/' }, localStorage, sessionStorage, addEventListener, removeEventListener },
    document: {
      addEventListener,
      removeEventListener,
      get visibilityState() {
        return visibilityState;
      },
    },
  });
});

beforeEach(() => {
  replaceState.mockReset();
  stored = {};
  inThisTab = {};
});

describe('a mail’s link in a tab without the logbook (#173)', () => {
  it('leaves the address once it has been used, so a reload does not try it again', () => {
    dropLinkFromAddress();
    expect(replaceState).toHaveBeenCalledWith(null, '', '/');
  });

  // expo-router writes the address the page was launched with back when the tabs first mount, the used
  // code included, so a reload of Dives would try it again and land on the account screen.
  it('is known as used after a reload of this tab, and any other link is not', () => {
    expect(linkUsedHere('https://ponor.app/?code=abc')).toBe(false);
    markLinkUsed('https://ponor.app/?code=abc');
    expect(linkUsedHere('https://ponor.app/?code=abc')).toBe(true);
    expect(linkUsedHere('https://ponor.app/?code=def')).toBe(false);
  });

  // auth-js deletes the verifier after ANY failed exchange, one the server never heard of included,
  // and without it the same link can never sign in (`_exchangeCodeForSession`).
  it('can be tried again after no answer: the keys auth-js throws away are put back', () => {
    stored = { 'sb-x-auth-token-code-verifier': 'v/recovery', 'sb-x-auth-token-flow-1-code-verifier': 'w', other: 'mine' };
    const putBack = keepLinkKeys();
    stored = { other: 'changed since' };
    putBack();
    expect(stored).toEqual({
      'sb-x-auth-token-code-verifier': 'v/recovery',
      'sb-x-auth-token-flow-1-code-verifier': 'w',
      other: 'changed since',
    });
  });

  // A record and not a message, since a tab an iPhone has put to sleep may never get a message: it
  // reads the record when it is looked at.
  it.each(['storage', 'visibilitychange'])('learns that the tab with the logbook turned its account away, on %s', async (event) => {
    const { result, unmount } = await renderHook(() => useTurnedAwayAt('petr'));
    expect(result.current).toBe(0);
    const before = Date.now();
    tellTurnedAway('petr');
    await fire(event);
    expect(result.current).toBeGreaterThanOrEqual(before);
    await unmount();
  });

  it('does not take another account’s turning away for its own', async () => {
    tellTurnedAway('petr');
    for (const id of ['jana', null]) {
      const { result, unmount } = await renderHook(() => useTurnedAwayAt(id));
      expect(result.current).toBe(0);
      await unmount();
    }
  });

  it('takes the word back once the logbook has taken that account, and no other’s', () => {
    const before = Date.now();
    tellTurnedAway('petr');
    expect(turnedAwaySince('petr', before)).toBe(true);
    expect(turnedAwaySince('petr', Date.now() + 1)).toBe(false);
    forgetTurnedAway('jana');
    expect(turnedAwaySince('petr', before)).toBe(true);
    forgetTurnedAway('petr');
    expect(turnedAwaySince('petr', before)).toBe(false);
  });

  it('is told when it is looked at again, and not as it is left', async () => {
    const looked = jest.fn();
    const stop = onLookedAt(looked);
    visibilityState = 'hidden';
    await fire('visibilitychange');
    expect(looked).not.toHaveBeenCalled();
    visibilityState = 'visible';
    await fire('visibilitychange');
    expect(looked).toHaveBeenCalledTimes(1);
    stop();
    await fire('visibilitychange');
    expect(looked).toHaveBeenCalledTimes(1);
  });
});
