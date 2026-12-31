import { describe, expect, inject, it } from 'vitest';

import { readPage } from './readPage';

const website = inject('website');
const asleep = inject('asleep');

const search = (q: string) => readPage(`${website}/search?q=${encodeURIComponent(q)}`);
const sitesIn = (links: string[]) => links.filter((link) => link.startsWith('/site/'));
const h1 = (body: string) => /<h1[^>]*>([\s\S]*?)<\/h1>/.exec(body)?.[1];
const typed = (body: string) => /<input[^>]*name="q"[^>]*>/.exec(body)?.[0] ?? '';

describe('the search (#181)', () => {
  it('has every site by that name, what else one is called, and where each is', async () => {
    const page = await search('coral garden');
    expect(page.status).toBe(200);
    expect(h1(page.body)).toBe('2 dive sites');
    // By its own name first, then by another one.
    expect(sitesIn(page.links)).toEqual(['/site/coral-garden-bb0000000002', '/site/zatopek-cc0000000002']);
    expect(page.words).toContain('Coral Garden Reef · Red-Cove, Egypt · unconfirmed');
    expect(page.words).toContain('Zátopek Also called Coral Garden · Škola Lakes, Czechia');
    expect(typed(page.body)).toContain('value="coral garden"');
    // One field on the page, and the header has none.
    expect(page.body.match(/name="q"/g)).toHaveLength(1);
  });

  it('has a region and a country of that name before the sites', async () => {
    const red = await search('red');
    expect(h1(red.body)).toBe('2 regions and 1 dive site');
    expect(red.words).toMatch(/Red Cove Region · 1 site Red-Cove Region · 1 site Red Wall/);
    const country = await search('CZECH');
    expect(h1(country.body)).toBe('1 country');
    expect(country.words).toContain('Czechia Country · 5 sites');
    expect(country.links).toContain('/country/czechia');
  });

  it('draws the world with the places found, a dot for each kind of mark', async () => {
    const { body } = await search('coral garden');
    expect(body).toMatch(/<path id="[^"]+" d="M[\d.]+ [\d.]+h0"/);
    expect(body.match(/<path id="/g)).toHaveLength(2);
    // Nothing to draw, so no world: a country, and a site nobody knows the position of.
    for (const q of ['czech', 'bold']) expect((await search(q)).body).not.toContain('<path id="');
  });

  it('says when there are more than it shows, and how many', async () => {
    const page = await search('kelp');
    expect(sitesIn(page.links)).toHaveLength(100);
    expect(page.words).toContain('The first 100 of 101 dive sites Add a word to find fewer.');
  });

  // The server gives a hundred places in all, and dive centres, which have no page yet, among them.
  it('leaves no site out because of dive centres, nor a centre because of sites', async () => {
    const stone = await search('stone');
    expect(sitesIn(stone.links)).toHaveLength(100);
    expect(h1(stone.body)).toBe('The first 100 of 101 dive sites');
    const line = await search('line');
    expect(h1(line.body)).toBe('2 dive sites and 98 dive centres');
    expect(line.words).not.toContain('Add a word');
    expect(stone.words).toContain('Dive centres The first 100 of 101. Stone Divers 1 Egypt');
  });

  it.each([
    ['turkey', 'Türkiye Also called Turkey · Country · 1 site', '/country/turkiye'],
    ['Czech Republic', 'Czechia Also called Czech Republic · Country · 5 sites', '/country/czechia'],
    ['saint lucia', 'St. Lucia Country · 1 site', '/country/st-lucia'],
    ['st lucia', 'St. Lucia Country · 1 site', '/country/st-lucia'],
  ])('finds a country by what people call it: %s', async (q, words, path) => {
    const page = await search(q);
    expect(page.words).toContain(words);
    expect(page.links).toContain(path);
  });

  it('keeps its answers ten minutes and never longer, as Privacy says', async () => {
    for (const path of ['/search?q=coral', '/search?q=xyzzy', '/search', '/search.data?q=coral']) {
      expect([path, (await fetch(website + path)).headers.get('cloudflare-cdn-cache-control')]).toEqual([path, 'public, max-age=600']);
    }
  });

  it('is not kept when the nearest names could not be asked for', async () => {
    const answer = await fetch(`${website}/search?q=broken+nearest`);
    expect([answer.status, answer.headers.get('cloudflare-cdn-cache-control')]).toEqual([200, 'no-store']);
    expect(await answer.text()).toContain('Nothing by that name');
  });

  it('offers the nearest names when nothing is called that', async () => {
    const page = await search('zatpek');
    expect(page.status).toBe(200);
    expect(h1(page.body)).toBe('Nothing by that name');
    expect(page.words).toContain('These are the nearest.');
    expect(sitesIn(page.links)).toEqual(['/site/zatopek-cc0000000002']);
    // What the app's own search answers besides is not for a page.
    expect(page.html).not.toContain('never-to-be-seen');
  });

  it('leads to the map when there is nothing near either', async () => {
    for (const q of ['xyzzy', 'bubble hose']) {
      const page = await search(q);
      expect([q, page.status, h1(page.body)]).toEqual([q, 200, 'Nothing by that name']);
      expect(page.words).toContain('Try fewer words, or the name of the nearest town.');
      expect(sitesIn(page.links)).toEqual([]);
      expect(page.links).toContain('/map');
    }
  });

  it('leads to the map and the lists before anything is typed', async () => {
    for (const path of ['/search', '/search?q=', '/search?q=%20%20', '/search?x=1', `/search?q=${encodeURIComponent('\u0301')}`]) {
      const page = await readPage(website + path);
      expect([path, page.status]).toEqual([path, 200]);
      expect(page.links).toEqual(expect.arrayContaining(['/map', '/regions', '/countries']));
      expect(sitesIn(page.links)).toEqual([]);
    }
  });

  it.each(['%', "'", '"', '\\', '<script>alert(1)</script>', '</title><b>', 'Голубая дыра', '🐠', 'a'.repeat(100_0), '100% <b>bold</b>', '${x}', '-', '\u0000'])('stands whatever is typed: %j', async (q) => {
    const page = await search(q);
    expect(page.status).toBe(200);
    expect(page.body.match(/<h1/g)).toHaveLength(1);
    expect(page.body).not.toContain('<script>alert');
    expect(page.html).not.toMatch(/<b>/);
  });

  it('does not cut an emoji in two', async () => {
    const page = await search(`${'b'.repeat(99)}🐠🐠`);
    expect(page.status).toBe(200);
    expect(typed(page.body)).toContain(`value="${'b'.repeat(99)}🐠"`);
  });

  it('cuts what is typed where the server cuts it', async () => {
    expect(typed((await search('b'.repeat(500))).body)).toContain(`value="${'b'.repeat(100)}"`);
  });

  it('is never offered to search engines', async () => {
    for (const path of ['/search', '/search?q=coral', '/search?q=xyzzy']) expect((await readPage(website + path)).html).toContain('<meta name="robots" content="noindex"/>');
    expect((await search('coral garden')).html).toContain('<title>coral garden: 2 dive sites · Ponor</title>');
  });

  it('has one address, and says when the catalogue does not answer', async () => {
    const other = await fetch(`${website}/search/?q=coral`, { redirect: 'manual' });
    expect([other.status, other.headers.get('location')]).toEqual([301, '/search?q=coral']);
    const answer = await fetch(`${asleep}/search?q=coral`);
    expect([answer.status, answer.headers.get('cloudflare-cdn-cache-control')]).toEqual([503, 'no-store']);
    // Nothing is asked of it before anything is typed.
    expect((await fetch(`${asleep}/search`)).status).toBe(200);
  });
});
