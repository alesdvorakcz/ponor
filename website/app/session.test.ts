// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { holdsSession, sessionCheck, sessionKey } from './session';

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
    expect(holdsSession(KEY)).toBe(true);
    expect(read).not.toHaveBeenCalled();
  });

  it('is not when the store may not be read', () => {
    vi.stubGlobal('localStorage', new Proxy({}, { has: () => { throw new Error('denied'); } }));
    run(sessionCheck(KEY));
    expect(signedIn()).toBe(false);
    expect(holdsSession(KEY)).toBe(false);
  });
});
