import { describe, expect, inject, it } from 'vitest';

import { CENTRE_ENDS } from './fakeCentres';
import { readPage } from './readPage';

const [website, asleep] = [inject('website'), inject('asleep')];
const ask = (path: string, from = website) => fetch(from + path, { redirect: 'manual' });
const FULL = `/centre/kelp-divers-${CENTRE_ENDS.full}`;

describe('a dive centre’s page (#181)', () => {
  it('is whole without JavaScript, and offered to search engines at its one address', async () => {
    const page = await readPage(`${website}${FULL}?utm_source=x`);
    expect(page.status).toBe(200);
    expect(page.body.match(/<h1/g)).toHaveLength(1);
    expect(page.html).toContain(`<link rel="canonical" href="https://ponor.app${FULL}"/>`);
    expect(page.html).toContain('<title>Kelp Divers, Egypt: dive centre</title>');
    expect(page.html).not.toContain('noindex');
    expect(page.words).toMatch(/Dive centres Egypt Kelp Divers Dive centre · PADI 1 Made Up Street Open its website/);
    expect(page.words).toContain('Where it goes 2 dive sites, from the centre’s own website or confirmed by us. Kelp Stone 001 Wreck 5–20 m 280 m');
    expect(page.words).not.toContain('Dive sites near it');
    const said = [...page.html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((match) => (JSON.parse(match[1] ?? '') as { '@type': string })['@type']);
    expect(said).toEqual(['BreadcrumbList', 'SportsActivityLocation']);
  });

  it('gives its own website no word for a search engine, and no way back into the page', async () => {
    const { body } = await readPage(website + FULL);
    const links = [...body.matchAll(/<a [^>]*href="https:\/\/kelp\.example\/"[^>]*>/g)].map(([link]) => link);
    expect(links).toHaveLength(2);
    expect(body).toContain('href="tel:+201220000000"');
    for (const link of links) expect(link).toContain('rel="nofollow noopener"');
  });

  it('says that only its place is known, and shows what is near', async () => {
    const page = await readPage(`${website}/centre/bare-divers-${CENTRE_ENDS.bare}`);
    expect(page.words).toContain('All we know of this centre is where it is. If you know more, suggest it in the app');
    expect(page.words).toContain('Dive sites near it Kelp Stone 002');
    expect(page.words).not.toContain('Where it goes');
  });

  it('is led to from every other spelling, and from one that was merged into it', async () => {
    for (const path of [`/centre/${CENTRE_ENDS.full}`, `/centre/wrong-${CENTRE_ENDS.full}`, `/centre/old-divers-${CENTRE_ENDS.merged}`]) {
      const answer = await ask(path);
      expect([path, answer.status, answer.headers.get('location')]).toEqual([path, 301, FULL]);
    }
  });

  it('is gone, nobody’s or not to be read, each with its own words', async () => {
    const [gone, nobody, noEnd, away] = await Promise.all([ask(`/centre/x-${CENTRE_ENDS.gone}`), ask('/centre/x-0000000009a9'), ask('/centre/x'), ask(FULL, asleep)]);
    expect([gone.status, nobody.status, noEnd.status, away.status]).toEqual([410, 404, 404, 503]);
    expect(away.headers.get('cloudflare-cdn-cache-control')).toBe('no-store');
  });
});

describe('a country’s dive centres (#181)', () => {
  it('stand on a page of their own, one press from its sites', async () => {
    const [sites, centres] = await Promise.all([readPage(`${website}/country/egypt`), readPage(`${website}/country/egypt/centres`)]);
    expect(sites.links).toContain('/country/egypt/centres');
    expect(centres.links).toContain('/country/egypt');
    expect(centres.html).toContain('<link rel="canonical" href="https://ponor.app/country/egypt/centres"/>');
    expect(centres.words).toMatch(/Egypt Dive sites 6\d Dive centres 20\d/);
    expect(centres.words).toContain('Bubble House Courses, air');
    expect((await ask('/country/egypt/centres?page=9')).status).toBe(404);
    expect((await ask('/country/nowhere/centres')).status).toBe(404);
    expect((await ask('/country/czechia/centres')).status).toBe(404);
    expect((await ask('/country/Egypt/centres?page=1')).headers.get('location')).toBe('/country/egypt/centres');
  });

  it('are found in a country without one dive site, from the list of countries', async () => {
    const [countries, monaco, without] = await Promise.all([readPage(`${website}/countries`), readPage(`${website}/country/monaco/centres`), ask('/country/monaco')]);
    expect(countries.words).toContain('With dive centres only Monaco 1');
    expect(countries.links).toContain('/country/monaco/centres');
    expect(monaco.words).toContain('Monaco Divers');
    expect(monaco.links).not.toContain('/country/monaco');
    expect([without.status, without.headers.get('location')]).toEqual([302, '/country/monaco/centres']);
  });

  it('are not offered where a country has none', async () => {
    expect((await readPage(`${website}/country/czechia`)).words).not.toContain('Dive centres');
  });
});

describe('dive centres elsewhere (#181)', () => {
  it('stand on a site’s page when they go there', async () => {
    const page = await readPage(`${website}/site/ss-kelpstone-0000000000a1`);
    expect(page.words).toMatch(/Dive centres that go here The nearest 2 of 12\. Kelp Divers PADI · Courses 280 m Bare Divers Near here/);
    expect((await readPage(`${website}/site/skola-0000000000b1`)).words).not.toContain('Dive centres that go here');
  });

  it('are found by name, after the sites', async () => {
    const page = await readPage(`${website}/search?q=bubble`);
    expect(page.words).toMatch(/1 dive centre Dive centres Bubble House Egypt · Courses, air/);
    expect(page.words).not.toContain('Nothing by that name');
  });

  it('are found by their country, also one without a dive site', async () => {
    const page = await readPage(`${website}/search?q=monaco`);
    expect(page.words).toContain('1 country and 1 dive centre Monaco Country · 1 dive centre Dive centres Monaco Divers');
    expect(page.links).toContain('/country/monaco/centres');
  });

  it('are in the sitemap, each and each country’s', async () => {
    const sitemap = await (await ask('/sitemap.xml')).text();
    expect(sitemap.split('<loc>https://ponor.app/centre/').length - 1).toBe(201);
    expect(sitemap).toContain('<loc>https://ponor.app/country/monaco/centres</loc>');
    expect(sitemap).not.toContain('<loc>https://ponor.app/country/monaco</loc>');
  });
});
