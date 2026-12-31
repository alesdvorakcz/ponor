import { describe, expect, inject, it } from 'vitest';

import { textPages } from '../app/textPages';
import { CENTRES, PLACES } from './fakePlaces';
import { readPage } from './readPage';

const [website, asleep] = [inject('website'), inject('asleep')];

describe('what a search engine is told of ponor.app (#181)', () => {
  it('may read everything but the app, and is told where the sitemap is', async () => {
    const robots = await fetch(`${website}/robots.txt`);
    expect([robots.status, robots.headers.get('content-type')?.split(';')[0]]).toEqual([200, 'text/plain']);
    const said = (await robots.text()).split('\n').filter((line) => line !== '' && !line.startsWith('#'));
    expect(said).toEqual(['User-agent: *', 'Allow: /', 'Disallow: /app/', 'Sitemap: https://ponor.app/sitemap.xml']);
  });

  const sitemap = async () => {
    const answer = await fetch(`${website}/sitemap.xml`);
    const body = await answer.text();
    return { answer, body, addresses: [...body.matchAll(/<url><loc>([^<]*)<\/loc><\/url>/g)].map((match) => match[1] ?? '') };
  };

  it('has every page in the sitemap, each once', async () => {
    const { answer, body, addresses } = await sitemap();
    expect([answer.status, answer.headers.get('content-type')]).toEqual([200, 'application/xml; charset=utf-8']);
    expect(answer.headers.get('cloudflare-cdn-cache-control')).toBe('public, max-age=600, stale-if-error=86400');
    expect(body.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">')).toBe(true);
    expect(new Set(addresses).size).toBe(addresses.length);
    const sites = addresses.filter((address) => address.startsWith('https://ponor.app/site/'));
    expect(sites.map((address) => address.slice(-12)).sort()).toEqual(PLACES.map(({ end }) => end).sort());
    // Two of the five regions share an address.
    expect(addresses.filter((address) => address.includes('/region/'))).toHaveLength(4);
    expect(addresses.filter((address) => address.includes('/country/') && !address.endsWith('/centres'))).toHaveLength(7);
    // Egypt's, and Monaco's, which has no page of sites.
    expect(addresses.filter((address) => address.endsWith('/centres'))).toHaveLength(2);
    const centres = addresses.filter((address) => address.startsWith('https://ponor.app/centre/'));
    expect(centres.map((address) => address.slice(-12)).sort()).toEqual(CENTRES.map(({ end }) => end).sort());
    const pages = [textPages.about, textPages.contact.en, textPages.contact.cs, textPages.privacy.en, textPages.privacy.cs].map(({ path }) => path);
    expect(addresses).toEqual(expect.arrayContaining(['/', '/map', '/regions', '/countries', ...pages].map((path) => `https://ponor.app${path}`)));
    expect(addresses).toHaveLength(sites.length + centres.length + 4 + 7 + 2 + 4 + pages.length);
  });

  it('sends a search engine to no page that leads on or asks not to be shown', async () => {
    const { addresses } = await sitemap();
    const some = addresses.filter((address, at) => !/\/(?:site|centre)\//.test(address) || at % 9 === 0);
    const wrong = await Promise.all(
      some.map(async (address) => {
        const page = await fetch(website + new URL(address).pathname, { redirect: 'manual' });
        const html = await page.text();
        return page.status === 200 && html.includes(`<link rel="canonical" href="${address}"/>`) && !html.includes('noindex') ? null : `${address} ${page.status}`;
      }),
    );
    expect(wrong.filter(Boolean)).toEqual([]);
  });

  // A shorter list would say that the others are gone.
  it('gives no sitemap when the catalogue does not answer', async () => {
    const answer = await fetch(`${asleep}/sitemap.xml`);
    expect([answer.status, answer.headers.get('cloudflare-cdn-cache-control')]).toEqual([503, 'no-store']);
    expect(await answer.text()).not.toContain('<url');
  });
});

describe('an address from before the website (#181)', () => {
  it.each([
    ['/app', '/app/'],
    ['/app?code=a%2Bb&type=recovery', '/app/?code=a%2Bb&type=recovery'],
    ['/mail/icon.png', '/app/mail/icon.png'],
    ['/admin', '/app/admin'],
    ['/admin/research?x=1', '/app/admin/research?x=1'],
    ['/favicon.ico', '/app/favicon.ico'],
  ])('%s leads to the app: %s, and nobody keeps that', async (from, to) => {
    const answer = await fetch(website + from, { redirect: 'manual' });
    expect([answer.status, answer.headers.get('location')]).toEqual([302, to]);
    expect([answer.headers.get('cloudflare-cdn-cache-control'), answer.headers.get('cache-control')]).toEqual(['no-store', 'no-store']);
  });

  // The fonts of older mails: a mail program asks for them from its own origin.
  it('lets a mail read its fonts through it', async () => {
    const answer = await fetch(`${website}/mail/Archivo-Regular.ttf`, { redirect: 'manual' });
    expect([answer.status, answer.headers.get('access-control-allow-origin')]).toEqual([302, '*']);
    expect((await fetch(`${website}/admin`, { redirect: 'manual' })).headers.has('access-control-allow-origin')).toBe(false);
  });

  it.each(['/dives', '/settings', '/appendix', '/mailbox', '/administration', '/index.html'])('%s is an address nobody has', async (path) => {
    const page = await readPage(website + path);
    expect(page.status).toBe(404);
    expect(page.words).toContain('There is nothing at this address');
  });
});
