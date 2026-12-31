/**
 * **What a dive centre's page says** (#181, board b181 strip 10 A), every string of it, as a site's page does
 * (`sitePage.ts`). It begins with the map, and the map has the sites the centre goes to.
 */
import { mailtoUrl, telUrl } from '@app/domain/contact';
import { countryName, formatDistance } from '@app/format/display';

import { centrePath, centresPath, countryPath, placeEnd } from './address';
import { appLinks } from './appLinks';
import type { CentreAnswer } from './centreAnswer';
import { agenciesOf, centreNamed, servicesOf } from './centreWords';
import { breadcrumbs } from './head';
import { t } from './i18n';
import { joined, SEPARATOR } from './joined';
import { siteMapData, type SiteMapData } from './map/siteMapData';
import { ORIGIN } from './origin';
import { type PlaceLine, placeLine } from './placeWords';
import type { NearPlace } from './siteAnswer';
import { type Fact, positionOf, summaryOf, webAddress } from './sitePage';
import { text } from './text';

const words = text.centre;
/** How many of its sites the few words in a search name. */
const NAMED = 3;

export interface CentrePageView {
  address: string;
  title: string;
  summary: string;
  structured: object[];

  crumbs: { text: string; path: string | null }[];
  name: string;
  lines: string[];
  /** The best way to reach it; null when we know none. */
  action: { text: string; href: string } | null;
  inApp: string;
  position: string | null;
  map: SiteMapData | null;

  /** Nothing is known but the name and the position, and the page says so. */
  onlyPlace: boolean;
  description: string | null;
  facts: Fact[];
  goes: { note: string; places: PlaceLine[] } | null;
  /** The sites near it, for a centre nobody has read where it goes. */
  near: PlaceLine[];
}

const lineOf = (place: NearPlace): PlaceLine => placeLine(place, null, place.distanceKm === null ? null : formatDistance(place.distanceKm, 'metric'));

/** *Lighthouse, Eel Garden, Canyon and 10 more dive sites*. */
function namesOf(places: readonly PlaceLine[]): string {
  const [first, rest] = [places.slice(0, NAMED).map(({ name }) => name), places.length - NAMED];
  const parts = rest > 0 ? [...first, words.others(rest)] : first;
  return parts.length === 1 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;
}

/** The best way to reach a centre, one of those that lead somewhere. */
function actionOf({ web, tel, mail, phone }: Record<'web' | 'tel' | 'mail' | 'phone', string | null>): CentrePageView['action'] {
  if (web !== null) return { text: words.open, href: web };
  if (tel !== null) return { text: words.call(phone ?? ''), href: tel };
  return mail === null ? null : { text: words.write, href: mail };
}

export function centrePageView({ centre, goes, near }: Extract<CentreAnswer, { kind: 'centre' }>): CentrePageView {
  const name = centreNamed(centre.name);
  const address = ORIGIN + centrePath({ end: placeEnd(centre.id), name: centre.name });
  const country = centre.country === null ? null : countryName(centre.country);
  const itsCountry = centre.country === null ? null : countryPath(centre.country);
  const position = positionOf(centre);
  const said = (value: string | null): string | null => value?.trim() || null;
  const [street, phone, email, website, description] = [said(centre.address), said(centre.phone), said(centre.email), said(centre.website), said(centre.description)];
  const [tel, mail, web] = [telUrl(phone), mailtoUrl(email), webAddress(website)];

  const row = (label: string, value: string | null, { figure = false, href = null }: { figure?: boolean; href?: string | null } = {}): Fact[] =>
    value === null ? [] : [{ label, value, figure, under: [], ...(href === null ? {} : { href }) }];
  const known = [
    ...row(t('field.services'), servicesOf(centre)),
    ...row(t('field.agenciesShort'), agenciesOf(centre, true)),
    ...row(t('field.address'), street),
    ...row(t('field.openingHours'), said(centre.openingHours)),
    ...row(t('field.phone'), phone, { figure: true, href: tel }),
    ...row(t('field.email'), email, { href: mail }),
    ...row(words.website, web === null ? website : new URL(web).host.replace(/^www\./, ''), { href: web }),
  ];
  const onlyPlace = known.length === 0 && description === null && position !== null;
  const its = goes.map(lineOf);
  const where = joined([country === null ? null : `in ${country}`, position === null ? null : `at ${position}`], ', ');
  const crumbs = [{ text: words.all as string, path: null }, ...(country === null || itsCountry === null ? [] : [{ text: country, path: centresPath(itsCountry) }])];

  return {
    address,
    title: `${joined([name, country], ', ')}: ${words.one}`,
    summary:
      description === null
        ? joined([`${joined([words.kind, where], ' ')}.`, its.length === 0 ? null : words.goesTo(namesOf(its))], ' ')
        : summaryOf(description),
    structured: [
      breadcrumbs(crumbs, { text: name, address }),
      {
        '@context': 'https://schema.org',
        '@type': 'SportsActivityLocation',
        name,
        url: address,
        ...(web === null ? {} : { sameAs: web }),
        ...(tel === null ? {} : { telephone: tel.slice('tel:'.length) }),
        ...(position === null ? {} : { geo: { '@type': 'GeoCoordinates', latitude: centre.latitude, longitude: centre.longitude } }),
        ...(country === null && street === null
          ? {}
          : { address: { '@type': 'PostalAddress', ...(street === null ? {} : { streetAddress: street }), ...(country === null ? {} : { addressCountry: centre.country }) } }),
      },
    ],

    crumbs,
    name,
    lines: [joined([words.kind, agenciesOf(centre)], SEPARATOR), street ?? (onlyPlace ? position : null)].filter((line) => line !== null),
    action: actionOf({ web, tel, mail, phone }),
    inApp: appLinks.centre(centre.id),
    position,
    map: siteMapData(centre, goes.length > 0 ? goes : near, 'centre'),

    onlyPlace,
    description,
    facts: known.length === 0 ? [] : [...known, ...row(t('newPlace.position'), position, { figure: true })],
    goes: its.length === 0 ? null : { note: words.goesNote(its.length), places: its },
    near: its.length > 0 ? [] : near.map(lineOf),
  };
}
