import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, inject, it } from 'vitest';

import { readSiteAnswer } from '../app/siteAnswer';
import { sitePageView } from '../app/sitePage';
import { answers, ENDS, HOSTILE, idOf } from './fakeCatalogue';
import { readPage } from './readPage';

const website = inject('website');

const pageAt = (path: string) => readPage(website + path);
const viewOf = (end: string) => {
  const answer = readSiteAnswer(answers[end]);
  if (answer.kind !== 'site') throw new Error(`${end} is ${answer.kind}`);
  return sitePageView(answer);
};
const pathOf = (end: string) => new URL(viewOf(end).address).pathname;
/** Every string of a view that is words to be read. */
const saidIn = (value: unknown): string[] =>
  typeof value === 'string' ? [value]
  : Array.isArray(value) ? value.flatMap(saidIn)
  : typeof value === 'object' && value !== null
    ? Object.entries(value).flatMap(([key, member]) => (['address', 'path', 'url', 'file', 'source', 'shows', 'logDive', 'inApp', 'title', 'summary', 'picture', 'structured', 'headings'].includes(key) && !(key === 'title' && !('address' in value)) ? [] : saidIn(member)))
    : [];

const SITES = [ENDS.full, ENDS.rich, ENDS.prohibited, ENDS.unconfirmed, ENDS.bare, ENDS.nameless, ENDS.onlyKind, ENDS.onlyBan, ENDS.onlyUnclear, ENDS.nothing, ENDS.hostile, ENDS.damaged, ENDS.long];
const CREDIT = 'Place data © OpenStreetMap contributors and Submersion contributors, under the ODbL.';

describe('a site’s page, as it is sent (#181)', () => {
  it.each(SITES)('has every word of what there is to say: %s', async (end) => {
    const page = await pageAt(pathOf(end));
    const view = viewOf(end);
    const said = saidIn({ ...view, position: null, map: null });
    expect(said.length).toBeGreaterThan(0);
    for (const one of said) expect(page.words).toContain(one.replace(/\s+/g, ' '));
    expect(page.body.match(/<h1/g)).toHaveLength(1);
    expect(page.words).toContain(CREDIT);
  });

  it('shows the place’s own picture, the file without the app’s blurred top, and whose it is, before the words (#267)', async () => {
    const page = await pageAt(pathOf(ENDS.full));
    expect(page.body).toContain('<img src="/photos/ss-kelpstone-1a2b3c4d-plain.webp" width="1320" height="990" alt="Picture of SS Kelpstone. A. Modeller &amp; Son" loading="lazy" decoding="async"/>');
    expect(page.words).toContain('Model of the ship · 2007 · A. Modeller & Son · CC BY-SA 4.0 · Wikimedia Commons · made smaller and trimmed where needed');
    for (const link of ['https://creativecommons.org/licenses/by-sa/4.0/', 'https://commons.wikimedia.org/wiki/File:Kelpstone.jpg']) expect(page.body).toContain(`href="${link}">`);
    expect(page.body.indexOf('<figure')).toBeLessThan(page.body.indexOf('A made-up wreck.'));
    expect((await pageAt(pathOf(ENDS.bare))).body).not.toContain('<figure');
  });

  it('says of a picture in the public domain that it is, and of one whose author nobody knows that too', async () => {
    const page = await pageAt(pathOf(ENDS.rich));
    expect(page.words).toContain('Unknown author · public domain · made smaller and trimmed where needed');
    expect(page.body).toContain('<img src="/photos/old-pit-5e6f7a8b-plain.webp" width="800" height="600"');
  });

  it('draws no heading over nothing', async () => {
    const { headings } = viewOf(ENDS.full);
    const all = [...Object.values(headings), 'Near here'];
    const drawn = async (end: string) => [...(await pageAt(pathOf(end))).body.matchAll(/<h2[^>]*>([^<]*)</g)].map((match) => match[1]).filter((heading) => all.includes(heading ?? ''));
    // The order of a phone, where *The site* comes right after the description.
    expect(await drawn(ENDS.full)).toEqual(['The site', 'What to expect', 'Hazards', 'History', 'Near here', 'Sources']);
    expect(await drawn(ENDS.bare)).toEqual([]);
    expect(await drawn(ENDS.nothing)).toEqual([]);
  });

  // A quarter of the places nobody has confirmed has no source, and can be wrong all the same.
  it.each([
    ['with sources', ENDS.full, 1],
    ['with a kind and no source', ENDS.onlyKind, 1],
    ['that nobody may dive at', ENDS.onlyBan, 1],
    ['known by its position alone, which asks for what is missing', ENDS.bare, 0],
  ])('says once where to say that something is wrong: a site %s', async (_what, end, times) => {
    const { words, links } = await pageAt(pathOf(end));
    expect(words.match(/Something wrong\?/g) ?? []).toHaveLength(times);
    expect(links).toContain(`/app/site/${idOf(end)}`);
  });

  it('leads to the app’s sign-in with the page to come back to, and speaks to both who is signed in and who is not', async () => {
    const path = pathOf(ENDS.full);
    const { links, words, body } = await pageAt(`${path}?n=1`);
    const signIn = `/app/account?from=${encodeURIComponent(`${path}?n=1`)}`;
    // Before *Open the app*, and for a phone at the end of the page.
    expect(links.filter((link) => link === signIn)).toHaveLength(2);
    expect(words).toContain('Sign in Open the app Your logbook');
    expect(words).toContain('Already have a logbook? Sign in');
    // Which of the two is shown is the style sheet's, by the class the head's script sets.
    expect(body).toContain('<span class="guest-only">Open the app</span><span class="signed-in-only">Your logbook</span>');
    expect(body).toMatch(/<section class="band on-dark guest-only"/);
    // The room of the line about their own dives, which comes later.
    expect(body).toContain('<p class="panel-dived signed-in-only"></p>');
  });

  it('shows its own picture when somebody shares its link, and the website’s where it has none', async () => {
    const { html } = await pageAt(pathOf(ENDS.full));
    const told = (property: string, of: string) => new RegExp(`<meta property="${property}" content="([^"]*)"`).exec(of)?.[1];
    expect(told('og:image', html)).toBe(`https://ponor.app/pictures/${ENDS.full}.png`);
    expect(told('og:image:alt', html)).toMatch(/^SS Kelpstone, .*, on a map$/);
    const website = told('og:image', (await pageAt('/regions')).html)!;
    expect(website).toMatch(/^https:\/\/ponor\.app\/assets\/share-/);
    // None is drawn for this build. Messages follow a redirect to a picture.
    const answer = await fetch(`${inject('website')}/pictures/${ENDS.full}.png`, { redirect: 'manual' });
    expect([answer.status, answer.headers.get('location')]).toEqual([302, new URL(website).pathname]);
  });

  // A day is as long as an old one may be shown after a place was corrected, and Cloudflare hands them out without us.
  it('has its picture kept for a day', () => {
    const rules = readFileSync(new URL('../public/_headers', import.meta.url), 'utf8');
    expect(rules).toMatch(/^\/pictures\/\*\n {2}Cache-Control: public, max-age=86400$/m);
  });

  it('is told to a browser and a search engine by its title, a few words and one address', async () => {
    const { html } = await pageAt(`${pathOf(ENDS.full)}?utm_source=x`);
    const view = viewOf(ENDS.full);
    expect(html).toContain(`<title>${view.title}</title>`);
    expect(html).toContain(`<meta name="description" content="${view.summary}"/>`);
    expect(html).toContain(`<meta property="og:title" content="${view.title}"/>`);
    expect(html).toContain(`<meta property="og:description" content="${view.summary}"/>`);
    expect(html).toContain(`<link rel="canonical" href="${view.address}"/>`);
    const structured = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((match) => JSON.parse(match[1] ?? '') as unknown);
    expect(structured).toEqual(view.structured);
  });

  it('keeps a script in a description out of what it tells search engines too', async () => {
    const { html } = await pageAt(pathOf(ENDS.hostile));
    expect(html).not.toContain(HOSTILE);
    const place = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)][1]?.[1] ?? '';
    expect((JSON.parse(place) as { description: string }).description).toBe(HOSTILE);
  });

  it('leads from every small number to the source it names', async () => {
    const { body, links } = await pageAt(pathOf(ENDS.full));
    const numbers = links.filter((link) => link.startsWith('#source-'));
    expect(new Set(numbers)).toEqual(new Set(['#source-1', '#source-2', '#source-3']));
    for (const link of new Set(numbers)) expect(body).toContain(`id="${link.slice(1)}"`);
  });

  it('leads to the lists, the places near it, the app and the sources', async () => {
    const view = viewOf(ENDS.full);
    const { links } = await pageAt(pathOf(ENDS.full));
    for (const link of [...view.crumbs.map((crumb) => crumb.path), ...view.near.map((place) => place.path), view.logDive, view.inApp, 'https://example.com/book-1', '/about', '/support', '/privacy', '/app/']) {
      expect(links).toContain(link);
    }
  });

  it('has no link that is a script', async () => {
    for (const end of SITES) {
      for (const link of (await pageAt(pathOf(end))).links) expect(link).toMatch(/^(?:\/(?!\/)|#|https:\/\/)/);
    }
  });

  it('says that nothing more is known, and where to add it', async () => {
    const page = await pageAt(pathOf(ENDS.bare));
    expect(page.words).toContain('We only know its name and where it is. If you have dived here, you can add what you know in the app');
    for (const end of [ENDS.nothing, ENDS.onlyKind, ENDS.onlyBan]) expect((await pageAt(pathOf(end))).words).not.toContain('We only know');
  });

  it('does not offer a dive at a prohibited place', async () => {
    expect((await pageAt(pathOf(ENDS.prohibited))).words).not.toContain('Log a dive here');
    expect((await pageAt(pathOf(ENDS.unconfirmed))).words).toContain('Log a dive here');
  });

  it('mentions Ponor once, at the end', async () => {
    const { words } = await pageAt(pathOf(ENDS.full));
    expect(words.split('Been there? Keep it in Ponor.')).toHaveLength(2);
    expect(words).not.toContain('for your phone');
  });
});

describe('the pages that are not a place (#181, strip 2)', () => {
  it('says that a place was taken down, and leads to the others', async () => {
    const page = await pageAt(`/site/x-${ENDS.gone}`);
    expect(page.words).toContain('This place is no longer here');
    expect(page.words).toContain('We took it down. The map shows every place we still have.');
    expect(page.links).toContain('/map');
    expect(page.words).toContain(CREDIT);
    expect(page.html).toContain('<title>This place is no longer here</title>');
  });

  it.each(['/nothing', '/site/ss-kelpstone', `/site/anything-${ENDS.nobody}`])('says that nothing is at %s, and leads to the places', async (path) => {
    const page = await pageAt(path);
    expect(page.words).toContain('There is nothing at this address');
    expect(page.words).toContain('The link may be old, or a letter in it may be missing. The map shows every place we know.');
    expect(page.body).toMatch(/<a class="button-outline" href="\/map"[^>]*>Find a dive site<\/a>/);
    expect(page.body.match(/<h1/g)).toHaveLength(1);
    expect(page.words).toContain(CREDIT);
    expect(page.html.match(/<title>[^<]*<\/title>/g)).toEqual(['<title>There is nothing at this address</title>']);
  });

  it('says that the catalogue does not answer, and tries again at the same address', async () => {
    const page = await pageAt(`/site/x-${ENDS.broken}`);
    expect(page.words).toContain('The dive sites can’t be read right now');
    expect(page.words).toContain('The trouble is on our side. Try again in a minute. Your logbook in the app works without us.');
    expect(page.links).toContain(`/site/x-${ENDS.broken}`);
    expect(page.words).toContain(CREDIT);
  });

  it('says the same when something of ours breaks, and nothing to a developer', async () => {
    // There is nothing to send to a site's page, which React Router takes for a fault of the website.
    const answer = await fetch(`${website}/site/x-${ENDS.full}`, { method: 'POST' });
    const html = await answer.text();
    expect(answer.status).toBe(405);
    expect(html).toContain('The dive sites can’t be read right now');
    expect(html).not.toContain('Hey developer');
  });
});

describe('what a visitor downloads (#181)', () => {
  it('is not all the words of the app', () => {
    const folder = fileURLToPath(new URL('../build/client/assets/', import.meta.url));
    const scripts = readdirSync(folder).filter((name) => name.endsWith('.js'));
    expect(scripts.length).toBeGreaterThan(0);
    for (const name of scripts) expect(readFileSync(folder + name, 'utf8')).not.toContain('Check with a local centre');
  });
});

describe('what the Worker reads at each start (#181)', () => {
  it('is not the map, which only a browser draws', () => {
    const folder = fileURLToPath(new URL('../build/server/', import.meta.url));
    const scripts = readdirSync(folder, { recursive: true, encoding: 'utf8' }).filter((name) => name.endsWith('.js'));
    expect(scripts.length).toBeGreaterThan(0);
    for (const name of scripts) expect(readFileSync(folder + name, 'utf8')).not.toContain('maplibregl');
  });
});
