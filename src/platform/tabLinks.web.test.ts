// The browser's file by its full name: Jest resolves `./tabLinks` to the phone's, as Metro does for
// a phone. Node's own BroadcastChannel carries the messages, between two channels in one process as
// between two tabs.
import { onLinkFromOtherTab, passLinkToOtherTab } from './tabLinks.web';

const replaceState = jest.fn();
const URL_WITH_CODE = 'https://ponor.app/?code=abc';

beforeAll(() => {
  Object.assign(globalThis, { window: { ...globalThis.window, history: { replaceState }, location: { pathname: '/' } } });
});

beforeEach(() => replaceState.mockReset());

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** A holder that answers in its own time, as one busy with a long read would. */
function slowHolder(delayMs: number, answerId?: (id: string) => string) {
  const channel = new BroadcastChannel('ponor-links');
  channel.onmessage = (event: MessageEvent) => {
    const { kind, id } = event.data as { kind: string; id: string };
    if (kind !== 'link') return;
    setTimeout(() => channel.postMessage({ kind: 'taken', id: answerId?.(id) ?? id }), delayMs);
  };
  return () => channel.close();
}

describe('handing a mail link to the tab that holds the logbook (#26)', () => {
  it('is taken by the listening tab, answered, and only then dropped from this tab’s address', async () => {
    const take = jest.fn();
    const stopListening = onLinkFromOtherTab(take);
    const taken = jest.fn();
    const stopWaiting = passLinkToOtherTab(URL_WITH_CODE, taken);
    try {
      await wait(50);
      expect(take).toHaveBeenCalledWith(URL_WITH_CODE);
      expect(taken).toHaveBeenCalledTimes(1);
      expect(replaceState).toHaveBeenCalledWith(null, '', '/');
    } finally {
      stopListening();
      stopWaiting();
    }
  });

  it('hears an answer that comes late, from a holder busy for longer than half a second', async () => {
    const stopHolder = slowHolder(700);
    const taken = jest.fn();
    const stopWaiting = passLinkToOtherTab(URL_WITH_CODE, taken);
    try {
      await wait(400);
      expect(taken).not.toHaveBeenCalled();
      expect(replaceState).not.toHaveBeenCalled();
      await wait(500);
      expect(taken).toHaveBeenCalledTimes(1);
      expect(replaceState).toHaveBeenCalledTimes(1);
    } finally {
      stopHolder();
      stopWaiting();
    }
  });

  it('keeps the link while nobody answers, and ignores an answer about another link', async () => {
    const stopHolder = slowHolder(10, (id) => `${id}-not-this-one`);
    const taken = jest.fn();
    const stopWaiting = passLinkToOtherTab(URL_WITH_CODE, taken);
    try {
      await wait(100);
      expect(taken).not.toHaveBeenCalled();
      expect(replaceState).not.toHaveBeenCalled();
    } finally {
      stopHolder();
      stopWaiting();
    }
  });

  it('hears nothing once it stops waiting, and a stopped listener takes nothing', async () => {
    const take = jest.fn();
    onLinkFromOtherTab(take)();
    const stopHolder = slowHolder(10);
    const taken = jest.fn();
    passLinkToOtherTab(URL_WITH_CODE, taken)();
    try {
      await wait(100);
      expect(take).not.toHaveBeenCalled();
      expect(taken).not.toHaveBeenCalled();
      expect(replaceState).not.toHaveBeenCalled();
    } finally {
      stopHolder();
    }
  });
});
