// The browser's file by its full name: Jest resolves `./linkTab` to the phone's, as Metro does for a
// phone. Node's own BroadcastChannel carries the message, between two channels in one process as
// between two tabs.
import { dropLinkFromAddress, keepLinkKeys, onTurnedAway, tellTurnedAway } from './linkTab.web';

const replaceState = jest.fn();
let stored: Record<string, string> = {};

beforeAll(() => {
  const localStorage = {
    get length() {
      return Object.keys(stored).length;
    },
    key: (i: number) => Object.keys(stored)[i] ?? null,
    getItem: (key: string) => stored[key] ?? null,
    setItem: (key: string, value: string) => void (stored[key] = value),
  };
  Object.assign(globalThis, {
    window: { ...globalThis.window, history: { replaceState }, location: { pathname: '/' }, localStorage },
  });
});

beforeEach(() => {
  replaceState.mockReset();
  stored = {};
});

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('a mail’s link in a tab without the logbook (#173)', () => {
  it('leaves the address once it has been used, so a reload does not try it again', () => {
    dropLinkFromAddress();
    expect(replaceState).toHaveBeenCalledWith(null, '', '/');
  });

  // auth-js deletes the verifier after ANY failed exchange, one the server never heard of included,
  // and without it the same link can never sign in (auth-js 2.112.4, `_exchangeCodeForSession`).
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

  it('hears that the tab with the logbook turned the account away, until it stops listening', async () => {
    const heard = jest.fn();
    const stop = onTurnedAway(heard);
    tellTurnedAway();
    await wait(50);
    expect(heard).toHaveBeenCalledTimes(1);
    stop();
    tellTurnedAway();
    await wait(50);
    expect(heard).toHaveBeenCalledTimes(1);
  });
});
