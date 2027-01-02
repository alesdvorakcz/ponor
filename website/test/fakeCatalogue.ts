import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import { centreAnswers, centreOfList, GO_THERE } from './fakeCentres';
import { CENTRES, functions, siteOfList } from './fakePlaces';

/** The public key the fake wants. */
export const FAKE_KEY = 'sb_test_public';

/** Every place here is made up. */
export const ENDS = {
  full: '0000000000a1',
  bare: '0000000000b1',
  nameless: '0000000000b2',
  onlyKind: '0000000000b4',
  onlyBan: '0000000000b5',
  onlyUnclear: '0000000000b6',
  hostile: '0000000000c1',
  rich: '0000000000a2',
  prohibited: '0000000000a3',
  unconfirmed: '0000000000a4',
  nothing: '0000000000b3',
  damaged: '0000000000c2',
  long: '0000000000c3',
  merged: '0000000000d1',
  gone: '0000000000d2',
  nobody: '0000000000d3',
  broken: '0000000000e1',
  unreadable: '0000000000e2',
  silent: '0000000000e3',
} as const;

export const idOf = (end: string): string => `18100000-0000-4000-8000-${end}`;

export const HOSTILE = '</script><script>alert(1)</script><img src=x onerror=alert(2)>';

const nothing = {
  name: null, country: null, latitude: null, longitude: null, salinity: null, water_body: null, entry: [], min_depth_m: null, max_depth_m: null,
  altitude_m: null, site_types: [], suitable_for: null, alt_names: [], description: null, wreck_name: null, wreck_sunk_year: null, research: null,
  notice: null, source: null, pictures: [], updated_at: '2026-12-20T10:00:00.000Z',
};
/** 90 letters without one place to break, and a notice of 600. */
export const LONG_NAME = 'Kelpstone'.repeat(10);
export const LONG_NOTICE = 'Nobody may dive here, and this is why. '.repeat(16).trim().slice(0, 600);

const book = (n: number, more: object = {}) => ({ n, url: `https://example.com/book-${n}`, title: `A made-up book ${n}`, publisher: 'Example', read_at: '2026-12-01', ...more });
const site = (end: string, columns: object = {}) => ({
  state: 'active',
  site: { id: idOf(end), ...nothing, ...columns },
  region: null,
  details: null,
  near: [],
});

export const answers: Record<string, unknown> = {
  // Everything the board's strip 1 draws, about a place that does not exist.
  [ENDS.full]: {
    ...site(ENDS.full, {
      name: 'SS Kelpstone', country: 'EG', latitude: 27.814092, longitude: 33.9200482, water_body: 'ocean', entry: ['boat'], min_depth_m: 17,
      max_depth_m: 30, site_types: ['wreck'], suitable_for: 'experienced', description: 'A made-up wreck.', notice: 'sensitive',
      wreck_name: 'SS Kelpstone', wreck_sunk_year: 1941, research: 'verified', source: 'osm',
      pictures: [
        { file: 'damaged.svg', width: 4, height: 4, top: 1, licence: 'CC0' },
        {
          file: 'ss-kelpstone-1a2b3c4d.webp', width: 1320, height: 1360, top: 370, preview: 'UklGRg==', kind: 'model', year: 2007, author: 'A. Modeller & Son',
          licence: 'CC BY-SA 4.0', licence_url: 'https://creativecommons.org/licenses/by-sa/4.0/', source: 'https://commons.wikimedia.org/wiki/File:Kelpstone.jpg',
        },
      ],
    }),
    region: { id: idOf('0000000000f1'), name: 'Long Bay' },
    details: {
      site_id: idOf(ENDS.full),
      highlights: [{ text: 'A made-up locomotive', sources: [1, 3] }, { text: 'A made-up propeller', sources: [3, 9] }],
      hazards: [{ text: 'A made-up current', sources: [2] }],
      history: { text: 'It was built in a story.', sources: [3, 1] },
      conditions: { current: 'strong', best_months: [] },
      variants: [{ field: 'max_depth_m', values: [{ value: 30, sources: [1] }, { value: 32, sources: [2] }] }],
      source_level: { text: 'Example says it is for experts.', sources: [2] },
      notice_text: { text: 'A made-up grave.', sources: [1, 3] },
      field_sources: { description: [1, 2], max_depth_m: [1, 2], current: [2], entry: [1], wreck_sunk_year: [3, 9] },
      sources: [book(1), book(2, { title: null }), book(3, { url: null })],
      researched_at: '2026-12-01T18:38:54.861Z',
    },
    centres: GO_THERE,
    near: [
      { end: ENDS.bare, name: 'Škola', site_types: ['reef', 'wall'], min_depth_m: 5, max_depth_m: 18.5, research: 'verified', notice: null, latitude: 27.82, longitude: 33.92, distance_km: 5.68 },
      { end: ENDS.prohibited, name: 'Made-up Pier', site_types: [], min_depth_m: null, max_depth_m: 15, research: 'verified', notice: 'prohibited', latitude: 27.9, longitude: 33.92, distance_km: 18.3 },
      { end: ENDS.nameless, name: null, site_types: [], min_depth_m: null, max_depth_m: null, research: 'unclear', notice: null, latitude: 27.9, longitude: 33.9, distance_km: null },
    ],
  },
  // A row of every kind.
  [ENDS.rich]: {
    ...site(ENDS.rich, {
      name: 'Made-up Quarry', country: 'CZ', latitude: 50.1, longitude: 14.2, salinity: 'fresh', water_body: 'quarry', entry: ['boat', 'shore'],
      min_depth_m: 3, max_depth_m: 40, altitude_m: 313, site_types: ['wall', 'swim_through'], suitable_for: 'open_water', alt_names: ['Stone Gate', 'Old Pit'],
      description: 'A made-up quarry.', wreck_name: 'The Barge', wreck_sunk_year: 1972, research: 'verified',
      // Nobody knows whose it is, and nobody has to be named.
      pictures: [{ file: 'old-pit-5e6f7a8b.webp', width: 800, height: 824, top: 224, kind: 'photo', licence: 'public_domain' }],
    }),
    details: {
      site_id: idOf(ENDS.rich),
      conditions: { current: 'none', best_months: [8, 6, 7], visibility_min_m: 5, visibility_max_m: 10, water_temp_min_c: 4, water_temp_max_c: 22 },
      variants: [{ field: 'visibility_max_m', values: [{ value: 12, sources: [1] }] }],
      sources: [book(1)],
      researched_at: '2026-12-01',
    },
  },
  [ENDS.prohibited]: {
    ...site(ENDS.prohibited, {
      name: 'Made-up Pier', country: 'ES', latitude: 28.9, longitude: -13.5, entry: ['shore'], max_depth_m: 15, site_types: ['wreck'],
      wreck_sunk_year: 1981, research: 'verified', notice: 'prohibited',
    }),
    details: { site_id: idOf(ENDS.prohibited), notice_text: { text: 'A made-up ban.', sources: [1] }, sources: [book(1)] },
  },
  [ENDS.unconfirmed]: site(ENDS.unconfirmed, {
    name: 'Made-up Reef', country: 'EG', latitude: 27.5, longitude: 34, entry: ['shore'], max_depth_m: 35, site_types: ['drift', 'reef', 'wall'],
    suitable_for: 'open_water', research: 'unclear',
  }),
  [ENDS.nothing]: site(ENDS.nothing, { source: 'osm' }),
  // A document of another build: parts that are not what they should be, and an address that is a script.
  [ENDS.damaged]: {
    ...site(ENDS.damaged, { name: 'Damaged', description: 'It still stands.', notice: 'haunted', suitable_for: 'mermaids', latitude: 1 }),
    details: {
      site_id: idOf(ENDS.damaged), highlights: 'many', hazards: [7, { text: 'A made-up hazard', sources: 'all' }], history: [], conditions: 'good',
      variants: { a: 1 }, field_sources: { entry: 'x' }, sources: [book(1, { url: 'javascript:alert(3)' }), { n: 'two' }, book(4, { url: 'not an address' })],
    },
    near: [null, { end: 'x' }],
  },
  [ENDS.long]: {
    ...site(ENDS.long, { name: LONG_NAME, country: 'EG', latitude: 27.5, longitude: 34, notice: 'prohibited', alt_names: [LONG_NAME] }),
    details: { site_id: idOf(ENDS.long), notice_text: { text: LONG_NOTICE, sources: [1] }, sources: [book(1, { url: `https://example.com/${LONG_NAME}`, title: null, publisher: null })] },
  },
  [ENDS.bare]: site(ENDS.bare, { name: 'Škola', latitude: 27.82, longitude: 33.92 }),
  // As the bare one, and one thing more: what it is, that nobody may dive there, that it is not confirmed.
  [ENDS.onlyKind]: site(ENDS.onlyKind, { name: 'Made-up Hull', latitude: 27.82, longitude: 33.92, site_types: ['wreck'], source: 'osm' }),
  [ENDS.onlyBan]: site(ENDS.onlyBan, { name: 'Made-up Harbour', latitude: 27.82, longitude: 33.92, notice: 'prohibited' }),
  [ENDS.onlyUnclear]: site(ENDS.onlyUnclear, { name: 'Made-up Spot', latitude: 27.82, longitude: 33.92, research: 'unclear' }),
  [ENDS.nameless]: site(ENDS.nameless, { latitude: 22.2545, longitude: 38.9527 }),
  [ENDS.hostile]: site(ENDS.hostile, { name: 'Hostile', description: HOSTILE }),
  [ENDS.merged]: { state: 'merged', end: ENDS.full, name: 'SS Kelpstone' },
  [ENDS.gone]: { state: 'gone' },
  [ENDS.nobody]: null,
};

/**
 * A Supabase that answers `website_site` by the end it is asked for, and the lists, the search and the
 * figures out of `fakePlaces.ts`. `GET /asked` is every end asked for so far, for a test that has to know
 * nothing was asked.
 */
export async function fakeCatalogue(): Promise<{ url: string; stop: () => Promise<void> }> {
  const asked: string[] = [];
  const server = createServer((request, response) => {
    if (request.url === '/asked') return void response.end(JSON.stringify(asked));
    let body = '';
    request.on('data', (part) => (body += String(part)));
    request.on('end', () => {
      const args = JSON.parse(body) as Record<string, unknown>;
      const [, name = ''] = /^\/rest\/v1\/rpc\/([a-z_]+)$/.exec(request.url ?? '') ?? [];
      const broken = () => void response.writeHead(500).end('{"message":"broken"}');
      if (request.headers.apikey !== FAKE_KEY) return broken();
      response.setHeader('Content-Type', 'application/json');

      if (name === 'website_centre') {
        const itsEnd = String(args.p_end);
        return void response.end(JSON.stringify(centreAnswers[itsEnd] ?? centreOfList(CENTRES.find(({ end }) => end === itsEnd))));
      }
      if (name !== 'website_site') {
        const answer = functions[name];
        return answer === undefined ? broken() : void response.end(JSON.stringify(answer(args)));
      }
      const end = String(args.p_end);
      asked.push(end);
      if (end === ENDS.silent) return;
      if (end === ENDS.broken) return broken();
      const listed = siteOfList(end);
      const inAList = listed && { state: 'active', site: { id: listed.id, ...nothing, ...listed.columns }, region: listed.region, details: null, near: [] };
      response.end(end === ENDS.unreadable ? '{"state":"resting"}' : JSON.stringify(answers[end] ?? inAList));
    });
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    stop: () =>
      new Promise((done) => {
        server.closeAllConnections();
        server.close(() => done());
      }),
  };
}
