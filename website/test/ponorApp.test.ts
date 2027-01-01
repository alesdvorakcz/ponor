import { fileURLToPath } from 'node:url';

import { describe, expect, inject, it } from 'vitest';
import { unstable_readConfig } from 'wrangler';

import { APP, ROOT } from '../scripts/keepApp.mjs';
import { textPages } from '../app/textPages';
import { readPage } from './readPage';

const website = inject('website');
const config = fileURLToPath(new URL('../wrangler.jsonc', import.meta.url));
const live = unstable_readConfig({ config });
const preview = unstable_readConfig({ config, env: 'preview' });

const PAGES = [textPages.about, textPages.contact.en, textPages.contact.cs, textPages.privacy.en, textPages.privacy.cs].map((page) => page.path);

/** Whether a pattern holds an address of ponor.app: a star at its end stands for anything. */
const holds = (pattern: string, address: string) => (pattern.endsWith('*') ? `ponor.app${address}`.startsWith(pattern.slice(0, -1)) : `ponor.app${address}` === pattern);
const patterns = (live.routes ?? []).map((route) => (typeof route === 'string' ? route : route.pattern));
/** Whether the website answers an address: a pattern of its own holds it, and none of those kept for the app, which are the closer ones. */
const isOurs = (address: string) => patterns.some((pattern) => holds(pattern, address)) && !APP.some((pattern) => holds(pattern, address));

describe('what of ponor.app is the website’s (#181)', () => {
  it.each([...PAGES, '/site/x-0199aa00bbcc', '/region/red-sea', '/country/egypt', '/regions', '/countries', '/map', '/search'])('%s is, with anything after it', (path) => {
    for (const address of [path, `${path}?utm_source=x`, `${path}/`]) expect(isOurs(address), address).toBe(true);
  });

  it.each(['/places.json', '/places.json?x=1', '/map.data', '/search.data?q=reef', '/region/red-sea.data'])('%s, which a page asks for, is', (address) => {
    expect(isOurs(address)).toBe(true);
  });

  it.each(['/', '/?x=1', '/_.data', '/robots.txt', '/sitemap.xml', '/nobody-has-this', '/mail/x.png', '/admin', '/favicon.ico', '/appendix'])('%s is, since it has the root', (address) => {
    expect(isOurs(address)).toBe(true);
  });

  it.each(['/app', '/app/', '/app/about', '/app/map', '/app/site/x', '/app/?code=x', '/app/sw.js'])('%s is the app’s', (address) => {
    expect(isOurs(address)).toBe(false);
  });

  // The website sends it on (`routes/toApp.ts`): no pattern without a star holds what comes after a `?`.
  it('/app?code=x comes to the website', () => {
    expect(isOurs('/app?code=x')).toBe(true);
  });

  // So that the root can be given back by taking one line away, and every page stays at its own address.
  it('has the root by one pattern, the last, and its pages without it', () => {
    expect(patterns.at(-1)).toBe(ROOT);
    const without = patterns.slice(0, -1);
    for (const path of [...PAGES, '/site/x', '/centre/x', '/region/x', '/country/x', '/country/x/centres', '/regions', '/countries', '/map', '/search', '/places.json', '/centres.json', '/assets/x.js', '/pictures/x.png']) expect(without.some((pattern) => holds(pattern, path)), path).toBe(true);
    expect(without.some((pattern) => holds(pattern, '/'))).toBe(false);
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

  // *Privacy* says how long what was searched for is kept, and an address can hold a sign-in code.
  it('keeps no log of the addresses asked for', () => {
    expect([live.observability, preview.observability]).toEqual([{ enabled: false }, { enabled: false }]);
  });

  it('has one address for its pages, and a preview has its own and none of ponor.app', () => {
    expect([live.name, live.workers_dev, live.vars]).toEqual(['ponor-website', false, {}]);
    expect([preview.name, preview.workers_dev, preview.vars, preview.routes]).toEqual(['ponor-website-preview', true, { PREVIEW: '1' }, []]);
    expect(preview.cache).toEqual(live.cache);
  });
});
