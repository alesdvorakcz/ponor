// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { sessionCheck, sessionKey, sessionUser } from './session';

const KEY = 'sb-diver-auth-token';
const signedIn = () => document.documentElement.classList.contains('signed-in');
/** As the page's head runs it. */
const run = (script: string) => new Function(script)();

describe('whether this browser holds the app’s session (#181)', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.className = '';
  });
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    ['https://diver.supabase.co', KEY],
    ['https://diver.supabase.co/', KEY],
    ['http://127.0.0.1:54399', 'sb-127-auth-token'],
  ])('is asked of the name the library keeps it by: %s', (url, key) => {
    expect(sessionKey(url)).toBe(key);
  });

  it('is told before the first paint, by the name alone', () => {
    run(sessionCheck(KEY));
    expect(signedIn()).toBe(false);
    const read = vi.spyOn(Storage.prototype, 'getItem');
    localStorage.setItem(KEY, '{}');
    run(sessionCheck(KEY));
    expect(signedIn()).toBe(true);
    expect(read).not.toHaveBeenCalled();
  });

  it.each([
    ['nobody without one', null, null],
    ['the one it names', '{"user":{"id":"u1"}}', 'u1'],
    ['somebody, when it does not say', '{"access_token":"a"}', ''],
    ['somebody, when it cannot be read', 'not JSON', ''],
  ])('is %s', (_what, kept, user) => {
    if (kept !== null) localStorage.setItem(KEY, kept);
    expect(sessionUser(KEY)).toBe(user);
  });

  it('is not when the store may not be read', () => {
    const denied = () => {
      throw new Error('denied');
    };
    vi.stubGlobal('localStorage', new Proxy({}, { has: denied, get: denied }));
    run(sessionCheck(KEY));
    expect(signedIn()).toBe(false);
    expect(sessionUser(KEY)).toBeNull();
  });
});
