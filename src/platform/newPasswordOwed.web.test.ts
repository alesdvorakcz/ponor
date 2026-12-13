// The browser's file by its full name: Jest resolves `./newPasswordOwed` to the phone's.
import { act, renderHook } from '@testing-library/react-native';

import { forgetNewPassword, holdNewPassword, newPasswordSaved, oweNewPassword, useNewPasswordOwed } from './newPasswordOwed.web';

/** A browser's `localStorage`, `storage` and `visibilitychange`, which Jest's environment has none of. */
const kept = new Map<string, string>();
const onWindow = new Map<string, Set<() => void>>();
const listen = (type: string, listener: () => void) => onWindow.set(type, (onWindow.get(type) ?? new Set()).add(listener));
const hush = (type: string, listener: () => void) => onWindow.get(type)?.delete(listener);
const fire = (type: string) => act(async () => onWindow.get(type)?.forEach((listener) => listener()));

beforeAll(() => {
  const localStorage = {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
    removeItem: (key: string) => void kept.delete(key),
  };
  Object.assign(globalThis, { window: { ...globalThis.window, localStorage, addEventListener: listen, removeEventListener: hush } });
  Object.assign(globalThis, { document: { addEventListener: listen, removeEventListener: hush } });
});

beforeEach(() => kept.clear());
afterEach(() => jest.restoreAllMocks());

/** What a screen that opens now reads. It leaves again, so the next write finds nobody listening. */
async function read(userId: string | null) {
  const { result, unmount } = await renderHook(() => useNewPasswordOwed(userId));
  const answer = result.current;
  await unmount();
  return answer;
}

describe('a new password asked for and not saved yet (#173)', () => {
  it('is nobody’s at first', async () => {
    expect(await read('jana')).toBe('none');
    expect(await read(null)).toBe('none');
  });

  it('is still owed after a reload, by the diver who asked and by nobody else', async () => {
    oweNewPassword('jana');
    expect(await read('jana')).toBe('owed');
    expect(await read('petr')).toBe('none');
    expect(await read(null)).toBe('none');
  });

  it('is saved, or forgotten', async () => {
    oweNewPassword('jana');
    newPasswordSaved('jana');
    expect(await read('jana')).toBe('saved');
    forgetNewPassword();
    expect(await read('jana')).toBe('none');
  });

  // Whoever ends a sign-in has to know whether a reset went with it (`sayRefused`, cloud/syncEngine.ts).
  it('says, as it is forgotten, whether it was still owed', () => {
    expect(forgetNewPassword()).toBe(false);
    oweNewPassword('jana');
    expect(forgetNewPassword()).toBe(true);
    expect(forgetNewPassword()).toBe(false);
    newPasswordSaved('jana');
    expect(forgetNewPassword()).toBe(false);
  });

  it('stops being asked for after an hour', async () => {
    const start = Date.now();
    const now = jest.spyOn(Date, 'now').mockReturnValue(start);
    oweNewPassword('jana');
    now.mockReturnValue(start + 59 * 60_000);
    expect(await read('jana')).toBe('owed');
    now.mockReturnValue(start + 61 * 60_000);
    expect(await read('jana')).toBe('none');
  });

  it('is not forgotten for an account it is not about', async () => {
    oweNewPassword('jana');
    expect(forgetNewPassword('petr')).toBe(false);
    expect(await read('jana')).toBe('owed');
    expect(forgetNewPassword('jana')).toBe(true);
    expect(await read('jana')).toBe('none');
  });

  // The hour is for a form nobody came back to, not for the one being filled in.
  it('is asked for past the hour while it is being typed', async () => {
    const start = Date.now();
    const now = jest.spyOn(Date, 'now').mockReturnValue(start);
    oweNewPassword('jana');
    holdNewPassword(true);
    now.mockReturnValue(start + 70 * 60_000);
    expect(await read('jana')).toBe('owed');
    // Emptied to be typed afresh, as anybody would after an hour away: another hour from here.
    holdNewPassword(false);
    expect(await read('jana')).toBe('owed');
    now.mockReturnValue(start + 135 * 60_000);
    expect(await read('jana')).toBe('none');
  });

  it('is not brought back by leaving the form once it is saved, or forgotten', async () => {
    oweNewPassword('jana');
    holdNewPassword(true);
    newPasswordSaved('jana');
    holdNewPassword(false);
    expect(await read('jana')).toBe('saved');
    oweNewPassword('jana');
    holdNewPassword(true);
    forgetNewPassword('jana');
    holdNewPassword(false);
    expect(await read('jana')).toBe('none');
  });

  it('reaches a screen that is already showing, in this tab at once', async () => {
    const { result } = await renderHook(() => useNewPasswordOwed('jana'));
    await act(async () => oweNewPassword('jana'));
    expect(result.current).toBe('owed');
  });

  // Another tab's write arrives as `storage`; a tab an iPhone had put to sleep hears nothing until
  // it is looked at again.
  it.each(['storage', 'visibilitychange'])('reaches another tab, on %s', async (event) => {
    const { result } = await renderHook(() => useNewPasswordOwed('jana'));
    kept.set('ponor-new-password', JSON.stringify({ user: 'jana', state: 'owed', at: Date.now() }));
    await fire(event);
    expect(result.current).toBe('owed');
  });

  it('reads anything it did not write as nothing', async () => {
    for (const odd of ['', 'null', '{}', '{"user":"jana","state":"owed"}', 'x{']) {
      kept.set('ponor-new-password', odd);
      expect(await read('jana')).toBe('none');
    }
  });
});
