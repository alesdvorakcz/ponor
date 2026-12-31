import { fileURLToPath } from 'node:url';

import { describe, expect, inject, it } from 'vitest';
import { unstable_readConfig } from 'wrangler';

import { textPages } from '../app/textPages';
import { readPage } from './readPage';

const website = inject('website');
const config = fileURLToPath(new URL('../wrangler.jsonc', import.meta.url));
const live = unstable_readConfig({ config });
const preview = unstable_readConfig({ config, env: 'preview' });

const PAGES = [textPages.about, textPages.contact.en, textPages.contact.cs, textPages.privacy.en, textPages.privacy.cs].map((page) => page.path);

/** Whether an address of ponor.app is the website's: a star at the end of a pattern stands for anything. */
const isOurs = (address: string) =>
  (live.routes ?? []).some((route) => {
    const pattern = typeof route === 'string' ? route : route.pattern;
    const whole = `ponor.app${address}`;
    return pattern.endsWith('*') ? whole.startsWith(pattern.slice(0, -1)) : whole === pattern;
  });

describe('the part of ponor.app that is the website’s so far (#181)', () => {
  it.each([...PAGES, '/site/x-0199aa00bbcc', '/region/red-sea', '/country/egypt', '/regions', '/countries', '/map', '/search'])('%s is, with anything after it', (path) => {
    for (const address of [path, `${path}?utm_source=x`, `${path}/`]) expect(isOurs(address), address).toBe(true);
  });

  it.each(['/places.json', '/places.json?x=1', '/map.data', '/search.data?q=reef', '/region/red-sea.data'])('%s, which a page asks for, is', (address) => {
    expect(isOurs(address)).toBe(true);
  });

  it.each(['/', '/?x=1', '/app', '/app/', '/app/about', '/app/map', '/app/site/x', '/mail/x.png', '/robots.txt', '/sitemap.xml', '/admin'])('%s is still the app’s', (address) => {
    expect(isOurs(address)).toBe(false);
  });

  it.each([...PAGES, '/about-us'])('%s asks for no file and leads to no page that is not there', async (path) => {
    const { html, body } = await readPage(website + path);
    const files = [...html.matchAll(/(?:src|href)="(\/[^"]*\.[a-z0-9]+)"/g)].map((match) => match[1] ?? '');
    expect(files.length).toBeGreaterThan(3);
    for (const file of files) expect(isOurs(file), file).toBe(true);
    // React Router opens these without asking ponor.app what is there, so an address of the app's would
    // be a page that says there is nothing.
    const inside = [...body.matchAll(/<a [^>]*>/g)].map(([tag]) => tag).filter((tag) => tag.includes('data-discover'));
    expect(inside.length).toBeGreaterThan(2);
    for (const tag of inside) expect(isOurs(/href="([^"]*)"/.exec(tag)?.[1] ?? ''), tag).toBe(true);
    for (const [, form] of body.matchAll(/<form [^>]*action="([^"]*)"/g)) expect(isOurs(form ?? ''), form).toBe(true);
  });

  // Wrangler adds the routes one by one, so a deploy cut short must not leave a page without its files.
  it('gets its files before its pages', () => {
    expect(live.routes?.[0]).toBe('ponor.app/assets/*');
  });

  it('has one address for its pages, and a preview has its own and none of ponor.app', () => {
    expect([live.name, live.workers_dev, live.vars]).toEqual(['ponor-website', false, {}]);
    expect([preview.name, preview.workers_dev, preview.vars, preview.routes]).toEqual(['ponor-website-preview', true, { PREVIEW: '1' }, []]);
    expect(preview.cache).toEqual(live.cache);
  });
});
