import { describe, expect, it } from 'vitest';

import { answers, ENDS, idOf, LONG_NAME } from '../test/fakeCatalogue';
import { readSiteAnswer } from './siteAnswer';
import { sitePageView, type SitePageView } from './sitePage';

function viewOf(end: string): SitePageView {
  const answer = readSiteAnswer(answers[end]);
  if (answer.kind !== 'site') throw new Error(`${end} is ${answer.kind}`);
  return sitePageView(answer);
}
/** The rows of *The site* as `label: value` and what stands under each. */
const rows = (view: SitePageView) => view.facts.map((fact) => [`${fact.label}: ${fact.value}`, ...fact.under]);

const UNCONFIRMED = {
  title: 'Unconfirmed place',
  text: "We couldn't confirm that divers dive at this exact spot. Check with a local centre before you go.",
  sources: [],
};

describe('what a site’s page says (#181, board b181)', () => {
  it('says everything there is about a site, as strips 1 and 2 word it', () => {
    const view = viewOf(ENDS.full);
    expect(view.crumbs).toEqual([
      { text: 'Dive sites', path: '/map' },
      { text: 'Long Bay', path: '/region/long-bay' },
      { text: 'Egypt', path: '/country/egypt' },
    ]);
    expect(view.name).toBe('SS Kelpstone');
    expect(view.depth).toEqual({ lead: null, figure: '17–30 m' });
    expect(view.lines).toEqual(['Wreck, sunk 1941 · by boat', 'strong current · experienced']);
    expect(view.map?.marks.features.map(({ properties }) => properties.kind)).toEqual(['here', 'confirmed', 'confirmed', 'other']);
    expect(view.notices).toEqual([{ title: 'Grave or memorial', text: 'A made-up grave.', sources: [1, 3] }]);
    expect(view.logDive).toBe(`/app/dive/new?site=${idOf(ENDS.full)}`);
    expect(view.onlyPlace).toBe(false);
    expect(view.description).toEqual({ text: 'A made-up wreck.', sources: [1, 2] });
    // 9 is a source the document does not have, so no number leads to it.
    expect(view.highlights).toEqual([{ text: 'A made-up locomotive', sources: [1, 3] }, { text: 'A made-up propeller', sources: [3] }]);
    expect(view.hazards).toEqual([{ text: 'A made-up current', sources: [2] }]);
    expect(view.history).toEqual({ text: 'It was built in a story.', sources: [1, 3] });
    expect(rows(view)).toEqual([
      ['Depth: 17–30 m', 'sources give 17 m … 30–32 m'],
      ['Current: Strong'],
      ['Entry: Boat'],
      ['Water: Ocean'],
      ['Suitable for: Experienced', 'Example says it is for experts.'],
      ['Sunk: 1941'],
      ['Position: 27.8141, 33.9200'],
    ]);
    expect(view.factSources).toEqual([1, 2, 3]);
    expect(view.near).toEqual([
      { path: `/site/skola-${ENDS.bare}`, name: 'Škola', about: 'Reef, wall', depth: '5–18.5 m', end: '5.7 km' },
      { path: `/site/made-up-pier-${ENDS.prohibited}`, name: 'Made-up Pier', about: 'diving prohibited', depth: 'to 15 m', end: '18 km' },
      { path: `/site/${ENDS.nameless}`, name: 'Unnamed site', about: 'unconfirmed', depth: null, end: null },
    ]);
    expect(view.sources).toEqual([
      { n: 1, title: 'A made-up book 1', url: 'https://example.com/book-1', about: 'Example · read 1 Dec 2026' },
      { n: 2, title: 'Example', url: 'https://example.com/book-2', about: 'read 1 Dec 2026' },
      { n: 3, title: 'A made-up book 3', url: null, about: 'Example · read 1 Dec 2026' },
    ]);
    expect(view.researched).toBe('Researched 1 Dec 2026 from 3 sources.');
    expect(view.inApp).toBe(`/app/site/${idOf(ENDS.full)}`);
    expect(view.headings).toEqual({ highlights: 'What to expect', hazards: 'Hazards', facts: 'The site', history: 'History', sources: 'Sources' });
  });

  it('has a row for everything the app has one for', () => {
    const view = viewOf(ENDS.rich);
    // It is the barge in the quarry that sank, and its row says so.
    expect(view.lines).toEqual(['Wall, swim-through · from shore or by boat', 'no current · Open Water']);
    expect(rows(view)).toEqual([
      ['Depth: 3–40 m'],
      ['Visibility: 5–10 m', 'sources give 5–12 m'],
      ['Water temperature: 4–22 °C'],
      ['Current: None'],
      ['Best months: June, July, August'],
      ['Entry: Shore, boat'],
      ['Water: Quarry'],
      ['Salinity: Fresh'],
      ['Altitude: 313 m'],
      ['Suitable for: Open Water'],
      ['Wreck: The Barge · sunk 1972'],
      ['Other names: Stone Gate · Old Pit'],
      ['Position: 50.1000, 14.2000'],
    ]);
    expect(view.crumbs.map((crumb) => crumb.text)).toEqual(['Dive sites', 'Czechia']);
    expect(view.researched).toBe('Researched 1 Dec 2026 from 1 source.');
  });

  it('does not invite anyone to a prohibited place', () => {
    const view = viewOf(ENDS.prohibited);
    expect(view.logDive).toBeNull();
    expect(view.notices).toEqual([{ title: 'Diving prohibited', text: 'A made-up ban.', sources: [1] }]);
    expect(view.depth).toEqual({ lead: 'to', figure: '15 m' });
    expect(view.lines).toEqual(['Wreck, sunk 1981 · from shore']);
    expect(rows(view)).toEqual([['Depth: to 15 m'], ['Entry: Shore'], ['Sunk: 1981'], ['Position: 28.9000, -13.5000']]);
    expect(view.researched).toBeNull();
  });

  it('says that a place is not confirmed, and still offers a dive there', () => {
    const view = viewOf(ENDS.unconfirmed);
    expect(view.notices).toEqual([UNCONFIRMED]);
    expect(view.lines).toEqual(['Drift, reef, wall · from shore', 'Open Water']);
    expect(view.logDive).not.toBeNull();
  });

  it('says it knows only the name and the position, once', () => {
    const view = viewOf(ENDS.bare);
    expect(view.onlyPlace).toBe(true);
    expect(view.lines).toEqual(['27.8200, 33.9200']);
    expect(view).toMatchObject({ depth: null, notices: [], description: null, facts: [], factSources: [], history: null, near: [], sources: [] });
  });

  it('does not say it knows only the name and the position when it knows what the place is', () => {
    const view = viewOf(ENDS.onlyKind);
    expect(view.lines).toEqual(['Wreck']);
    expect(view.onlyPlace).toBe(false);
    // The panel says the kind, so the position is said here.
    expect(rows(view)).toEqual([['Position: 27.8200, 33.9200']]);
  });

  it('does not say it knows only the name and the position under a ban', () => {
    const view = viewOf(ENDS.onlyBan);
    expect(view.notices.map((notice) => notice.title)).toEqual(['Diving prohibited']);
    expect(view).toMatchObject({ onlyPlace: false, lines: ['27.8200, 33.9200'], facts: [] });
  });

  it('still says it of a place that is not confirmed, which tells nothing more about it', () => {
    expect(viewOf(ENDS.onlyUnclear)).toMatchObject({ onlyPlace: true, notices: [UNCONFIRMED], lines: ['27.8200, 33.9200'], facts: [] });
  });

  it('counts what the kind rests on among the sources of *The site*, as the app does', () => {
    const answer = structuredClone(answers[ENDS.prohibited]) as { details: object };
    Object.assign(answer.details, { field_sources: { max_depth_m: [1], site_types: [2] }, sources: [{ n: 1, title: 'One' }, { n: 2, title: 'Two' }] });
    const read = readSiteAnswer(answer);
    if (read.kind !== 'site') throw new Error(read.kind);
    expect(sitePageView(read).factSources).toEqual([1, 2]);
    // Of a site whose kind is not told, nothing is.
    expect(sitePageView({ ...read, site: { ...read.site, siteTypes: [] } }).factSources).toEqual([1]);
  });

  it('has no empty row for a site that says nothing at all', () => {
    expect(viewOf(ENDS.nothing)).toMatchObject({
      name: 'Unnamed site', crumbs: [{ text: 'Dive sites', path: '/map' }], depth: null, lines: [], notices: [], onlyPlace: false,
      description: null, highlights: [], hazards: [], facts: [], factSources: [], history: null, near: [], sources: [], researched: null, position: null,
    });
    // Without a name the sentence about "its name and where it is" would not be true.
    expect(viewOf(ENDS.nameless)).toMatchObject({ onlyPlace: false, lines: ['22.2545, 38.9527'], facts: [] });
  });

  it('stands on a damaged document, and a script is no link', () => {
    const view = viewOf(ENDS.damaged);
    expect(view.description).toEqual({ text: 'It still stands.', sources: [] });
    expect(view.hazards).toEqual([{ text: 'A made-up hazard', sources: [] }]);
    expect(view).toMatchObject({ highlights: [], history: null, notices: [], near: [], position: null });
    expect(view.lines).toEqual(['mermaids']);
    expect(rows(view)).toEqual([['Suitable for: Mermaids']]);
    expect(view.sources).toEqual([
      { n: 1, title: 'A made-up book 1', url: null, about: 'Example · read 1 Dec 2026' },
      { n: 4, title: 'A made-up book 4', url: null, about: 'Example · read 1 Dec 2026' },
    ]);
  });
});

describe('what a site’s page says outside itself (#181, strip 7)', () => {
  it.each([
    [ENDS.full, 'SS Kelpstone, Long Bay, Egypt: wreck dive, 17–30 m', 'A made-up wreck.'],
    [ENDS.rich, 'Made-up Quarry, Czechia: wall dive, 3–40 m', 'A made-up quarry.'],
    [ENDS.prohibited, 'Made-up Pier, Spain: wreck dive, to 15 m', 'Dive site in Spain, at 28.9000, -13.5000.'],
    [ENDS.bare, 'Škola: dive site', 'Dive site at 27.8200, 33.9200.'],
    [ENDS.nothing, 'Unnamed site: dive site', 'Dive site.'],
  ])('%s: %s', (end, title, summary) => {
    expect(viewOf(end)).toMatchObject({ title, summary });
  });

  it('says where a place without a text is', () => {
    const answer = readSiteAnswer(answers[ENDS.full]);
    if (answer.kind !== 'site') throw new Error('not a site');
    expect(sitePageView({ ...answer, site: { ...answer.site, description: null } }).summary).toBe('Dive site in Long Bay, Egypt, at 27.8141, 33.9200.');
  });

  it('cuts a long text at a word, 155 characters in', () => {
    const answer = readSiteAnswer(answers[ENDS.full]);
    if (answer.kind !== 'site') throw new Error('not a site');
    const summaryOf = (description: string) => sitePageView({ ...answer, site: { ...answer.site, description } }).summary;
    expect(summaryOf('x'.repeat(155))).toBe('x'.repeat(155));
    // The comma before the cut goes too.
    expect(summaryOf(`${'word '.repeat(30)}reef, wreck and more`)).toBe(`${'word '.repeat(30)}reef…`);
    expect(summaryOf('x'.repeat(200))).toBe(`${'x'.repeat(155)}…`);
    expect(summaryOf('First line.\n\nSecond.')).toBe('First line. Second.');
  });

  it('is told to search engines as a place with its position, and the way to it', () => {
    const [way, place] = viewOf(ENDS.full).structured;
    expect(way).toEqual({
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Dive sites', item: 'https://ponor.app/map' },
        { '@type': 'ListItem', position: 2, name: 'Long Bay', item: 'https://ponor.app/region/long-bay' },
        { '@type': 'ListItem', position: 3, name: 'Egypt', item: 'https://ponor.app/country/egypt' },
        { '@type': 'ListItem', position: 4, name: 'SS Kelpstone', item: `https://ponor.app/site/ss-kelpstone-${ENDS.full}` },
      ],
    });
    expect(place).toEqual({
      '@context': 'https://schema.org',
      '@type': 'Place',
      name: 'SS Kelpstone',
      url: `https://ponor.app/site/ss-kelpstone-${ENDS.full}`,
      description: 'A made-up wreck.',
      // Shown away from the page, so whose it is goes with it.
      image: {
        '@type': 'ImageObject',
        contentUrl: 'https://ponor.app/photos/ss-kelpstone-1a2b3c4d-plain.webp',
        creditText: 'Model of the ship · 2007 · A. Modeller & Son · CC BY-SA 4.0',
        license: 'https://creativecommons.org/licenses/by-sa/4.0/',
        acquireLicensePage: 'https://commons.wikimedia.org/wiki/File:Kelpstone.jpg',
      },
      geo: { '@type': 'GeoCoordinates', latitude: 27.814092, longitude: 33.9200482 },
      address: { '@type': 'PostalAddress', addressCountry: 'EG' },
    });
    expect(viewOf(ENDS.nothing).structured[1]).toEqual({
      '@context': 'https://schema.org', '@type': 'Place', name: 'Unnamed site', url: `https://ponor.app/site/${ENDS.nothing}`,
    });
  });

  it('is at the one right address, however long the name', () => {
    expect(viewOf(ENDS.long).address).toBe(`https://ponor.app/site/${LONG_NAME.toLowerCase().slice(0, 80)}-${ENDS.long}`);
  });
});

describe('a site’s picture for a shared link (#181)', () => {
  const pictureOf = (name: string) => {
    const answer = readSiteAnswer(answers[ENDS.full]);
    if (answer.kind !== 'site') throw new Error(answer.kind);
    return sitePageView({ ...answer, site: { ...answer.site, name } }).picture;
  };

  it('is its own, and says what is on it', () => {
    expect(viewOf(ENDS.full).picture).toEqual({ path: `/pictures/${ENDS.full}.png`, shows: 'SS Kelpstone, Long Bay, Egypt, on a map' });
    expect(pictureOf('Šumná – “Ørn” № 1')).not.toBeNull();
  });

  it('is the website’s for a name in letters that Ponor’s typeface does not have', () => {
    for (const name of ['イナンビシ', 'Вагон', 'Long beach ⛱️']) expect(pictureOf(name), name).toBeNull();
  });
});
