/**
 * **What a site's page says** (#181), every string of it and in the page's order, so that the
 * components only lay out. The rules and the words are the app's own (`@app/domain/sitePage`,
 * `@app/format/display`); what differs is how a page that begins with a map puts them.
 *
 * It is made by the Worker, in the loader, and the browser is handed the words: the formatters stay
 * out of what a visitor downloads, and a date cannot turn into another day in the visitor's time zone.
 */
import { foldForMatching } from '@app/domain/search';
import type { SourcedText } from '@app/domain/siteDetails';
import { sitePicture, type SitePicture } from '@app/domain/sitePictures';
import {
  creditLines,
  knownSources,
  markCards,
  sectionSources,
  type SiteRow,
  type VariantRow,
  variantsFor,
} from '@app/domain/sitePage';
import { wordsOf } from '@app/domain/words';
import {
  countryName,
  formatAltitude,
  formatAltNames,
  formatDistance,
  formatMonthsLabel,
  formatPlaceToken,
  formatSalinity,
  formatSiteCurrent,
  formatSiteRange,
  formatSourceMeta,
  formatSourceTitle,
  formatStampDate,
  formatSuitableFor,
  formatVariants,
  formatWaterBody,
  formatWreck,
  METADATA_SEPARATOR,
} from '@app/format/display';
import { pictureAuthor, pictureCredit, pictureKind, pictureLicence } from '@app/format/pictureCredit';

import { countryPath, photoPath, picturePath, placeEnd, regionPath, sitePath } from './address';
import { appLinks } from './appLinks';
import { centreLine } from './centreWords';
import { breadcrumbs } from './head';
import { t } from './i18n';
import { joined, listed, lower, orNull } from './joined';
import { siteMapData, type SiteMapData } from './map/siteMapData';
import { ORIGIN } from './origin';
import { type Depth, depthOf, depthText, named, type PlaceLine, placeLine } from './placeWords';
import type { SiteAnswer } from './siteAnswer';
import { text } from './text';

export interface Fact {
  label: string;
  value: string;
  /** Where a press on the value leads, off this website. */
  href?: string;
  /** A figure is written in the figures' own letters. */
  figure: boolean;
  /** What stands under it, smaller: the sources' other figures, or their own wording. */
  under: string[];
}

/** The place's own picture (#267) without its blurred top, which is for the app's bar, and whose it is. */
export interface PlacePhoto {
  file: string;
  width: number;
  height: number;
  top: number;
  shows: string;
  /** What it is, when it was made and by whom, in the page's order. */
  credit: string;
  licence: { text: string; url: string | null };
  /** The original. */
  source: string | null;
}

export interface SitePageView {
  /** The page's one right address, whole, and the same without the beginning. */
  address: string;
  path: string;
  /** The browser's title, and the few words under it in a search. */
  title: string;
  summary: string;
  /** What a shared link shows, and its words for whoever does not see it. */
  /** Its own for a shared link, and null for one that has the website's. */
  picture: { path: string; shows: string } | null;
  structured: object[];

  crumbs: { text: string; path: string | null }[];
  /** The app's words for the page's sections, handed over with the rest: `t` would bring the app's every
   * word to the browser (a test looks for that). */
  headings: Record<'highlights' | 'hazards' | 'facts' | 'history' | 'sources', string>;
  name: string;
  depth: Depth | null;
  lines: string[];
  notices: { title: string; text: string | null; sources: number[] }[];
  /** Where *Log a dive here* leads; null where nobody may dive. */
  logDive: string | null;
  /** The site in the app. */
  inApp: string;
  position: string | null;
  map: SiteMapData | null;

  photo: PlacePhoto | null;
  /** Nothing is known but the name and the position, and the page says so. */
  onlyPlace: boolean;
  description: SourcedText | null;
  highlights: SourcedText[];
  hazards: SourcedText[];
  facts: Fact[];
  factSources: number[];
  history: SourcedText | null;
  near: PlaceLine[];
  /** The dive centres that go there, by their own websites. */
  centres: { note: string | null; places: PlaceLine[] } | null;
  sources: { n: number; title: string | null; url: string | null; about: string | null }[];
  researched: string | null;
}

/** A picture for a search engine, which shows it away from the page: whose it is and under which licence go with it. */
const pictured = (picture: SitePicture) => ({
  '@type': 'ImageObject',
  contentUrl: `${ORIGIN}${photoPath(picture.file)}`,
  creditText: pictureCredit(picture),
  ...(picture.licenceUrl === null ? {} : { license: picture.licenceUrl }),
  ...(picture.source === null ? {} : { acquireLicensePage: picture.source }),
});

const LONGEST_SUMMARY = 155;

export const positionOf = (place: { latitude: number | null; longitude: number | null }): string | null =>
  place.latitude === null || place.longitude === null ? null : `${place.latitude.toFixed(4)}, ${place.longitude.toFixed(4)}`;

/** Ponor's typeface has Latin letters alone, so a name in others has no picture of its own (scripts/pictures/words.mjs has the last word). */
const canBeDrawn = (name: string): boolean => /^[\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]*$/u.test(name) && !/\p{Extended_Pictographic}/u.test(name);

/** An address a browser may be sent to. Research's documents are written by a script out of the web. */
export function webAddress(url: string | null): string | null {
  try {
    const read = url === null ? null : new URL(url);
    // As it was read, not as it was written: a browser reads `https:somewhere` from a page as a path of ours.
    return read !== null && ['http:', 'https:'].includes(read.protocol) ? read.href : null;
  } catch {
    return null;
  }
}

export function summaryOf(description: string): string {
  const line = description.replace(/\s+/g, ' ').trim();
  if (line.length <= LONGEST_SUMMARY) return line;
  const cut = line.slice(0, LONGEST_SUMMARY + 1);
  const words = cut.includes(' ') ? cut.slice(0, cut.lastIndexOf(' ')) : cut.slice(0, LONGEST_SUMMARY);
  return `${words.replace(/[\s,;:.–-]+$/, '')}…`;
}

export function sitePageView({ site, region, details, near, centres }: Extract<SiteAnswer, { kind: 'site' }>): SitePageView {
  const name = named(site.name);
  const path = sitePath({ end: placeEnd(site.id), name: site.name });
  const address = ORIGIN + path;
  const country = site.country === null ? null : countryName(site.country);
  const position = positionOf(site);
  const depth = depthOf(site.minDepthM, site.maxDepthM);
  const kinds = wordsOf(site.siteTypes).map((kind) => formatPlaceToken('siteTypes', kind));
  const waysIn = wordsOf(site.entry);
  const conditions = details?.conditions ?? null;
  const level = formatSuitableFor(site.suitableFor);

  const known: ReadonlySet<number> = new Set(details?.sources.map((source) => source.n));
  const withKnownSources = (said: SourcedText): SourcedText => ({ text: said.text, sources: knownSources(said.sources, known) });

  // A wreck that is called what the site is called needs no second telling.
  const wreckName = foldForMatching(site.wreckName ?? '') === foldForMatching(site.name ?? '') ? null : site.wreckName;

  // The panel on the map. The year is the site's own only when the site is the wreck.
  const sunk = site.wreckSunkYear === null || wreckName !== null ? null : t('site.sunk', { year: String(site.wreckSunkYear) });
  const wayIn = waysIn.includes('shore')
    ? text.waysIn[waysIn.includes('boat') ? 'both' : 'shore']
    : waysIn.includes('boat') ? text.waysIn.boat : null;
  const current = conditions?.current ?? null;
  const currentLine =
    current === null ? null : current === 'none' ? text.noCurrent : text.current(lower(formatSiteCurrent(current)));
  // *Open Water* is a course's name and keeps its capitals; *experienced* is a word.
  const levelLine = level === null ? null : site.suitableFor === 'open_water' ? level : lower(level);
  const lines = [
    joined([joined([orNull(listed(kinds)), kinds.length === 0 && sunk !== null ? sunk[0]!.toUpperCase() + sunk.slice(1) : sunk], ', '), wayIn], METADATA_SEPARATOR),
    joined([currentLine, levelLine], METADATA_SEPARATOR),
  ].filter((line) => line !== '');

  // The rows of *The site*. `row` is what research it rests on, for the numbers under the section.
  const variants = (row: VariantRow, shown: { min: number | null; max: number | null } | null): string[] => {
    const figures = details === null ? null : variantsFor(row, details, shown);
    return figures === null ? [] : [formatVariants(figures, row, 'metric')];
  };
  const visibility = { min: conditions?.visibilityMinM ?? null, max: conditions?.visibilityMaxM ?? null };
  const temperature = { min: conditions?.waterTempMinC ?? null, max: conditions?.waterTempMaxC ?? null };
  const depths = { min: site.minDepthM, max: site.maxDepthM };
  const wording = details?.sourceLevel?.text ?? null;
  const ways = [...waysIn].sort((a, b) => Number(b === 'shore') - Number(a === 'shore')).map((way) => formatPlaceToken('entry', way));

  const row = (from: SiteRow | null, label: string, value: string | null, figure = false, under: string[] = []) =>
    value === null || value === '' ? [] : [{ from, fact: { label, value, figure, under } satisfies Fact }];
  const all = [
    ...row('siteDepth', text.depth, depthText(depth), true, variants('siteDepth', depths)),
    ...row('visibility', t('field.visibility'), formatSiteRange(visibility.min, visibility.max, 'visibility', 'metric'), true, variants('visibility', visibility)),
    ...row('water', text.waterTemperature, formatSiteRange(temperature.min, temperature.max, 'temperature', 'metric'), true, variants('water', temperature)),
    ...row('current', t('field.current'), current === null ? null : formatSiteCurrent(current), false, variants('current', null)),
    ...row('bestMonths', t('site.bestMonths'), formatMonthsLabel(conditions?.bestMonths ?? [])),
    ...row('entry', t('field.entry'), listed(ways)),
    ...row('waterBody', t('site.water'), formatWaterBody(site.waterBody), false, variants('waterBody', null)),
    ...row(null, t('field.salinity'), formatSalinity(site.salinity)),
    ...row(null, t('field.altitude'), formatAltitude(site.altitudeM, 'metric'), true),
    ...row('suitableFor', t('field.suitableFor'), level ?? wording, false, level !== null && wording !== null ? [wording] : []),
    ...(wreckName === null
      ? row('wreck', text.sunk, site.wreckSunkYear === null ? null : String(site.wreckSunkYear), true, variants('wreck', null))
      : row('wreck', t('field.wreck'), formatWreck(wreckName, site.wreckSunkYear), false, variants('wreck', null))),
    ...row('altNames', t('field.altNames'), formatAltNames(site.altNames)),
  ];
  // With nothing else to say the panel says the position itself, and a section of that one row would say it twice.
  // A site of a known kind has the kind in the panel and no row for it: its position is said here.
  const facts = all.length === 0 && lines.length === 0 ? [] : [...all, ...row(null, t('newPlace.position'), position, true)];

  const highlights = (details?.highlights ?? []).map(withKnownSources);
  const hazards = (details?.hazards ?? []).map(withKnownSources);
  const history = details?.history ? withKnownSources(details.history) : null;
  const description = site.description?.trim()
    ? { text: site.description.trim(), sources: knownSources(details?.fieldSources.description ?? [], known) }
    : null;
  const nothingMore = [...facts, ...highlights, ...hazards, history, description].every((part) => part === null);
  const marks = markCards(site);
  // A ban or a grave is something known. *Unconfirmed* is not: it says what is missing.
  const onlyPlace = nothingMore && marks.every((mark) => mark === 'unclear') && site.name !== null && position !== null;

  const where = [
    ...(region === null ? [] : [{ text: region.name, path: regionPath(region.name) }]),
    ...(country === null || site.country === null ? [] : [{ text: country, path: countryPath(site.country) }]),
  ];
  const crumbs = [{ text: text.allSites as string, path: '/map' as string | null }, ...where];
  const area = where.map((part) => part.text).join(', ');
  const summary =
    description === null
      ? `${joined([`Dive site${area === '' ? '' : ` in ${area}`}`, position === null ? null : `at ${position}`], area === '' ? ' ' : ', ')}.`
      : summaryOf(description.text);

  const researched = creditLines({ details, source: site.source, offlineCopyAt: null }).flatMap((line) =>
    line.kind === 'researched' ? [text.researched(formatStampDate(line.at), line.count)] : [],
  )[0];

  const picture = sitePicture(site.pictures);
  return {
    address,
    path,
    title: `${joined([name, orNull(area)], ', ')}: ${joined([kinds[0] === undefined ? text.diveSite : `${lower(kinds[0])} dive`, depthText(depth)], ', ')}`,
    summary,
    picture: canBeDrawn(name) ? { path: picturePath(placeEnd(site.id)), shows: text.sharedSite(joined([name, orNull(area)], ', ')) } : null,
    structured: [
      breadcrumbs(crumbs, { text: name, address }),
      {
        '@context': 'https://schema.org',
        '@type': 'Place',
        name,
        url: address,
        ...(description === null ? {} : { description: description.text }),
        ...(picture === null ? {} : { image: pictured(picture) }),
        ...(position === null ? {} : { geo: { '@type': 'GeoCoordinates', latitude: site.latitude, longitude: site.longitude } }),
        ...(country === null ? {} : { address: { '@type': 'PostalAddress', addressCountry: site.country } }),
      },
    ],

    crumbs,
    headings: {
      highlights: t('site.expect'),
      hazards: t('site.hazards'),
      facts: t('site.facts'),
      history: t('site.history'),
      sources: t('site.sources'),
    },
    name,
    depth,
    lines: lines.length === 0 && position !== null ? [position] : lines,
    notices: marks.map((mark) => {
      const said = mark === 'unclear' ? { text: t('site.mark.unclearText'), sources: [] } : (details?.noticeText ?? null);
      return { title: t(`site.mark.${mark}`), ...(said === null ? { text: null, sources: [] } : withKnownSources(said)) };
    }),
    logDive: site.notice === 'prohibited' ? null : appLinks.logDive(site.id),
    inApp: appLinks.site(site.id),
    position,
    map: siteMapData(site, near),

    photo:
      picture === null
        ? null
        : {
            file: photoPath(picture.file),
            width: picture.width,
            height: picture.height,
            top: picture.top,
            shows: t('picture.heard', { name, credit: pictureAuthor(picture) }),
            credit: [pictureKind(picture), picture.year, pictureAuthor(picture)].filter((part) => part !== null).join(METADATA_SEPARATOR),
            licence: { text: pictureLicence(picture), url: picture.licenceUrl },
            source: picture.source,
          },
    onlyPlace,
    description,
    highlights,
    hazards,
    facts: facts.map(({ fact }) => fact),
    // The kinds are in the panel, which has no line of sources: what they rest on is counted here, as in the app.
    factSources: sectionSources(details?.fieldSources, [...(kinds.length === 0 ? [] : ['siteTypes' as const]), ...facts.flatMap(({ from }) => (from === null ? [] : [from]))], known),
    history,
    near: near.map((place) => placeLine(place, null, place.distanceKm === null ? null : formatDistance(place.distanceKm, 'metric'))),
    centres:
      centres.nearest.length === 0
        ? null
        : {
            note: centres.total > centres.nearest.length ? text.centre.nearest(centres.nearest.length, centres.total) : null,
            places: centres.nearest.map(centreLine),
          },
    sources: (details?.sources ?? []).map((source) => ({
      n: source.n,
      title: formatSourceTitle(source),
      url: webAddress(source.url),
      about: formatSourceMeta(source),
    })),
    researched: researched ?? null,
  };
}
