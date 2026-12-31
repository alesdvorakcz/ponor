import { describe, expect, inject, it } from 'vitest';

import { PLACES } from './fakePlaces';
import { readPage } from './readPage';

const website = inject('website');
const asleep = inject('asleep');

const pageAt = (path: string) => readPage(website + path);
const ask = (path: string, from = website) => fetch(from + path, { redirect: 'manual' });
const sitesIn = (links: string[]) => links.filter((link) => link.startsWith('/site/'));
const headOf = (html: string) => ({
  title: /<title>([^<]*)<\/title>/.exec(html)?.[1],
  canonical: /<link rel="canonical" href="([^"]*)"\/>/.exec(html)?.[1],
  hidden: html.includes('<meta name="robots" content="noindex"/>'),
});

const LISTS = ['/regions', '/countries', '/region/long-bay', '/country/egypt'];

describe('the lists of the website (#181)', () => {
  it.each(LISTS)('%s is whole without JavaScript, and offered to search engines at its one address', async (path) => {
    const page = await pageAt(`${path}?utm_source=x`);
    expect(page.status).toBe(200);
    expect(page.body.match(/<h1/g)).toHaveLength(1);
    expect(headOf(page.html)).toMatchObject({ canonical: `https://ponor.app${path}`, hidden: false });
    expect(page.html).toMatch(/<meta name="description" content="[^"]{40,}"\/>/);
    expect(page.words).toContain('Place data © OpenStreetMap contributors');
    const steps = [...page.html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((match) => JSON.parse(match[1] ?? '') as { '@type': string });
    expect(steps.map((one) => one['@type'])).toEqual(['BreadcrumbList']);
  });

  it.each([...LISTS, '/region/long-bay?page=2'])('%s says so, and is not kept, when the catalogue does not answer', async (path) => {
    const page = await ask(path, asleep);
    expect([page.status, page.headers.get('cloudflare-cdn-cache-control')]).toEqual([503, 'no-store']);
    expect(await page.text()).toContain('The dive sites can’t be read right now');
  });

  it('has every link of a list open without being led on', async () => {
    const lists = ['/regions', '/countries', '/region/long-bay?page=2', '/region/skola-lakes', '/region/red-cove', '/country/egypt?page=1&kind=wreck', '/country/czechia', '/country/aland-islands'];
    const links = new Set((await Promise.all(lists.map(pageAt))).flatMap((page) => page.links).filter((link) => /^\/(?:site|region|country|regions|countries)\b/.test(link)));
    expect(links.size).toBeGreaterThan(20);
    const answers = await Promise.all([...links].map(async (link) => [link, (await ask(link)).status]));
    expect(answers.filter(([, status]) => status !== 200)).toEqual([]);
  });
});

describe('all the regions and all the countries (#181)', () => {
  it('has the regions by part of the world, those nobody has placed at the end', async () => {
    const page = await pageAt('/regions');
    expect(page.words).toContain('5 regions');
    expect(page.words).toMatch(/More regions 5 regions · 109 sites/);
    expect(page.words).toMatch(/Long Bay 101 /);
    // Two regions with one address are one page, and both are named.
    expect(page.links.filter((link) => link.startsWith('/region/'))).toEqual(['/region/far-reef', '/region/long-bay', '/region/red-cove', '/region/red-cove', '/region/skola-lakes']);
    const without = PLACES.filter((place) => place.region === null).length;
    expect(page.words).toContain(`${without} sites are in none of them: look for those by their country.`);
  });

  it('has the countries by name under their letters', async () => {
    const page = await pageAt('/countries');
    expect(page.words).toContain('7 countries');
    // Åland is under A, and Monaco, which has only a dive centre, under no letter.
    expect(page.words).toMatch(/A Åland Islands 1 C Czechia 5 E Egypt 62 F Fiji 2 S St\. Lucia 1 Sudan 41 T Türkiye 1/);
    expect(page.words).toMatch(/Türkiye 1 With dive centres only Monaco 1/);
    expect(page.links.filter((link) => link.startsWith('/country/'))).toEqual(['/country/aland-islands', '/country/czechia', '/country/egypt', '/country/fiji', '/country/st-lucia', '/country/sudan', '/country/turkiye', '/country/monaco/centres']);
  });
});

describe('a region’s sites (#181)', () => {
  it('are a hundred to a page, by name', async () => {
    const [first, second] = await Promise.all([pageAt('/region/long-bay'), pageAt('/region/long-bay?page=2')]);
    expect(first.words).toContain('Long Bay 101 sites, 51 of them confirmed');
    expect(first.words).toMatch(/Egypt 60 .*Sudan 41/);
    expect(sitesIn(first.links)).toHaveLength(100);
    expect(sitesIn(first.links)[0]).toBe('/site/kelp-stone-001-aa0000000001');
    expect(first.links).toContain('/region/long-bay?page=2');
    expect(sitesIn(second.links)).toEqual(['/site/kelp-stone-101-aa0000000101']);
    expect(second.links.filter((link) => link === '/region/long-bay').length).toBeGreaterThan(0);
    expect(headOf(second.html)).toMatchObject({ canonical: 'https://ponor.app/region/long-bay?page=2', hidden: false });
    expect(headOf(second.html).title).toContain('page 2');
  });

  it('say what each one is: its kinds, its country, its mark and its depth', async () => {
    const { words } = await pageAt('/region/long-bay');
    expect(words).toContain('Kelp Stone 001 Wreck · Egypt 5–20 m');
    expect(words).toContain('Kelp Stone 002 Reef, wall · Egypt 5–21 m');
    // All of them are in one country, which stands above the list: no row says it again.
    expect((await pageAt('/region/red-cove')).words).toMatch(/Coral Garden Reef · unconfirmed Red Wall Wall to 40 m/);
    expect((await pageAt('/country/egypt')).words).toMatch(/Kelp Stone 001 Wreck · Long Bay 5–20 m/);
  });

  it('can be narrowed to a kind, which search engines are not offered', async () => {
    const page = await pageAt('/region/long-bay?kind=wreck');
    expect(sitesIn(page.links)).toHaveLength(26);
    expect(headOf(page.html)).toMatchObject({ canonical: 'https://ponor.app/region/long-bay', hidden: true });
    // The other kinds keep their figures, and *All* leads back.
    expect(page.words).toMatch(/All 101 Reef 75 Wall 75 Wreck 26/);
    expect(page.links).toEqual(expect.arrayContaining(['/region/long-bay', '/region/long-bay?kind=reef']));
    expect(page.body).toMatch(/<a [^>]*aria-current="true"[^>]*href="\/region\/long-bay\?kind=wreck"|<a [^>]*href="\/region\/long-bay\?kind=wreck"[^>]*aria-current="true"/);
  });

  it('are of every region at the address', async () => {
    const { words, links } = await pageAt('/region/red-cove');
    expect(words).toContain('Red Cove 2 sites, 1 of them confirmed');
    expect(sitesIn(links)).toHaveLength(2);
  });
});

describe('a country’s sites (#181)', () => {
  it('have the confirmed ones first and the rest apart, without the word on each', async () => {
    const { words, body } = await pageAt('/country/czechia');
    expect(words).toContain('Czechia 5 sites, 3 of them confirmed');
    expect([...body.matchAll(/<h2[^>]*>([^<]*)</g)].map((match) => match[1]).slice(0, 2)).toEqual(['Confirmed', 'Not confirmed yet']);
    expect(words).toMatch(/Confirmed Closed Pond diving prohibited Lom Škola to 30 m Zátopek Not confirmed yet We have not confirmed that divers dive there\. .*Uncertain Pond/);
    expect(words).not.toContain('unconfirmed');
    expect(words).toContain('Unnamed site');
  });

  it('say so when all of them are confirmed, or none is', async () => {
    expect((await pageAt('/country/fiji')).words).toContain('Fiji 2 sites, all of them confirmed');
    expect((await pageAt('/country/fiji')).words).not.toContain('Not confirmed yet');
    expect((await pageAt('/country/aland-islands')).words).toContain('Åland Islands 1 site, confirmed');
  });
});

describe('an address of a list that is not right (#181)', () => {
  it.each([
    ['/region/Long-Bay', '/region/long-bay'],
    ['/region/long-bay/', '/region/long-bay'],
    ['/region/long-bay?page=1', '/region/long-bay'],
    ['/REGION/LONG-BAY?page=2', '/region/long-bay?page=2'],
    ['/country/Egypt/?kind=wreck', '/country/egypt?kind=wreck'],
    ['/regions/', '/regions'],
    ['/countries/', '/countries'],
  ])('%s leads to %s', async (path, right) => {
    const answer = await ask(path);
    expect([answer.status, answer.headers.get('location')]).toEqual([301, right]);
  });

  it.each([
    '/region/nowhere', '/region/', '/region', '/region/-', '/country/eg', '/country/', '/region/long-bay?page=0', '/region/long-bay?page=3', '/region/long-bay?page=x',
    '/region/long-bay?kind=nonsense', '/region/long-bay?kind=canyon', '/region/long-bay?kind=wreck&page=2', '/region/long-bay/x', '/region/%E0%A4%A',
  ])('%s is nobody’s', async (path) => {
    expect([path, (await ask(path)).status]).toEqual([path, 404]);
  });

});
