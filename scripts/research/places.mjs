// The dive sites that somebody names and nobody places (#235): a centre's website lists the sites it goes
// to and prints no position. Each is kept with an id of its own until another source has it on a map.
//
//   node scripts/research/places.mjs collect                                       the centres' sites become places
//   node scripts/research/places.mjs match [--against queue|results|FILE]          links places to placed sites
//   node scripts/research/places.mjs answer <id> <key> yes|no [--against …]        a person's word on one
//
// A wrong link puts a centre's sites where they are not, so a place is linked by itself only when nothing
// else could be meant. The rest is a list to confirm, and an answer is kept for good.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { uuidv7 } from 'uuidv7';

import { distanceKm, holds } from '../catalogue/regions.mjs';
import { altNames, maxDepthM, nameOf, siteTypesOf } from '../osm/map.mjs';
import { REACH_KM } from './centre-values.mjs';
import { readPlaces } from './leads.mjs';
import { folded, isSharedName, oneName } from './names.mjs';
import { CENTRES, repoPaths, researchRepo } from './paths.mjs';
import { clean, distance, plural } from './print.mjs';
import { readQueue, readResults } from './state.mjs';

const MAX_CANDIDATES = 5;
// This near to a site somebody refused, one of the same name is most likely that site again: every
// catalogue has it under a key of its own and puts its pin a little elsewhere.
const REFUSED_KM = 1;
const KM_PER_DEGREE = 111;
const PLACE_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
/** A placed site's key: the queue's, or one of another catalogue's in the same form. It goes into shell commands. */
const PLACED_KEY = /^[a-z][a-z0-9]*:[A-Za-z0-9][A-Za-z0-9._/-]{0,199}$/;

const sameName = (a, b) => folded(a).plain === folded(b).plain;
const kmBetween = (a, b) => distanceKm({ latitude: a.lat, longitude: a.lon }, b.lat, b.lon);
// A place is held against every site there is, so a circle far to the north or the south is told by its latitude.
const isFar = ({ circle }, at) => circle !== undefined && Math.abs(circle[0] - at.lat) * KM_PER_DEGREE > circle[2] + 1;
const inArea = (area, at) => !isFar(area, at) && holds(area, { latitude: at.lat, longitude: at.lon }, null);
// Every area has to hold it: a place named by two centres lies within reach of both.
const within = (place, at) => place.area.every((area) => inArea(area, at));
const near = (place, at) => place.area.some((area) => inArea(area, at));
const nearestKm = (place, at) => Math.min(Infinity, ...place.named_by.filter((one) => one.centre).map((one) => kmBetween(one, at)));
const isSame = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ---- collect --------------------------------------------------------------------------------

const namesIn = (named_by) => {
  const names = new Map();
  for (const { name, centre, source } of named_by) names.set(name, new Set([...(names.get(name) ?? []), centre ?? source]));
  return [...names].map(([name, by]) => ({ name, by: [...by] }));
};

const saidBy = (result, site) => ({
  centre: result.key,
  centre_name: result.osm.name,
  lat: result.osm.lat,
  lon: result.osm.lon,
  name: site.name,
  url: site.url,
  quote: site.quote,
  goes_there: site.goes_there,
  max_depth_m: site.max_depth_m,
  depth_quote: site.depth_quote,
  types: site.types,
  where: site.where,
});

// The nearest place of that name whose every centre is within reach of this one. Never one that is linked or
// that somebody said no about: what was judged was the place as it stood, without this centre. Nor by a name
// many places share: two pilot centres 37 km apart each named a *Japanese Garden*, most likely two reefs.
function placeToJoin(places, said) {
  if (isSharedName(said.name)) return undefined;
  const fits = places.filter((place) =>
    place.link === null &&
    place.not.length === 0 &&
    place.names.some(({ name }) => sameName(name, said.name)) &&
    within(place, said));
  return fits.sort((a, b) => nearestKm(a, said) - nearestKm(b, said))[0];
}

// What a place has to lie within: the reach of each centre that names it, from where that centre is now,
// and whatever another source gave.
function areaOf({ area, named_by: said }) {
  const circles = new Map(said.filter(({ centre }) => centre).map(({ centre, lat, lon }) => [centre, { circle: [lat, lon, REACH_KM], centre }]));
  return [...area.filter(({ centre }) => centre === undefined), ...circles.values()];
}

/**
 * The places with every site in the centres' results that has no position and is not on a trip far away.
 * A site joins the place it is, or starts one. What a centre said before is brought up to date, its own
 * position too, and what it says no longer stays: another source may still place it. Changes nothing it is
 * given.
 */
export function collect(results, places, { newId = uuidv7 } = {}) {
  const out = structuredClone(places);
  const pins = new Map(results.map(({ key, osm }) => [key, { centre_name: osm.name, lat: osm.lat, lon: osm.lon }]));
  for (const place of out) {
    for (const said of place.named_by) Object.assign(said, pins.get(said.centre));
    place.area = areaOf(place);
  }
  const touched = new Set();
  let added = 0;
  let joined = 0;
  for (const result of results) {
    if (!result.found) continue;
    for (const site of result.sites) {
      if (!site.published || site.abroad || site.coordinates !== null) continue;
      const said = saidBy(result, site);
      const isHers = (one) => one.centre === said.centre && sameName(one.name, said.name);
      let place = out.find((one) => one.named_by.some(isHers));
      if (place) place.named_by[place.named_by.findIndex(isHers)] = said;
      else {
        place = placeToJoin(out, said);
        if (place) joined += 1;
        else {
          place = { id: newId(), names: [], named_by: [], area: [], status: 'open', link: null, not: [] };
          out.push(place);
          added += 1;
        }
        place.named_by.push(said);
        touched.add(place.id);
      }
      place.area = areaOf(place);
      place.names = namesIn(place.named_by);
    }
  }
  const before = new Map(places.map((place) => [place.id, place]));
  const changed = out.filter((place) => !isSame(before.get(place.id), place));
  return { places: out, added, joined, updated: changed.filter((place) => !touched.has(place.id)).length, changed };
}

// ---- match ----------------------------------------------------------------------------------

// How a place and a site go together by name: `same`, `shared` when many places have that name, `alike`
// when only much of it is the same, or null.
function byName(place, site) {
  let found = null;
  for (const { name } of place.names) {
    const mine = folded(name);
    for (const other of site.names) {
      const theirs = folded(other);
      if (mine.plain === theirs.plain) {
        if (!isSharedName(name)) return 'same';
        found = 'shared';
      } else if (found === null && oneName(mine, theirs)) found = 'alike';
    }
  }
  return found;
}

const isRefused = (place, site) => place.not.some(({ key }) => key === site.key);

function candidatesOf(place, sites) {
  return sites
    .filter((site) => !isRefused(place, site) && within(place, site))
    .map((site) => ({ site, name: byName(place, site), km: nearestKm(place, site) }))
    .filter(({ name }) => name !== null)
    .sort((a, b) => (a.name === 'alike') - (b.name === 'alike') || a.km - b.km);
}

// The sites of the very same name that lie near one of the centres and not near them all. Beside one that
// fits, they say that the centres may mean two places.
const rivalsOf = (place, sites) =>
  sites.filter((site) => !isRefused(place, site) && near(place, site) && !within(place, site) && ['same', 'shared'].includes(byName(place, site)));

const linkTo = (site, how, { at, against }) => ({ key: site.key, name: site.names[0], lat: site.lat, lon: site.lon, how, at, against });

/**
 * Compares the open places with placed sites. A place is linked by itself only when one site within reach
 * has its very name, no other site of that name lies near any of its centres, few places share that name,
 * no other place of that name fits the site or is linked to it, and nobody refused a site there. The other
 * sites are the set's and the `known` ones, those of the queue and the results: a list with one Texas in it
 * does not make that the only one. A site whose name is only like it (*Outer Photographer's Reef*
 * beside *Photographer's Reef*) stands in no link's way, but links nothing. All else that fits is for a
 * person, and an answer given before is neither asked again nor undone.
 */
export function match(places, sites, { at, against, known = [] }) {
  const keys = new Set(sites.map(({ key }) => key));
  const all = [...sites, ...known.filter(({ key }) => !keys.has(key))];
  const open = places.filter((place) => place.status === 'open').map((place) => ({ place, candidates: candidatesOf(place, all) }));
  const wanted = new Map();
  const named = (candidates) => candidates.filter(({ name }) => name !== 'alike');
  for (const { place, candidates } of open) for (const { site } of named(candidates)) wanted.set(site.key, [...(wanted.get(site.key) ?? []), place.id]);
  for (const { link, id } of places) if (link !== null) wanted.set(link.key, [...(wanted.get(link.key) ?? []), id]);

  const linked = [];
  const confirm = [];
  for (const { place, candidates } of open) {
    // What only the queue and the results have is theirs to match.
    if (!candidates.some(({ site }) => keys.has(site.key))) continue;
    // Those of the same name come first.
    const [first] = candidates;
    const fit = named(candidates);
    const why = [];
    if (fit.length === 0) why.push('the names are only alike');
    if (fit.length > 1) why.push(`${fit.length} sites fit`);
    if (fit.length === 1 && !keys.has(first.site.key)) why.push('only the queue or the results have a site of this very name');
    if (first.name === 'shared') why.push('many places share the name');
    if (fit.length < 2 && (wanted.get(first.site.key) ?? []).some((id) => id !== place.id)) why.push('another place fits it too');
    if (fit.some(({ site }) => place.not.some((refused) => kmBetween(refused, site) <= REFUSED_KM))) why.push('a site there was refused before');
    const rivals = rivalsOf(place, all);
    if (rivals.length > 0) why.push('another site of the name lies near one of its centres');
    if (why.length === 0) linked.push({ place: { ...place, status: 'linked', link: linkTo(first.site, 'auto', { at, against }) }, ...first });
    else confirm.push({ place, candidates: candidates.map((one) => ({ ...one, isOurs: !keys.has(one.site.key) })), rivals, why });
  }
  const now = new Map(linked.map(({ place }) => [place.id, place]));
  return { places: places.map((place) => now.get(place.id) ?? place), linked, confirm };
}

/**
 * The place with a person's answer: `yes` links it to the site, `no` says that it is another one, for good.
 * A `no` keeps where the site lies, as it is about the site and not about the key one list has it under.
 */
export function answer(place, site, word, { at, against }) {
  const not = place.not.filter(({ key }) => key !== site.key);
  if (word === 'no') {
    const wasIt = place.link?.key === site.key;
    return { ...place, ...(wasIt ? { status: 'open', link: null } : {}), not: [...not, { key: site.key, name: site.names[0], lat: site.lat, lon: site.lon }] };
  }
  if (place.link !== null && place.link.key !== site.key) {
    throw new Error(`${place.id} is linked to ${place.link.key} (${place.link.how}): answer that one no first`);
  }
  return { ...place, status: 'linked', link: linkTo(site, 'confirmed', { at, against }), not };
}

// ---- print ----------------------------------------------------------------------------------

const q = (text) => `'${String(text).replace(/'/g, "'\\''")}'`;
const facts = (depth, types) => [[...(depth === null ? [] : [`${depth} m`]), ...types.map(clean)].join(', ')].filter(Boolean);
const nameOfPlace = (place) => place.names.map(({ name }) => clean(name)).join(' / ');
const from = (place, site) =>
  [place.named_by.filter((one) => one.centre).map((one) => `${distance(kmBetween(one, site))} from ${clean(one.centre_name)}`).join(', ')].filter(Boolean);
const deepest = (place) => Math.max(-1, ...place.named_by.map((one) => one.max_depth_m ?? -1));

/** What a match did, and the list to confirm: for each place its candidates, and the command that answers. */
export function matchReport({ places, linked, confirm }, { against = null, repo = null } = {}) {
  const open = places.filter((place) => place.status === 'open').length;
  const out = [`${plural(places.length, 'place')}: ${places.length - open} linked, ${open} open. ${linked.length} linked now, ${confirm.length} to confirm.`, ''];
  for (const { place, site } of linked) out.push(`${nameOfPlace(place)} → ${[clean(site.names[0]), site.key, ...from(place, site)].join(' · ')}`);
  if (linked.length > 0) out.push('');
  // What the match was told, the answer has to be told too; the queue and the results it knows by itself.
  const where = (isOurs) => [['--against', isOurs ? null : against], ['--repo', repo]].filter(([, value]) => value !== null).map(([flag, value]) => ` ${flag} ${q(value)}`).join('');
  for (const { place, candidates, rivals, why } of confirm) {
    const depth = deepest(place);
    const types = [...new Set(place.named_by.flatMap((one) => one.types ?? []))];
    const named = new Set(place.named_by.map((one) => one.centre ?? one.source)).size;
    out.push([nameOfPlace(place), place.id, `named by ${plural(named, 'centre')}`, ...facts(depth < 0 ? null : depth, types)].join(' · '), `  why: ${why.join(', ')}`);
    for (const { site, isOurs } of candidates.slice(0, MAX_CANDIDATES)) {
      out.push(`  ${[site.names.map(clean).join(' / '), site.key, ...from(place, site), ...facts(site.max_depth_m, site.types)].join(' · ')}`);
      out.push(`  node scripts/research/places.mjs answer ${q(place.id)} ${q(site.key)} yes${where(isOurs)}`);
    }
    if (candidates.length > MAX_CANDIDATES) out.push(`  and ${candidates.length - MAX_CANDIDATES} more`);
    for (const site of rivals.slice(0, MAX_CANDIDATES)) out.push(`  not within reach of all: ${[site.names.map(clean).join(' / '), site.key, ...from(place, site)].join(' · ')}`);
    out.push('');
  }
  return out.join('\n').trimEnd();
}

// ---- the placed sites -----------------------------------------------------------------------

const allNames = (...names) => [...new Set(names.flatMap((name) => (name ?? '').split(';')).map((name) => name.trim()).filter(Boolean))];

// A place that turned out to be no dive site places none: a lighthouse is not the *Lighthouse* a centre
// dives. One where diving is banned is still the site.
const isNoSite = (result) => result.verdict === 'no' && result.notice !== 'prohibited';

/** The queue's sites, but for those whose result says that they are none. */
export function placedFromQueue(queue, results = []) {
  const none = new Set(results.filter(isNoSite).map(({ key }) => key));
  return queue.filter(({ key }) => !none.has(key)).map(({ key, name, lat, lon, tags = {} }) => ({ key, names: allNames(name, ...altNames(tags)), lat, lon, max_depth_m: maxDepthM(tags)?.value ?? null, types: siteTypesOf(tags).value }));
}

/** The finished results' sites, by the same rule. */
export const placedFromResults = (results) =>
  results
    .filter((result) => !isNoSite(result))
    .map(({ key, osm, compact }) => ({
      key,
      names: allNames(compact.name, nameOf(osm.tags ?? {}), osm.name, ...altNames(osm.tags ?? {}), ...compact.alt_names),
      lat: osm.lat,
      lon: osm.lon,
      max_depth_m: compact.max_depth_m,
      types: compact.site_types,
    }));

/** Every site we know of, once: a finished result, else its queue entry. */
export function knownSites(queue, results) {
  const finished = placedFromResults(results);
  const keys = new Set(finished.map(({ key }) => key));
  return [...finished, ...placedFromQueue(queue, results).filter(({ key }) => !keys.has(key))];
}

function placedRow(row, i) {
  const wrong = (field, what) => new Error(`row ${i + 1}: ${field} ${what}`);
  const { key, name, alt_names = [], lat, lon, max_depth_m = null, types = [] } = row ?? {};
  if (typeof key !== 'string' || !PLACED_KEY.test(key)) throw wrong('key', 'must be a source and an id, as in osm:node/123 or catalogue:blue_hole');
  if (typeof name !== 'string' || name.trim() === '') throw wrong('name', 'must be a non-empty string');
  if (!Array.isArray(alt_names) || !alt_names.every((one) => typeof one === 'string')) throw wrong('alt_names', 'must be a list of names');
  if (!Number.isFinite(lat) || Math.abs(lat) > 90) throw wrong('lat', 'must be a latitude in degrees');
  if (!Number.isFinite(lon) || Math.abs(lon) > 180) throw wrong('lon', 'must be a longitude in degrees');
  return { key, names: allNames(name, ...alt_names), lat, lon, max_depth_m: Number.isFinite(max_depth_m) ? max_depth_m : null, types: Array.isArray(types) ? types.map(String) : [] };
}

/** Placed sites of any other source, `{ key, name, alt_names?, lat, lon }` each: a JSON list, or a JSON object a line. */
export function readPlacedFile(text) {
  let rows;
  try {
    rows = [JSON.parse(text)].flat();
  } catch {
    rows = text.split('\n').filter((line) => line.trim() !== '').map((line, i) => {
      try {
        return JSON.parse(line);
      } catch (error) {
        throw new Error(`line ${i + 1} is not JSON: ${error.message}`, { cause: error });
      }
    });
  }
  return rows.map(placedRow);
}

// ---- CLI ------------------------------------------------------------------------------------

const USAGE = 'usage: node scripts/research/places.mjs collect | match [--against queue|results|FILE] | answer <id> <key> yes|no [--against queue|results|FILE]  [--repo DIR]';

function save(repo, places) {
  const { places: folder } = repoPaths(repo);
  mkdirSync(folder, { recursive: true });
  for (const place of places) {
    const file = path.join(folder, `${place.id}.json`);
    const temp = `${file}.${process.pid}.tmp`;
    writeFileSync(temp, JSON.stringify(place, null, 2) + '\n');
    renameSync(temp, file);
  }
}

// The set a match is against, and what the queue and the results know whatever that is.
function placedIn(repo, against) {
  const [queue, results] = [readQueue(repo), readResults(repo)];
  const known = knownSites(queue, results);
  if (against === null) return { sites: known, known };
  if (against === 'queue') return { sites: placedFromQueue(queue, results), known };
  if (against === 'results') return { sites: placedFromResults(results), known };
  try {
    return { sites: readPlacedFile(readFileSync(against, 'utf8')), known };
  } catch (error) {
    throw new Error(`${against}: ${error.message}`, { cause: error });
  }
}

// A link says what it was made against; of a file, its name is enough.
const sourceName = (against) => (['queue', 'results'].includes(against) ? against : path.basename(against));

function runCollect(repo) {
  const { places, added, joined, updated, changed } = collect(readResults(repo, CENTRES), readPlaces(repo));
  save(repo, changed);
  const open = places.filter((place) => place.status === 'open').length;
  console.log(`${plural(places.length, 'place')}: ${added} new, ${joined} joined by another centre, ${updated} updated. ${open} open, ${places.length - open} linked.`);
  return 0;
}

function runMatch(repo, against, given) {
  const { sites, known } = placedIn(repo, against);
  const result = match(readPlaces(repo), sites, { at: new Date().toISOString(), against: sourceName(against), known });
  save(repo, result.linked.map(({ place }) => place));
  console.log(matchReport(result, { against: against === 'queue' ? null : against, repo: given }));
  return 0;
}

function runAnswer(repo, { id, key, word, against }) {
  const place = readPlaces(repo).find((one) => one.id === id);
  if (!place) throw new Error(`there is no place ${id} in ${repoPaths(repo).places}`);
  // A link holds what a `no` to it has to keep.
  const isLink = word === 'no' && place.link?.key === key;
  const site = isLink ? { ...place.link, names: [place.link.name] } : placedIn(repo, against).sites.find((one) => one.key === key);
  if (!site) throw new Error(`${key} is in ${against === null ? 'neither the queue nor the results' : `no row of ${against}`}: name what has it with --against`);
  const answered = answer(place, site, word, { at: new Date().toISOString(), against: against === null ? 'known' : sourceName(against) });
  save(repo, [answered]);
  console.log(word === 'yes' ? `${nameOfPlace(answered)} is linked to ${clean(answered.link.name)} (${key}).` : `${nameOfPlace(answered)} is not ${key}; it is not asked again.`);
  return 0;
}

function main(argv) {
  const valueOf = (flag) => {
    const i = argv.indexOf(flag);
    if (i < 0) return null;
    return argv[i + 1]?.startsWith('--') ? '' : (argv[i + 1] ?? '');
  };
  const against = valueOf('--against');
  const [command, id, key, word] = argv.filter((arg, i) => !arg.startsWith('--') && !['--against', '--repo'].includes(argv[i - 1]));
  const isAnswer = command === 'answer' && PLACE_ID.test(id ?? '') && PLACED_KEY.test(key ?? '') && ['yes', 'no'].includes(word);
  if (against === '' || !(command === 'collect' || command === 'match' || isAnswer)) {
    console.error(USAGE);
    return 2;
  }
  const repo = researchRepo({ argv, env: process.env, cwd: process.cwd() });
  try {
    if (command === 'collect') return runCollect(repo);
    return command === 'match' ? runMatch(repo, against ?? 'queue', valueOf('--repo')) : runAnswer(repo, { id, key, word, against });
  } catch (error) {
    console.error(error.message);
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main(process.argv.slice(2));
}
