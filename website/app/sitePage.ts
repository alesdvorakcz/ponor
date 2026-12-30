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
import {
  creditLines,
  knownSources,
  listMark,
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
  formatMarkWord,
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
  isDisplayableDepth,
  METADATA_SEPARATOR,
  unnamedSite,
} from '@app/format/display';

import { countryPath, placeEnd, regionPath, sitePath } from './address';
import { appLinks } from './appLinks';
import { t } from './i18n';
import { siteMapData, type SiteMapData } from './map/siteMapData';
import { ORIGIN } from './origin';
import type { SiteAnswer } from './siteAnswer';
import { text } from './text';

export interface Fact {
  label: string;
  value: string;
  /** A figure is written in the figures' own letters. */
  figure: boolean;
  /** What stands under it, smaller: the sources' other figures, or their own wording. */
  under: string[];
}

/** A depth with one end known says which: *to 15 m*. */
export interface Depth {
  lead: string | null;
  figure: string;
}

export interface SitePageView {
  /** The page's one right address, whole. */
  address: string;
  /** The browser's title, and the few words under it in a search. */
  title: string;
  summary: string;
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

  /** Nothing is known but the name and the position, and the page says so. */
  onlyPlace: boolean;
  description: SourcedText | null;
  highlights: SourcedText[];
  hazards: SourcedText[];
  facts: Fact[];
  factSources: number[];
  history: SourcedText | null;
  near: { path: string; name: string; about: string | null; depth: string | null; distance: string | null }[];
  sources: { n: number; title: string | null; url: string | null; about: string | null }[];
  researched: string | null;
}

const LONGEST_SUMMARY = 155;

const lower = (word: string): string => word.slice(0, 1).toLowerCase() + word.slice(1);
/** *Drift, reef, wall*: the first with its capital. */
const listed = (words: readonly string[]): string => words.map((word, at) => (at === 0 ? word : lower(word))).join(', ');
const orNull = (line: string): string | null => (line === '' ? null : line);
const joined = (parts: readonly (string | null)[], by: string): string => parts.filter((part) => part !== null && part !== '').join(by);
const named = (name: string | null): string => name?.trim() || unnamedSite();

const depthOf = (min: number | null, max: number | null): Depth | null => {
  const figure = formatSiteRange(min, max, 'depth', 'metric');
  if (figure === null) return null;
  if (!isDisplayableDepth(min)) return { lead: text.to, figure };
  return { lead: isDisplayableDepth(max) ? null : text.from, figure };
};
export const depthText = (depth: Depth | null): string | null => (depth === null ? null : joined([depth.lead, depth.figure], ' '));

const positionOf = (place: { latitude: number | null; longitude: number | null }): string | null =>
  place.latitude === null || place.longitude === null ? null : `${place.latitude.toFixed(4)}, ${place.longitude.toFixed(4)}`;

/** An address a browser may be sent to. Research's documents are written by a script out of the web. */
function webAddress(url: string | null): string | null {
  try {
    return url !== null && ['http:', 'https:'].includes(new URL(url).protocol) ? url : null;
  } catch {
    return null;
  }
}

function summaryOf(description: string): string {
  const line = description.replace(/\s+/g, ' ').trim();
  if (line.length <= LONGEST_SUMMARY) return line;
  const cut = line.slice(0, LONGEST_SUMMARY + 1);
  const words = cut.includes(' ') ? cut.slice(0, cut.lastIndexOf(' ')) : cut.slice(0, LONGEST_SUMMARY);
  return `${words.replace(/[\s,;:.–-]+$/, '')}…`;
}

export function sitePageView({ site, region, details, near }: Extract<SiteAnswer, { kind: 'site' }>): SitePageView {
  const name = named(site.name);
  const address = ORIGIN + sitePath({ end: placeEnd(site.id), name: site.name });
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

  return {
    address,
    title: `${joined([name, orNull(area)], ', ')}: ${joined([kinds[0] === undefined ? text.diveSite : `${lower(kinds[0])} dive`, depthText(depth)], ', ')}`,
    summary,
    structured: [
      {
        '@context': 'https://schema.org',
        '@type': 'BreadcrumbList',
        itemListElement: [...crumbs.filter((crumb) => crumb.path !== null).map((crumb) => ({ name: crumb.text, item: `${ORIGIN}${crumb.path}` })), { name, item: address }].map(
          (step, at) => ({ '@type': 'ListItem', position: at + 1, ...step }),
        ),
      },
      {
        '@context': 'https://schema.org',
        '@type': 'Place',
        name,
        url: address,
        ...(description === null ? {} : { description: description.text }),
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

    onlyPlace,
    description,
    highlights,
    hazards,
    facts: facts.map(({ fact }) => fact),
    // The kinds are in the panel, which has no line of sources: what they rest on is counted here, as in the app.
    factSources: sectionSources(details?.fieldSources, [...(kinds.length === 0 ? [] : ['siteTypes' as const]), ...facts.flatMap(({ from }) => (from === null ? [] : [from]))], known),
    history,
    near: near.map((place) => {
      const mark = listMark(place);
      return {
        path: sitePath(place),
        name: named(place.name),
        about: orNull(
          joined([listed(wordsOf(place.siteTypes).map((kind) => formatPlaceToken('siteTypes', kind))), mark && formatMarkWord(mark)], METADATA_SEPARATOR),
        ),
        depth: depthText(depthOf(place.minDepthM, place.maxDepthM)),
        distance: place.distanceKm === null ? null : formatDistance(place.distanceKm, 'metric'),
      };
    }),
    sources: (details?.sources ?? []).map((source) => ({
      n: source.n,
      title: formatSourceTitle(source),
      url: webAddress(source.url),
      about: formatSourceMeta(source),
    })),
    researched: researched ?? null,
  };
}
