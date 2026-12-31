// The dive sites OpenStreetMap does not have (#236): where each place's name and position came from. One line
// a place in the research repo's `other-places.jsonl`:
//
//   { id, source, source_id, name, lat, lon, page, read_at }
//
// `id` is ours, the one its research is filed under (`site:<id>`), and the place keeps it in the catalogue.
// `source` is the word the place carries (`dive_sites.source`, which the app credits it by) and `source_id`
// the source's own id of it. Only the name and the position are the source's; everything else about the place
// is what research found.
import { UUID, isLatitude, isLongitude, isText, isWebAddress, readLines } from './jsonl.mjs';
import { distanceKm } from './regions.mjs';

/**
 * Where a place may come from:
 *   submersion  Submersion's own research, in its open catalogue (ODbL)
 *   wikidata    Wikidata, through that catalogue
 *   fknms       the mooring buoys of the Florida Keys National Marine Sanctuary, through it as well
 *   page        a web page that prints the position; the page is among the place's sources
 */
export const OTHER_SOURCES = ['submersion', 'wikidata', 'fknms', 'page'];

const problemOf = (row) => {
  if (!UUID.test(row.id ?? '')) return 'id must be a lower-case UUID';
  if (!OTHER_SOURCES.includes(row.source)) return `source must be one of ${OTHER_SOURCES.join(', ')}`;
  if (!isText(row.source_id)) return 'source_id must be the source’s own id of the place';
  if (!isText(row.name)) return 'name must be a name';
  if (!isLatitude(row.lat)) return 'lat must be a latitude in degrees';
  if (!isLongitude(row.lon)) return 'lon must be a longitude in degrees';
  if (!isWebAddress(row.page)) return 'page must be a web address';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(row.read_at ?? '')) return 'read_at must be a day, as in 2026-12-30';
  return null;
};

/** Every place in the list, each checked, none twice. No file is no such places. */
export const readOthers = (file) => {
  const lineOf = new Map();
  return readLines(file, (row, line) => {
    const problem = problemOf(row);
    if (problem !== null) return problem;
    for (const [key, shown] of [[row.id, `id ${row.id}`], [`${row.source} ${row.source_id}`, `${row.source} ${row.source_id}`]]) {
      if (lineOf.has(key)) return `${shown} is on line ${lineOf.get(key)} too`;
    }
    lineOf.set(row.id, line).set(`${row.source} ${row.source_id}`, line);
    return null;
  }).map(({ row }) => row);
};

/**
 * A result with the page the place's position is from among its sources, so that the place's page names it
 * (#236): where no credit does, for a position quoted from a web page, and wherever `always` says so. Last,
 * so the numbers research gave the others stand; once, where research read it too.
 */
export const withPage = (result, { source, page, read_at }, always = false) => {
  const { sources } = result.details;
  if ((source !== 'page' && !always) || sources.some(({ url }) => url === page)) return result;
  const { hostname } = new URL(page);
  const n = Math.max(0, ...sources.map((one) => one.n)) + 1;
  return { ...result, details: { ...result.details, sources: [...sources, { n, kind: 'other', url: page, title: hostname, publisher: hostname, read_at }] } };
};

/** Submersion's own word for where it had a site from, as ours. */
const SOURCE_OF = { research: 'submersion', wikidata: 'wikidata', fknms: 'fknms' };

/**
 * The list as the two files that hold this today give it (`pilots/` in the research repo): Submersion's sites
 * with where it had them from, and the sites whose position a page prints. Of those, the queue has the pin
 * and the file every position found, so the page is that of the nearest one whose quote was found.
 */
export const buildOthers = ({ submersion, positions, queue }, readAt) => {
  const pins = new Map(queue.map((entry) => [entry.key, entry]));
  const idOf = (site) => site.queue_key.replace(/^site:/, '');
  const rows = submersion.sites.map((site) => ({
    id: idOf(site),
    source: SOURCE_OF[site.source],
    source_id: site.submersion_id,
    name: site.name,
    lat: site.lat,
    lon: site.lon,
    page: site.source_ref,
    read_at: readAt,
  }));
  for (const site of positions.sites) {
    // One OpenStreetMap has, or nobody placed: it went to no research of its own.
    if (!site.queue_key) continue;
    const pin = pins.get(site.queue_key);
    if (pin === undefined) throw new Error(`${site.name} is not in the queue`);
    const at = { latitude: pin.lat, longitude: pin.lon };
    const [nearest] = site.positions.filter(({ ok }) => ok).sort((a, b) => distanceKm(at, a.lat, a.lon) - distanceKm(at, b.lat, b.lon));
    if (nearest === undefined) throw new Error(`no page gives ${site.name} its position`);
    const id = idOf(site);
    rows.push({ id, source: 'page', source_id: id, name: pin.name, lat: pin.lat, lon: pin.lon, page: nearest.url, read_at: readAt });
  }
  for (const row of rows) {
    const problem = problemOf(row);
    if (problem !== null) throw new Error(`${row.name}: ${problem}`);
  }
  return rows;
};

/** The rows the list does not hold yet, by our id: a line somebody corrected since stays as it is. */
export const writeableOthers = (held, rows) => {
  const known = new Set(held.map(({ id }) => id));
  return rows.filter(({ id }) => !known.has(id));
};
