import { openTab } from './openTab.web';

/** What the browser is asked for: jest has no window of its own here. */
const open = jest.fn();
const had = (globalThis as { window?: unknown }).window;

beforeEach(() => {
  open.mockReset();
  (globalThis as { window?: unknown }).window = { open };
});
afterEach(() => {
  (globalThis as { window?: unknown }).window = had;
});

describe('a page of the web, in a browser (#15)', () => {
  // Expo's own opens it in the app's tab, and whatever was typed on the page goes: a new account's
  // address and password, for the *Privacy* line under them.
  it('opens in a tab of its own, which cannot reach back into the app’s', async () => {
    await openTab('https://ponor.app/privacy');
    expect(open.mock.calls).toEqual([['https://ponor.app/privacy', '_blank', 'noopener']]);
  });
});
