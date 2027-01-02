/**
 * The made-up catalogue behind the lists, the search and the map (#181): places as file 16's functions
 * give them, answered by the same rules, so that a page asked for here is made as it is on ponor.app.
 * The countries are real codes, since their names are looked up; nothing else is.
 */
export interface MadeUpPlace {
  end: string;
  name: string | null;
  others?: string[];
  at: [latitude: number, longitude: number] | null;
  country: string | null;
  region: string | null;
  kinds?: string[];
  depth?: [least: number | null, greatest: number | null];
  research?: 'verified' | 'unclear' | null;
  notice?: 'sensitive' | 'prohibited' | null;
  pictures?: object[];
}

const uuid = (end: string): string => `18100000-0000-4000-8000-${end}`;
const ending = (group: string, n: number): string => `${group}${String(n).padStart(12 - group.length, '0')}`;

export const REGIONS = {
  longBay: { id: uuid('0000000f1000'), name: 'Long Bay' },
  redCove: { id: uuid('0000000f2000'), name: 'Red Cove' },
  /** Its address is the one above's. */
  redCoveToo: { id: uuid('0000000f3000'), name: 'Red-Cove' },
  lakes: { id: uuid('0000000f4000'), name: 'Škola Lakes' },
  far: { id: uuid('0000000f5000'), name: 'Far Reef' },
} as const;

const many: MadeUpPlace[] = Array.from({ length: 101 }, (_, at) => ({
  end: ending('aa', at + 1),
  name: `Kelp Stone ${String(at + 1).padStart(3, '0')}`,
  at: [20 + at / 100, 38 + at / 100],
  country: at < 60 ? 'EG' : 'SD',
  region: REGIONS.longBay.id,
  kinds: at % 4 === 0 ? ['wreck'] : ['reef', 'wall'],
  depth: [5, 20 + (at % 10)],
  research: at % 2 === 0 ? 'verified' : null,
}));

export const PLACES: MadeUpPlace[] = [
  ...many,
  { end: ending('bb', 1), name: 'Red Wall', at: [10, 20], country: 'EG', region: REGIONS.redCove.id, kinds: ['wall'], depth: [null, 40], research: 'verified' },
  { end: ending('bb', 2), name: 'Coral Garden', at: [10.1, 20.1], country: 'EG', region: REGIONS.redCoveToo.id, kinds: ['reef'], research: 'unclear' },
  { end: ending('cc', 1), name: 'Lom Škola', at: [49.5, 15.1], country: 'CZ', region: REGIONS.lakes.id, depth: [null, 30], research: 'verified' },
  { end: ending('cc', 2), name: 'Zátopek', others: ['Coral Garden', 'The Quarry'], at: [49.6, 15.2], country: 'CZ', region: REGIONS.lakes.id, research: 'verified' },
  { end: ending('cc', 3), name: 'Uncertain Pond', at: [49.7, 15.3], country: 'CZ', region: REGIONS.lakes.id, research: 'unclear' },
  { end: ending('cc', 4), name: 'Closed Pond', at: [49.8, 15.4], country: 'CZ', region: REGIONS.lakes.id, research: 'verified', notice: 'prohibited' },
  { end: ending('cc', 5), name: null, at: [49.9, 15.5], country: 'CZ', region: null, research: null },
  { end: ending('dd', 1), name: 'East of the Line', at: [-17, 179.5], country: 'FJ', region: REGIONS.far.id, kinds: ['reef'], research: 'verified' },
  { end: ending('dd', 2), name: 'West of the Line', at: [-17.5, -179.5], country: 'FJ', region: REGIONS.far.id, kinds: ['reef'], research: 'verified' },
  // The ends of these three are real ones, of places worth a look, so that the front page has its section.
  { end: '08ea91775f32', name: 'Lucky Reef', at: [13.9, -61], country: 'LC', region: null, research: 'verified' },
  { end: '994351fc0138', name: 'Blue Cave', at: [36, 30], country: 'TR', region: null, research: 'verified' },
  { end: '42d4ef96207f', name: 'Åland Wreck', at: [60, 20], country: 'AX', region: null, kinds: ['wreck'], research: 'verified',
    pictures: [{ file: 'aland-wreck-1a2b3c4d.webp', width: 1320, height: 1360, top: 370, kind: 'photo', year: 1918, author: 'A. Sailor', licence: 'CC BY 2.0', licence_url: 'https://creativecommons.org/licenses/by/2.0/', source: 'https://commons.wikimedia.org/wiki/File:Aland.jpg' }] },
  { end: ending('ee', 2), name: '100% <b>Bold</b> Reef', at: null, country: null, region: null, kinds: ['reef'], research: null },
];
export const CENTRES = [
  { end: ending('ff', 1), name: 'Bubble House', at: [10, 20], country: 'EG', services: ['courses', 'air'] },
  { end: ending('ff', 2), name: 'Monaco Divers', at: [43.7, 7.4], country: 'MC' },
  // More of them than the server gives places in one answer: they come before every site that only holds the word.
  ...Array.from({ length: 101 }, (_, at) => ({ end: ending('fe', at + 1), name: `Stone Divers ${at + 1}`, at: [10, 20], country: 'EG' })),
  ...Array.from({ length: 98 }, (_, at) => ({ end: ending('fd', at + 1), name: `Line Divers ${at + 1}`, at: [10, 20], country: 'EG' })),
];

const fold = (text: string | null): string => (text ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
const byName = (a: MadeUpPlace, b: MadeUpPlace) => (fold(a.name) < fold(b.name) ? -1 : fold(a.name) > fold(b.name) ? 1 : a.end < b.end ? -1 : 1);
const short = (place: MadeUpPlace) => [
  place.end, place.name, place.others ?? 0, place.at?.[0] ?? null, place.at?.[1] ?? null, place.country, place.region, place.kinds ?? [],
  place.depth?.[0] ?? null, place.depth?.[1] ?? null, place.research ?? null, place.notice ?? null,
];
const shortCentre = (centre: (typeof CENTRES)[number]) => [centre.end, centre.name, ...centre.at, centre.country, 'services' in centre ? centre.services : []];
const tally = <T>(list: readonly T[], keyOf: (one: T) => string | null) => {
  const found = new Map<string, T[]>();
  for (const one of list) {
    const key = keyOf(one);
    if (key !== null) found.set(key, [...(found.get(key) ?? []), one]);
  }
  return found;
};

type Asked = Record<string, unknown>;

export const functions: Record<string, (asked: Asked) => unknown> = {
  website_index: () => {
    const [byCountry, byRegion, centres] = [tally(PLACES, (place) => place.country), tally(PLACES, (place) => place.region), tally(CENTRES, (centre) => centre.country)];
    const confirmed = (list: readonly MadeUpPlace[] = []) => list.filter((place) => place.research === 'verified').length;
    return {
      sites: PLACES.length,
      confirmed: confirmed(PLACES),
      centres: CENTRES.length,
      countries: [...new Set([...byCountry.keys(), ...centres.keys()])].sort().map((country) => ({
        country, sites: byCountry.get(country)?.length ?? 0, confirmed: confirmed(byCountry.get(country)), centres: centres.get(country)?.length ?? 0,
      })),
      regions: Object.values(REGIONS).sort((a, b) => (fold(a.name) < fold(b.name) ? -1 : 1)).map((region) => ({ ...region, sites: byRegion.get(region.id)?.length ?? 0 })),
    };
  },
  website_places: ({ p_region: region = null, p_country: country = null }) => ({
    sites: PLACES.filter((place) => (region === null || place.region === region) && (country === null || place.country === country)).sort(byName).map(short),
    centres: region === null ? CENTRES.filter((centre) => country === null || centre.country === country).sort((a, b) => (fold(a.name) < fold(b.name) ? -1 : 1)).map(shortCentre) : [],
  }),
  website_search: ({ p_text: text }) => {
    const wanted = fold(String(text).slice(0, 100));
    const holds = (name: string | null) => fold(name).includes(wanted);
    const sites = wanted === '' ? [] : PLACES.filter((place) => holds(place.name) || place.others?.some(holds)).sort(byName);
    const centres = wanted === '' ? [] : CENTRES.filter((centre) => holds(centre.name));
    const first = (place: MadeUpPlace) => Number(!fold(place.name).startsWith(wanted));
    const begins = (centre: (typeof CENTRES)[number]) => fold(centre.name).startsWith(wanted);
    // As file 16 has it: what begins with the text, then sites before centres, a hundred in all.
    const inOrder = [
      ...sites.filter((place) => first(place) === 0), ...centres.filter(begins), ...sites.filter((place) => first(place) === 1), ...centres.filter((centre) => !begins(centre)),
    ].slice(0, 100);
    return {
      total: sites.length + centres.length,
      sites: inOrder.flatMap((one) => (PLACES.includes(one as MadeUpPlace) ? [short(one as MadeUpPlace)] : [])),
      centres: inOrder.flatMap((one) => (PLACES.includes(one as MadeUpPlace) ? [] : [shortCentre(one as (typeof CENTRES)[number])])),
    };
  },
  website_look: ({ p_ends: ends }) =>
    Object.fromEntries((ends as string[]).flatMap((asked) => {
      const place = PLACES.find(({ end }) => end === asked);
      return place === undefined ? [] : [[asked, [place.end, place.pictures ?? []]]];
    })),
  // A name with a letter wrong: here, one that begins with the same three.
  search_sites: ({ p_query: query, p_limit: limit }) => {
    const wanted = fold(String(query)).slice(0, 3);
    if (wanted === 'bro') return { message: 'broken' };
    if (wanted === '') throw new Error('search_sites: needs a query, a position, or both');
    return PLACES.filter((place) => fold(place.name).startsWith(wanted)).sort(byName).slice(0, Number(limit)).map((place) => ({
      id: uuid(place.end), name: place.name, alt_names: place.others ?? [], latitude: place.at?.[0] ?? null, longitude: place.at?.[1] ?? null, country: place.country,
      region_id: place.region, site_types: place.kinds ?? [], min_depth_m: place.depth?.[0] ?? null, max_depth_m: place.depth?.[1] ?? null, research: place.research ?? null,
      notice: place.notice ?? null, status: 'active', deleted_at: null, created_by: 'never-to-be-seen',
    }));
  },
};

/** What `website_site` says of a place of a list, so that a row's address opens. */
export function siteOfList(end: string): { id: string; columns: object; region: { id: string; name: string } | null } | null {
  const place = PLACES.find((one) => one.end === end);
  if (place === undefined) return null;
  return {
    id: uuid(end),
    columns: {
      name: place.name, country: place.country, latitude: place.at?.[0] ?? null, longitude: place.at?.[1] ?? null, site_types: place.kinds ?? [], alt_names: place.others ?? [],
      min_depth_m: place.depth?.[0] ?? null, max_depth_m: place.depth?.[1] ?? null, research: place.research ?? null, notice: place.notice ?? null,
    },
    region: Object.values(REGIONS).find((region) => region.id === place.region) ?? null,
  };
}
