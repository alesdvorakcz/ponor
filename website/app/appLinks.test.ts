import { existsSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { appLinks } from './appLinks';

const id = '0199aa00-1111-7222-8333-0199aa00bbcc';

describe('the links into the app (#181)', () => {
  it('are the app’s own addresses under /app', () => {
    expect(appLinks.home).toBe('/app/');
    expect(appLinks.site(id)).toBe(`/app/site/${id}`);
    expect(appLinks.logDive(id)).toBe(`/app/dive/new?site=${id}`);
  });

  it('lead to pages the app has', () => {
    const page = (file: string) => existsSync(new URL(`../../src/app/${file}`, import.meta.url));
    expect(page('site/[id].tsx')).toBe(true);
    expect(page('dive/new.tsx')).toBe(true);
  });
});
