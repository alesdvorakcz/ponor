import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

/** The key the fake wants, so that a test can look for it in what the website sends out. */
export const FAKE_KEY = 'sb_test_never-to-be-seen';

/** Every place here is made up. */
export const ENDS = {
  full: '0000000000a1',
  bare: '0000000000b1',
  nameless: '0000000000b2',
  hostile: '0000000000c1',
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
  notice: null, source: null, updated_at: '2026-12-20T10:00:00.000Z',
};
const site = (end: string, columns: object = {}) => ({
  state: 'active',
  site: { id: idOf(end), ...nothing, ...columns },
  region: null,
  details: null,
  near: [],
});

export const answers: Record<string, unknown> = {
  [ENDS.full]: {
    ...site(ENDS.full, {
      name: 'SS Kelpstone', country: 'EG', latitude: 27.81, longitude: 33.92, salinity: 'salt', water_body: 'ocean', entry: ['boat'], min_depth_m: 17,
      max_depth_m: 30, altitude_m: 0, site_types: ['wreck'], suitable_for: 'advanced', alt_names: ['Stone Gate'], description: 'A made-up wreck.',
      wreck_name: 'SS Kelpstone', wreck_sunk_year: 1941, research: 'verified', source: 'osm',
    }),
    region: { id: idOf('0000000000f1'), name: 'Long Bay' },
    details: {
      site_id: idOf(ENDS.full), history: { text: 'It was made up.', sources: [1] }, researched_at: '2026-12-01',
      sources: [{ n: 1, url: 'https://example.com/book', title: 'A made-up book', publisher: 'Example', read_at: '2026-12-01' }],
    },
    near: [
      { end: ENDS.bare, name: 'Škola', site_types: ['wall'], min_depth_m: 5, max_depth_m: 18.5, research: null, notice: null, latitude: 27.82, longitude: 33.92, distance_km: 1.11 },
    ],
  },
  [ENDS.bare]: site(ENDS.bare, { name: 'Škola', latitude: 27.82, longitude: 33.92 }),
  [ENDS.nameless]: site(ENDS.nameless, { latitude: 22.2545, longitude: 38.9527 }),
  [ENDS.hostile]: site(ENDS.hostile, { name: 'Hostile', description: HOSTILE }),
  [ENDS.merged]: { state: 'merged', end: ENDS.full, name: 'SS Kelpstone' },
  [ENDS.gone]: { state: 'gone' },
  [ENDS.nobody]: null,
};

/**
 * A Supabase that answers `website_site` by the end it is asked for. `GET /asked` is every question so
 * far, for a test that has to know nothing was asked.
 */
export async function fakeCatalogue(): Promise<{ url: string; stop: () => Promise<void> }> {
  const asked: string[] = [];
  const server = createServer((request, response) => {
    if (request.url === '/asked') return void response.end(JSON.stringify(asked));
    let body = '';
    request.on('data', (part) => (body += String(part)));
    request.on('end', () => {
      const end = String((JSON.parse(body) as { p_end?: unknown }).p_end);
      asked.push(end);
      if (end === ENDS.silent) return;
      if (request.url !== '/rest/v1/rpc/website_site' || request.headers.apikey !== FAKE_KEY || end === ENDS.broken) {
        return void response.writeHead(500).end('{"message":"broken"}');
      }
      response.setHeader('Content-Type', 'application/json');
      response.end(end === ENDS.unreadable ? '{"state":"resting"}' : JSON.stringify(answers[end] ?? null));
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
