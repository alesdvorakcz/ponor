import { describe, expect, inject, it } from 'vitest';

import { loadsAnew } from '../app/loadAnew';
import { marksPath } from '../app/world/projection';
import { PLACES } from './fakePlaces';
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
    const drawn = (id: string) => (new RegExp(`<path id="${id}" d="([^"]*)"`).exec(world)?.[1] ?? '').split('M').length - 1;
    const dots = (confirmed: boolean) =>
      new Set(PLACES.flatMap(({ at, research }) => (at === null || (research === 'verified') !== confirmed ? [] : [marksPath([[at[1], at[0]]])]))).size;
    expect([drawn('marks-confirmed'), drawn('marks-other')]).toEqual([dots(true), dots(false)]);
    expect(dots(true)).toBeGreaterThan(20);
    expect(home.words).toContain('Confirmed Not confirmed yet Open the map');
  });

  it('has three places worth a look, each with why, between the world and the lists, and one of them leads with its picture', () => {
    expect(home.words).toMatch(/Open the map Worth a look 1918 · A\. Sailor · CC BY 2\.0 · Wikimedia Commons · made smaller and trimmed where needed A wreck Åland Wreck Åland Islands A British cargo ship[^.]*\.[^.]*\. For the animals Lucky Reef St\. Lucia Thresher sharks[^.]*\.[^.]*\. Like nowhere else Blue Cave Türkiye A crack [^.]*\.[^.]*\. Regions/);
    expect(home.links).toEqual(expect.arrayContaining(['/site/aland-wreck-42d4ef96207f', '/site/lucky-reef-08ea91775f32', '/site/blue-cave-994351fc0138']));
    expect(/<figure class="photo">[\s\S]*?<\/figure>/.exec(home.body)?.[0]).toMatch(/<a [^>]*href="\/site\/aland-wreck-42d4ef96207f"[^>]*><img src="\/photos\/aland-wreck-1a2b3c4d-plain\.webp" width="1320" height="990" alt="Picture of Åland Wreck\. A\. Sailor" loading="lazy"/);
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

  it('shows two screens of the app, each with its size and a text for whoever does not see it', async () => {
    const pictures = [...home.body.matchAll(/<img [^>]*>/g)].map(([tag]) => tag).filter((tag) => !tag.includes('/photos/'));
    expect(pictures).toHaveLength(2);
    for (const tag of pictures) {
      expect(tag).toMatch(/alt="[^"]{15,}"/);
      expect(tag).toContain('width="524"');
      expect(tag).toContain('height="904"');
      expect(tag).toContain('loading="lazy"');
      const file = await fetch(website + (/src="([^"]*)"/.exec(tag)?.[1] ?? ''));
      expect([file.status, file.headers.get('content-type')]).toEqual([200, 'image/png']);
      expect((await file.arrayBuffer()).byteLength).toBeLessThan(40_000);
    }
  });

  it.each(['/', '/regions', '/region/long-bay', '/map', '/about', '/cs/privacy', '/site/kelp-stone-001-aa0000000001'])('gives a shared link of %s a picture, by its whole address', async (path) => {
    const { html } = await readPage(website + path);
    const said = Object.fromEntries([...html.matchAll(/<meta (?:property|name)="((?:og:image|twitter)[^"]*)" content="([^"]*)"\/>/g)].map((match) => [match[1], match[2]]));
    expect(said).toEqual({
      // A site's own is not drawn for this build, and its address leads to the website's (page.test.ts).
      'og:image': expect.stringMatching(path.startsWith('/site/') ? /^https:\/\/ponor\.app\/pictures\/aa0000000001\.png$/ : /^https:\/\/ponor\.app\/assets\/share-[\w-]+\.png$/),
      'og:image:width': '1200',
      'og:image:height': '630',
      'og:image:alt': path.startsWith('/site/') ? 'Kelp Stone 001, Long Bay, Egypt, on a map' : 'Ponor: a map of dive sites, a logbook for your dives',
      'twitter:card': 'summary_large_image',
    });
    const picture = await fetch(website + new URL(said['og:image'] ?? '').pathname);
    expect([picture.status, picture.headers.get('content-type')]).toEqual([200, 'image/png']);
  });

  it('has an icon for a tab, and one for an iPhone’s home screen', async () => {
    const { html } = await readPage(website);
    const icons = [...html.matchAll(/<link rel="(icon|apple-touch-icon)"[^>]* href="([^"]*)"/g)].map((match) => [match[1], match[2] ?? '']);
    expect(icons.map(([rel]) => rel)).toEqual(['icon', 'apple-touch-icon']);
    for (const [rel, path] of icons) {
      const file = await fetch(website + path);
      const png = Buffer.from(await file.arrayBuffer());
      expect([file.headers.get('content-type'), png.readUInt32BE(16), png.readUInt32BE(20)], rel).toEqual(['image/png', ...(rel === 'icon' ? [192, 192] : [180, 180])]);
    }
  });

  // By a script in its head: of the page's own files none has come then.
  it('loads itself anew when its own first script does not come', async () => {
    for (const path of ['/', '/map', '/about', '/nobody-has-this']) expect((await readPage(website + path)).html.split('</head>')[0], path).toContain(`<script>${loadsAnew}</script>`);
  });

  it('is where the name of every page leads', async () => {
    for (const path of ['/', '/regions', '/about', '/cs/privacy', '/nobody-has-this']) {
      const mark = /<a [^>]*class="wordmark"[^>]*>/.exec((await readPage(website + path)).body)?.[0] ?? '';
      expect(mark, path).toContain('href="/"');
      // The browser opens it, and not a script of ours: should the root be the app's again, a script would
      // ask the app for a page of the website's and say that the dive sites can't be read.
      expect(mark, path).not.toContain('data-discover');
    }
  });
});
