import { describe, expect, inject, it } from 'vitest';

import { readPage } from './readPage';

const [website, asleep] = [inject('website'), inject('asleep')];
const home = await readPage(`${website}/?utm_source=x`);

describe('the front page of ponor.app (#181)', () => {
  it('is whole without JavaScript, and offered to search engines at its one address', () => {
    expect(home.status).toBe(200);
    expect(home.body.match(/<h1/g)).toHaveLength(1);
    expect(home.html).toContain('<title>Ponor · A map of dive sites, a logbook for your dives</title>');
    expect(home.html).toContain('<link rel="canonical" href="https://ponor.app/"/>');
    expect(home.html).toMatch(/<meta name="description" content="[^"]{60,200}"\/>/);
    expect(home.html).not.toContain('noindex');
    const said = [...home.html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((match) => JSON.parse(match[1] ?? '') as object);
    expect(said).toEqual([{ '@context': 'https://schema.org', '@type': 'WebSite', name: 'Ponor', url: 'https://ponor.app/' }]);
  });

  it('says how much there is, in the catalogue’s own figures', () => {
    expect(home.words).toContain('114 dive sites in 7 countries');
    expect(home.words).toMatch(/For \d+ of the sites it says what is down there/);
    expect(home.words).toContain('Been there? Keep it in Ponor.');
  });

  it('has a search of its own, and none in the header', () => {
    expect(home.body.match(/<form [^>]*action="\/search"/g)).toHaveLength(1);
    expect(home.body.slice(0, home.body.indexOf('</header>'))).not.toContain('<form');
  });

  it('draws every site on the world, which leads to the map', () => {
    const world = /<a [^>]*href="\/map"[^>]*>(?:(?!<\/a>)[\s\S])*<svg viewBox="0 0 1152 560"[\s\S]*?<\/a>/.exec(home.body)?.[0] ?? '';
    expect(world).toMatch(/<path id="marks-confirmed" d="M[^"]+"/);
    expect(world).toMatch(/<path id="marks-other" d="M[^"]+"/);
    expect(home.words).toContain('Confirmed Not confirmed yet Open the map');
  });

  it('has the regions and the countries with the most sites first, and the way to all of them', () => {
    expect(home.words).toContain('Regions Long Bay 101 Škola Lakes 4 Far Reef 2 Red Cove 1 Red-Cove 1 All 5 regions');
    expect(home.words).toMatch(/Countries Egypt 62 Sudan 41 Czechia 5 Fiji 2 Åland Islands 1 St\. Lucia 1 Türkiye 1 All 7 countries/);
    expect(home.links).toEqual(expect.arrayContaining(['/region/long-bay', '/country/egypt', '/regions', '/countries', '/map', '/about', '/app/']));
  });

  it('leads to no page that is not there, and to none that leads on', async () => {
    const inside = [...new Set(home.links)].filter((link) => link.startsWith('/') && !link.startsWith('/app'));
    const answers = await Promise.all(inside.map(async (link) => [link, (await fetch(website + link, { redirect: 'manual' })).status]));
    expect(answers.filter(([, status]) => status !== 200)).toEqual([]);
  });

  it('says so, and is not kept, when the catalogue does not answer', async () => {
    const answer = await fetch(`${asleep}/`);
    expect([answer.status, answer.headers.get('cloudflare-cdn-cache-control')]).toEqual([503, 'no-store']);
    expect(await answer.text()).toContain('The dive sites can’t be read right now');
  });

  it('is where the name of every page leads', async () => {
    for (const path of ['/', '/regions', '/about', '/cs/privacy', '/nobody-has-this']) {
      expect((await readPage(website + path)).body, path).toMatch(/<a [^>]*class="wordmark"[^>]*href="\/"/);
    }
  });
});
