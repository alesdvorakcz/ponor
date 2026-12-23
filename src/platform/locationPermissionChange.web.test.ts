// The browser's file by its full name: Jest resolves `./locationPermissionChange` to the phone's, as
// Metro does for a phone.
import { onLocationPermissionChange } from './locationPermissionChange.web';

/** One answer of `permissions.query`: its state can move under it, as a browser's does. */
class Status {
  listeners = new Set<() => void>();
  constructor(public state: PermissionState) {}
  addEventListener = (type: string, listener: () => void) => {
    if (type === 'change') this.listeners.add(listener);
  };
  removeEventListener = (type: string, listener: () => void) => {
    if (type === 'change') this.listeners.delete(listener);
  };
}

let state: PermissionState;
let given: Status[];
let onFocus: Set<() => void>;
const query = jest.fn();
const before = { navigator: globalThis.navigator, window: globalThis.window };

const settle = () => new Promise((done) => setImmediate(done));
/** The diver changes the switch in a browser that says so. */
const changeAndSay = (to: PermissionState) => {
  state = to;
  for (const status of given) {
    status.state = to;
    for (const listener of [...status.listeners]) listener();
  }
};
/** The window gets the focus back, as when the address bar's panel closes. */
const focus = async () => {
  for (const listener of [...onFocus]) listener();
  await settle();
};
const browser = (permissions: unknown) =>
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { permissions } });

beforeEach(() => {
  state = 'prompt';
  given = [];
  onFocus = new Set();
  query.mockReset().mockImplementation(async () => {
    const status = new Status(state);
    given.push(status);
    return status;
  });
  browser({ query });
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      ...before.window,
      addEventListener: (type: string, listener: () => void) => type === 'focus' && onFocus.add(listener),
      removeEventListener: (type: string, listener: () => void) => type === 'focus' && onFocus.delete(listener),
    },
  });
});

afterAll(() => {
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: before.navigator });
  Object.defineProperty(globalThis, 'window', { configurable: true, value: before.window });
});

async function listening() {
  const heard = jest.fn();
  const stop = onLocationPermissionChange(heard);
  await settle();
  return { heard, stop };
}

it('reads geolocation, and the first answer is not a change', async () => {
  const { heard } = await listening();
  expect(query).toHaveBeenCalledWith({ name: 'geolocation' });
  expect(heard).not.toHaveBeenCalled();
});

it('hears each change the browser tells of', async () => {
  const { heard } = await listening();
  changeAndSay('denied');
  expect(heard).toHaveBeenCalledTimes(1);
  changeAndSay('granted');
  expect(heard).toHaveBeenCalledTimes(2);
});

it('hears a change on the window’s focus from a browser that does not tell of it', async () => {
  const { heard } = await listening();
  state = 'granted';
  await focus();
  expect(heard).toHaveBeenCalledTimes(1);
});

it('a focus that finds the same answer is no news, and neither is a change told of twice', async () => {
  const { heard } = await listening();
  await focus();
  expect(heard).not.toHaveBeenCalled();
  changeAndSay('denied');
  await focus();
  expect(heard).toHaveBeenCalledTimes(1);
});

// A read asked before a change and answered after it is older than what the event has said since.
it('an answer that comes after a newer word is dropped, and the next change is still heard', async () => {
  const { heard } = await listening();
  let late!: (status: Status) => void;
  query.mockReturnValueOnce(new Promise<Status>((resolve) => (late = resolve)));
  await focus();
  changeAndSay('granted');
  late(new Status('prompt'));
  await settle();
  expect(heard).toHaveBeenCalledTimes(1);
  changeAndSay('prompt');
  expect(heard).toHaveBeenCalledTimes(2);
});

it('of two reads out at once, the later one counts, whichever answers first', async () => {
  const heard = jest.fn();
  let first!: (status: Status) => void;
  query.mockReturnValueOnce(new Promise<Status>((resolve) => (first = resolve)));
  onLocationPermissionChange(heard);
  await focus();
  const status = new Status('denied');
  first(status);
  await settle();
  expect(heard).not.toHaveBeenCalled();
  changeAndSay('granted');
  expect(heard).toHaveBeenCalledTimes(1);
  expect(status.listeners.size).toBe(0);
});

it('hears an event that comes before any read has been taken in', async () => {
  const heard = jest.fn();
  let first!: (status: Status) => void;
  query.mockReturnValueOnce(new Promise<Status>((resolve) => (first = resolve)));
  onLocationPermissionChange(heard);
  let second!: (status: Status) => void;
  query.mockReturnValueOnce(new Promise<Status>((resolve) => (second = resolve)));
  await focus();
  const status = new Status('prompt');
  given.push(status);
  first(status);
  await settle();
  changeAndSay('granted');
  expect(heard).toHaveBeenCalledTimes(1);
  second(new Status('granted'));
  await settle();
  expect(heard).toHaveBeenCalledTimes(1);
});

it('goes on hearing the event after a change found on focus', async () => {
  const { heard } = await listening();
  state = 'granted';
  await focus();
  changeAndSay('denied');
  expect(heard).toHaveBeenCalledTimes(2);
});

it('stopped, hears nothing and leaves nothing behind', async () => {
  const { heard, stop } = await listening();
  await focus();
  stop();
  expect(onFocus.size).toBe(0);
  expect(given.flatMap((status) => [...status.listeners])).toEqual([]);
  changeAndSay('granted');
  expect(heard).not.toHaveBeenCalled();
});

it('stopped before the browser answers, listens to nothing', async () => {
  const heard = jest.fn();
  onLocationPermissionChange(heard)();
  await settle();
  expect(given.flatMap((status) => [...status.listeners])).toEqual([]);
});

it('a browser that cannot say is left alone', async () => {
  browser(undefined);
  expect(() => onLocationPermissionChange(jest.fn())()).not.toThrow();
  browser({ query: jest.fn().mockRejectedValue(new TypeError('no such permission')) });
  const { heard } = await listening();
  await focus();
  expect(heard).not.toHaveBeenCalled();
});
