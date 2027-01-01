// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { sessionCheck, sessionKey, sessionUser } from './session';

const KEY = 'sb-diver-auth-token';
const signedIn = () => document.documentElement.classList.contains('signed-in');
/** As the page's head runs it. */
const run = (script: string) => new Function(script)();

/** The same page goes to everybody, and the style sheet says which words of it are seen. */
it.each([
  ['nobody', '', 'none', 'inline'],
  ['somebody', 'signed-in', 'inline', 'none'],
])('the style sheet shows %s the words that are theirs (#181)', (_who, name, theirs, guests) => {
  const sheet = document.head.appendChild(document.createElement('style'));
  sheet.textContent = readFileSync('app/styles.css', 'utf8');
  document.documentElement.className = name;
  const shown = (className: string) => {
    const element = document.body.appendChild(Object.assign(document.createElement('span'), { className }));
    const { display } = getComputedStyle(element);
    element.remove();
    return display;
  };
  expect([shown('signed-in-only'), shown('guest-only')].map((display) => (display === 'none' ? 'none' : 'inline'))).toEqual([theirs, guests]);
  sheet.remove();
});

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
