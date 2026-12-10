// The browser's file by its full name: Jest resolves `./tabLinks` to the phone's, as Metro does for
// a phone. Node's own BroadcastChannel carries the messages, between two channels in one process as
// between two tabs.
import { onLinkFromOtherTab, passLinkToOtherTab } from './tabLinks.web';

const replaceState = jest.fn();

beforeAll(() => {
  Object.assign(globalThis, { window: { ...globalThis.window, history: { replaceState }, location: { pathname: '/' } } });
});

beforeEach(() => replaceState.mockReset());

describe('handing a mail link to the tab that holds the logbook (#26)', () => {
  it('is taken by the listening tab, answered, and only then dropped from this tab’s address', async () => {
    const take = jest.fn();
    const stop = onLinkFromOtherTab(take);
    try {
      await expect(passLinkToOtherTab('https://ponor.app/?code=abc')).resolves.toBe(true);
      expect(take).toHaveBeenCalledWith('https://ponor.app/?code=abc');
      expect(replaceState).toHaveBeenCalledWith(null, '', '/');
    } finally {
      stop();
    }
  });

  it('keeps the link when no tab answers in time: nobody took it', async () => {
    await expect(passLinkToOtherTab('https://ponor.app/?code=abc')).resolves.toBe(false);
    expect(replaceState).not.toHaveBeenCalled();
  });

  it('stops taking links once the listener is stopped', async () => {
    const take = jest.fn();
    onLinkFromOtherTab(take)();
    await expect(passLinkToOtherTab('https://ponor.app/?code=abc')).resolves.toBe(false);
    expect(take).not.toHaveBeenCalled();
  });
});
