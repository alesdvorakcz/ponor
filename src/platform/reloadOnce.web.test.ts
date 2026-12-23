import { reloadHelped, reloadOnce } from './reloadOnce.web';

// #142: a page that finds itself older than the logbook asks for the newer one, and never in a loop.
const globals = globalThis as unknown as Record<string, unknown>;
const before = { location: globals.location, sessionStorage: globals.sessionStorage };
const reload = jest.fn();
let stored: Map<string, string>;

beforeEach(() => {
  reload.mockReset();
  stored = new Map();
  globals.location = { reload };
  globals.sessionStorage = {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => void stored.set(key, value),
    removeItem: (key: string) => void stored.delete(key),
  };
});
afterAll(() => {
  Object.assign(globals, before);
});

it('reloads the page once, and says when it has already', () => {
  expect(reloadOnce()).toBe(true);
  expect(reload).toHaveBeenCalledTimes(1);
  expect(reloadOnce()).toBe(false);
  expect(reload).toHaveBeenCalledTimes(1);
});

it('may again after an opening that succeeded', () => {
  reloadOnce();
  reloadHelped();
  expect(reloadOnce()).toBe(true);
  expect(reload).toHaveBeenCalledTimes(2);
});

it('never reloads where it could not tell the first time from the second', () => {
  const refused = () => {
    throw new Error('storage is off');
  };
  globals.sessionStorage = { getItem: refused, setItem: refused, removeItem: refused };
  expect(reloadOnce()).toBe(false);
  expect(reload).not.toHaveBeenCalled();
  expect(() => reloadHelped()).not.toThrow();
});
