import { existsSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { appLinks } from './appLinks';

const id = '0199aa00-1111-7222-8333-0199aa00bbcc';

describe('the links into the app (#181)', () => {
  it('are the app’s own addresses under /app', () => {
    expect(appLinks.home).toBe('/app/');
    expect(appLinks.site(id)).toBe(`/app/site/${id}`);
    expect(appLinks.logDive(id)).toBe(`/app/dive/new?site=${id}`);
    expect(appLinks.dive(id)).toBe(`/app/dive/${id}`);
  });

  it('lead to pages the app has', () => {
    const page = (file: string) => existsSync(new URL(`../../src/app/${file}`, import.meta.url));
    expect(page('site/[id].tsx')).toBe(true);
    expect(page('dive/new.tsx')).toBe(true);
    expect(page('dive/[id].tsx')).toBe(true);
    expect(page('account.tsx')).toBe(true);
  });

  it('say which page to come back to after signing in, whatever is in its address', () => {
    const back = (from: string) => new URL(appLinks.signIn(from), 'https://ponor.app').searchParams.get('from');
    expect(appLinks.signIn('/map')).toBe('/app/account?from=%2Fmap');
    for (const from of ['/search?q=blue+hole&kind=reef', '/map#8.35/27.6/34.05', '/region/čeřín?a=1&b=%26']) expect(back(from)).toBe(from);
  });
});
