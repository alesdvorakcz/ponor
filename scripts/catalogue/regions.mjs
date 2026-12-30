// The curated region list (#91) — `ponor-research/regions.json`, the master copy (the admin area, #56, does not
// edit regions) — and what loading it into `dive_regions` changes (#76 step 3).
//
// Every phone pulls `dive_regions` whole, so a region is upserted only when it changed, and one that
// left the file is retired with `deleted_at` (never deleted: a phone that pulled it would keep it for
// good) — and only once no place points at it. One that a place still points at is listed instead.
//
// A region's `areas` say which places lie in it. They stay in the file: phones get a site's region, not
// the outline it came from.
import { existsSync, readFileSync } from 'node:fs';

import { isCountryCode, sameValue } from './fields.mjs';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const numbers = (value, length) => Array.isArray(value) && value.length === length && value.every((n) => Number.isFinite(n));

const isBox = ([south, west, north, east]) =>
  south >= -90 && south < north && north <= 90 && west >= -180 && west < east && east <= 180;

/** A larger radius is metres written for kilometres; an area that large is a box. */
const MAX_CIRCLE_KM = 500;

const isCircle = ([latitude, longitude, km]) =>
  Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180 && km > 0 && km <= MAX_CIRCLE_KM;

const REGION_KEYS = ['id', 'name', 'countries', 'areas'];
const AREA_KEYS = ['box', 'circle', 'countries'];

const unknownKey = (object, known) => Object.keys(object).find((key) => !known.includes(key));

/**
 * What is wrong with an area, or null. An area is `{ box: [south, west, north, east] }` or
 * `{ circle: [latitude, longitude, km] }`, optionally with `countries`. A misspelled key is refused: read
 * as absent, it would widen the area (`country` for `countries`) and nothing in the report would show it.
 */
const areaProblem = (area) => {
  if (area === null || typeof area !== 'object' || Array.isArray(area)) return 'an area that is not a box or a circle';
  const extra = unknownKey(area, AREA_KEYS);
  if (extra !== undefined) return `an area with an unknown key, ${extra}`;
  const { box, circle, countries } = area;
  if ((box === undefined) === (circle === undefined)) return 'an area that is not a box or a circle';
  if (box !== undefined && !(numbers(box, 4) && isBox(box))) return 'a box that is not [south, west, north, east]';
  if (circle !== undefined && !(numbers(circle, 3) && isCircle(circle))) {
    return `a circle that is not [latitude, longitude, kilometres], at most ${MAX_CIRCLE_KM} km`;
  }
  if (countries === undefined) return null;
  if (!Array.isArray(countries) || countries.length === 0) return 'an area whose countries are not a list of codes';
  const bad = countries.find((code) => code !== null && !isCountryCode(code));
  return bad === undefined ? null : `an area with a country that is not a two-letter code, ${JSON.stringify(bad)}`;
};

/** What is wrong with a region's keys, countries or areas, or null. */
const regionProblem = (region) => {
  const extra = unknownKey(region, REGION_KEYS);
  if (extra !== undefined) return `an unknown key, ${extra}`;
  const { countries } = region;
  if (countries !== undefined && !(Array.isArray(countries) && countries.every(isCountryCode))) {
    return `countries that are not a list of two-letter codes, ${JSON.stringify(countries)}`;
  }
  if (region.areas === undefined) return null;
  if (!Array.isArray(region.areas)) return 'areas that are not a list';
  return region.areas.map(areaProblem).find((problem) => problem !== null) ?? null;
};

/**
 * The list in `file`. A research repo always holds one (`[]` when nothing is curated yet), so a missing
 * file means the wrong folder — and reading it as "no regions" would retire every region. Each id must
 * be a lower-case UUID, the spelling Postgres hands back: an upper-case one (macOS `uuidgen` prints
 * those) would never match what is stored, and every run would write the regions again.
 */
export const readRegions = (file) => {
  if (!existsSync(file)) throw new Error(`regions.json: not found in the research repo (${file})`);
  let list;
  try {
    list = JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    throw new Error(`regions.json: not JSON (${error.message.split('\n')[0]})`);
  }
  if (!Array.isArray(list) || !list.every((region) => typeof region?.id === 'string' && region.id !== '')) {
    throw new Error('regions.json: expected a list of { id, name, countries }, each with an id');
  }
  const bad = list.find((region) => !UUID.test(region.id));
  if (bad !== undefined) throw new Error(`regions.json: the id ${bad.id} is not a lower-case UUID`);
  const repeated = list.find((region, i) => list.findIndex((other) => other.id === region.id) !== i);
  if (repeated !== undefined) throw new Error(`regions.json: the id ${repeated.id} is used twice, the second time by ${repeated.name ?? 'a region without a name'}`);
  for (const region of list) {
    const problem = regionProblem(region);
    if (problem !== null) throw new Error(`regions.json: ${region.name ?? region.id} has ${problem}`);
  }
  return list.map(({ id, name, countries, areas }) => ({ id, name: name ?? null, countries: countries ?? [], areas: areas ?? [] }));
};

const EARTH_KM = 6371;

/** Kilometres from a position to a latitude and longitude (haversine). */
export const distanceKm = (a, latitude, longitude) => {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((latitude - a.latitude) * rad) / 2) ** 2 +
    Math.cos(a.latitude * rad) * Math.cos(latitude * rad) * Math.sin(((longitude - a.longitude) * rad) / 2) ** 2;
  return 2 * EARTH_KM * Math.asin(Math.sqrt(h));
};

/** Whether an area, a box or a circle, holds a location. */
export const holds = (area, location, country) => {
  if (area.countries !== undefined && !area.countries.includes(country)) return false;
  if (area.box !== undefined) {
    const [south, west, north, east] = area.box;
    return location.latitude >= south && location.latitude <= north && location.longitude >= west && location.longitude <= east;
  }
  const [latitude, longitude, km] = area.circle;
  return distanceKm(location, latitude, longitude) <= km;
};

/**
 * The id of the region a position lies in, or null. The list's order decides where areas overlap, so a
 * smaller region goes before the larger one around it. An area's `countries` keep it to places of those
 * countries (null: places with none) — how a coast is told from the lakes behind it.
 */
export const regionAt = (regions, location, country) =>
  regions.find((region) => region.areas.some((area) => holds(area, location, country)))?.id ?? null;

/**
 * @param {{ id: string, name: string | null, countries: string[] }[]} fileRegions
 * @param {Map<string, { name: string | null, countries: string[], deleted_at: unknown }>} stored
 * @param {Set<string>} referenced the region ids some place points at
 */
export const planRegions = (fileRegions, stored, referenced) => {
  const inFile = new Set(fileRegions.map((region) => region.id));
  const upserts = fileRegions.filter((region) => {
    const held = stored.get(region.id);
    return (
      held === undefined ||
      !sameValue(held.name, region.name) ||
      !sameValue(held.countries, region.countries) ||
      (held.deleted_at !== null && held.deleted_at !== undefined)
    );
  });
  const gone = [...stored].filter(([id, held]) => !inFile.has(id) && (held.deleted_at === null || held.deleted_at === undefined));
  return {
    upserts,
    retire: gone.filter(([id]) => !referenced.has(id)).map(([id]) => id),
    stillReferenced: gone.filter(([id]) => referenced.has(id)).map(([id]) => id),
  };
};

/**
 * The regions sites will point at once `plan` is written: the imported sites' region after the plan, and
 * whatever region a place with no provenance holds (the admin may have set one). Read before the plan,
 * the refs would keep a region the same run takes off its last site, and retire it only a run later.
 * A deleted or merged place is finished with: the plan leaves it as it is, and it keeps no region.
 */
export const regionRefsAfter = (plan, state) => {
  const refs = new Set(state.foreignRegionRefs ?? []);
  const updated = new Map(plan.updates.filter((row) => row.table === 'dive_sites').map((row) => [row.id, row.values]));
  for (const [id, place] of state.places) {
    if (place.table !== 'dive_sites') continue;
    if ((place.deleted_at !== null && place.deleted_at !== undefined) || place.values.status === 'merged') continue;
    const regionId = (updated.get(id) ?? place.values).region_id;
    if (regionId !== null && regionId !== undefined) refs.add(regionId);
  }
  for (const row of plan.inserts) {
    if (row.table === 'dive_sites' && row.values.region_id) refs.add(row.values.region_id);
  }
  return refs;
};
