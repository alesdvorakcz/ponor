// What each source says about a place, as plain values in the import's columns (#76 step 3).
//
// OpenStreetMap gives every place its name, position and country, and what its tags map to
// (scripts/osm/README.md, `map.mjs`); `source` says the place came from it (#93). Research gives a
// researched site its compact fields, verdict, notice and region (#91), and a corrected name where
// OSM's is wrong (#118). A place goes by OSM's name in Latin letters, else by its English one (#120,
// `nameOf`). `overlay` puts them together the way DESIGN.md §5 decides: research wins, except over
// position and country, and a research value that is empty means research found nothing, not that
// the place has nothing — so OSM's value stays.
import { displayName } from '../osm/classify.mjs';
import {
  addressOf,
  agenciesOf,
  altNames,
  emailOf,
  entryOf,
  inLatinLetters,
  maxDepthM,
  nameOf,
  openingHoursOf,
  phoneOf,
  servicesOf,
  siteTypesOf,
  waterBodyOf,
  websiteOf,
  wreckSunkYear,
} from '../osm/map.mjs';
import { position } from '../osm/overpass.mjs';
import { spelling } from '../research/text.mjs';
import { countryAt } from './country.mjs';
import { CENTRE_FOUND, FOUND_FIELDS, IDENTITY_FIELDS } from './fields.mjs';

const trimmed = (value) => (typeof value === 'string' && value.trim() !== '' ? value.trim() : null);

/** `ele`, a plain number of metres; anything else is no value. */
const altitudeM = (tags) => {
  const ele = (tags.ele ?? '').trim();
  return /^-?\d+(?:\.\d+)?$/.test(ele) ? Number(ele) : null;
};

/**
 * One OSM element's values. `kind` is `classifyOsmTags`' answer; a `wreck_candidate` becomes a site.
 * The caller has already left out elements with no name or no position. `ownName` is OSM's own name,
 * which is not the place's when that is in another script (#120): research keeps it as another name.
 * @returns {{ table: 'dive_sites' | 'dive_centers', sourceId: string, values: object, ownName: string | null }}
 */
export const osmValues = (element, kind) => {
  const tags = element.tags ?? {};
  const at = position(element);
  const location = { latitude: at.latitude, longitude: at.longitude };
  const ownName = trimmed(displayName(tags));
  const common = {
    name: trimmed(nameOf(tags)),
    location,
    country: countryAt(location.latitude, location.longitude),
    description: trimmed(tags.description),
  };
  const sourceId = `${element.type}/${element.id}`;
  if (kind === 'centre') {
    return {
      table: 'dive_centers',
      sourceId,
      ownName,
      values: {
        ...common,
        website: websiteOf(tags),
        phone: phoneOf(tags),
        email: emailOf(tags),
        address: addressOf(tags),
        opening_hours: openingHoursOf(tags),
        services: servicesOf(tags),
        agencies: agenciesOf(tags),
        source: 'osm',
        status: 'active',
      },
    };
  }
  const siteTypes = siteTypesOf(tags).value;
  return {
    table: 'dive_sites',
    sourceId,
    ownName,
    values: {
      ...common,
      alt_names: altNames(tags),
      min_depth_m: null,
      max_depth_m: maxDepthM(tags)?.value ?? null,
      entry: entryOf(tags).value,
      site_types: siteTypes,
      suitable_for: null,
      water_body: waterBodyOf(tags)?.value ?? null,
      altitude_m: altitudeM(tags),
      wreck_name: siteTypes.includes('wreck') ? common.name : null,
      wreck_sunk_year: wreckSunkYear(tags)?.value ?? null,
      // OSM took these rows in bulk from dive-links.com; they stay unclear until research confirms
      // them from other sources (the owner's call, DESIGN.md §5).
      research: (tags.source ?? '').includes('dive-links.com') ? 'unclear' : null,
      notice: null,
      region_id: null,
      source: 'osm',
      status: 'active',
    },
  };
};

/**
 * What a place of another source (others.mjs) is before research: the list's name and position, and the
 * country they lie in. Its region is the caller's to add. It is a wreck by name where research calls it one,
 * as an OpenStreetMap wreck is by its tags.
 */
export const otherValues = ({ source, name, lat, lon }, result) => ({
  name: trimmed(name),
  location: { latitude: lat, longitude: lon },
  country: countryAt(lat, lon),
  description: null,
  alt_names: [],
  min_depth_m: null,
  max_depth_m: null,
  entry: [],
  site_types: [],
  suitable_for: null,
  water_body: null,
  altitude_m: null,
  wreck_name: result?.compact.site_types.includes('wreck') ? trimmed(name) : null,
  wreck_sunk_year: null,
  research: null,
  notice: null,
  region_id: null,
  source,
  status: 'active',
});

/** Which of two results of one place counts, either of them null: a verified one, then the newer. */
export const betterResult = (a, b) => {
  if (a === null || b === null) return a ?? b;
  const [first, second] = [a, b].map(({ verdict }) => verdict === 'verified');
  if (first !== second) return first ? a : b;
  return new Date(b.researched_at) > new Date(a.researched_at) ? b : a;
};

/**
 * A result of a site the queue did not hold, read as what it is. The admin marks such a site when OSM has
 * it no longer, or has had it only since the queue was built (#148): it is then researched by the name the
 * place goes by here, and its result has no tags. So the name in it is not OSM's, and saying nothing about
 * it takes nothing back: `given`, the name research gave the place before (or none), still stands.
 */
export const restated = (result, given) =>
  Object.keys(result.osm.tags ?? {}).length > 0
    ? result
    : { ...result, osm: { ...result.osm, name: null }, compact: { ...result.compact, name: result.compact.name ?? given ?? null } };

/** OSM's own name in another script, where only its last values are left: one of the other names of a place that went by its English one (#120). */
export const ownNameIn = ({ name, alt_names: others }) =>
  name && inLatinLetters(name) ? ((others ?? []).find((other) => !inLatinLetters(other)) ?? null) : null;

/** The name the place went by when it was researched: its OSM tags then, read as `osmValues` reads them now. */
const nameSeen = (result) => trimmed(nameOf(result.osm.tags ?? {})) ?? trimmed(result.osm.name);

/**
 * The name research gives the place; null when it gives none. One that is the name the place went by
 * corrects nothing: before #120 research gave a place named in another script its English name so.
 */
const correction = (result) => {
  const name = result?.compact.name ?? null;
  return name === null || spelling(name) === spelling(nameSeen(result) ?? '') ? null : name;
};

/**
 * Research's other names. Under a corrected name OSM's name is the first of them, so the place is still
 * found by it, and OSM's others stay where research found none. OSM's own name in another script
 * (`ownName`) is one too, wherever research found others. The place's name is not one.
 */
const otherNames = (compact, name, osm, ownName) => {
  const shown = name ?? osm?.name ?? null;
  const own = ownName === null ? [] : [ownName];
  let names;
  if (name !== null) names = [osm.name, ...own, ...(compact.alt_names.length > 0 ? compact.alt_names : osm.alt_names)];
  else if (compact.alt_names.length > 0) names = [...own, ...compact.alt_names];
  else return [];
  const seen = new Set(shown === null ? [] : [spelling(shown)]);
  return names.filter((other) => {
    const spelled = spelling(other);
    if (seen.has(spelled)) return false;
    seen.add(spelled);
    return true;
  });
};

/**
 * The fields whose research value is put together from OSM's own, not found by research: a corrected
 * wreck's name; the other names under a corrected name where research found none; and the other names
 * of a place that went by its English name, which hold OSM's own (#120). OSM changing them contradicts
 * nothing. Without a result (it is being researched again) only the first is known.
 */
export const builtFromOsm = (result) => {
  if (!result) return ['wreck_name'];
  const own = trimmed(displayName(result.osm.tags ?? {}));
  const othersFromOsm = correction(result) !== null && result.compact.alt_names.length === 0;
  return othersFromOsm || (own !== null && own !== nameSeen(result)) ? ['wreck_name', 'alt_names'] : ['wreck_name'];
};

/** The OSM name a result corrects, as the import stores a name; undefined when it corrects none, null when it does not know it (`restated`). */
export const correctedFrom = (result) => (correction(result) === null ? undefined : nameSeen(result));

/**
 * One research result's values. `regionIds` are the regions in `regions.json`: a region the list does
 * not hold (or a proposal) sets none. `osm` and `ownName` are what `osmValues` says about the same
 * place. A verdict of `no` hides the place (DESIGN.md §5) — unless diving there is banned: §10 says a
 * ban is shown, not hidden, so such a place stays with its notice and no research word (#93).
 */
export const researchValues = (result, regionIds, osm, ownName = null) => {
  const { compact } = result;
  // Results from before #118 have no name.
  const name = correction(result);
  return {
    sourceId: result.key.replace(/^osm:/, ''),
    verdict: result.verdict,
    values: {
      name,
      description: compact.description?.text ?? null,
      alt_names: otherNames(compact, name, osm, ownName),
      min_depth_m: compact.min_depth_m,
      max_depth_m: compact.max_depth_m,
      entry: compact.entry,
      site_types: compact.site_types,
      suitable_for: compact.suitable_for,
      water_body: compact.water_body,
      // OSM's wreck has the place's name as its own (`osmValues`), so it is corrected with it.
      wreck_name: name !== null && osm.wreck_name !== null ? name : null,
      wreck_sunk_year: compact.wreck_sunk_year,
      // §6's vocabulary is verified · unclear: a `no` is said by hiding the place, not by a third word.
      research: result.verdict === 'no' ? null : result.verdict,
      notice: result.notice,
      region_id: result.region.id !== null && regionIds.has(result.region.id.toLowerCase()) ? result.region.id.toLowerCase() : null,
      status: result.verdict === 'no' && result.notice !== 'prohibited' ? 'hidden' : 'active',
    },
  };
};

/**
 * What one research result says about a place a diver added (#148), whose name is `name`: the fields
 * research may fill in there. The place keeps its name, so another one is `correctName`'s to tell.
 */
export const foundValues = (result, regionIds, name) => {
  const place = { name, alt_names: [], wreck_name: null };
  const { values } = researchValues(result, regionIds, place);
  return {
    ...Object.fromEntries(FOUND_FIELDS.map((f) => [f, values[f]])),
    alt_names: otherNames(result.compact, null, place, null),
  };
};

/** The name research says a place has, where that is not `name`; null when it says nothing else. */
export const correctName = (result, name) => {
  const right = correction(result);
  return right === null || spelling(right) === spelling(name ?? '') ? null : right;
};

const isEmpty = (value) => value === null || value === undefined || (Array.isArray(value) && value.length === 0);

/**
 * Research's word on the place, which research decides even when it has none to give: OSM's dive-links
 * `unclear` stands for a place research has not read, and once it has, its verdict replaces the mark —
 * a `no` with none (DESIGN.md §10; the session's call, #93, 2026-12-04).
 */
const RESEARCH_DECIDES = ['research'];

/**
 * OSM's values with research's laid over them: research wins where it found something, never over
 * position and country, and its verdict word always (`RESEARCH_DECIDES`).
 */
export const overlay = (osm, research) => {
  if (research === null || research === undefined) return osm;
  const out = { ...osm };
  for (const [field, value] of Object.entries(research)) {
    if (IDENTITY_FIELDS.includes(field)) continue;
    if (isEmpty(value) && !RESEARCH_DECIDES.includes(field)) continue;
    out[field] = value ?? null;
  }
  return out;
};

/**
 * OpenStreetMap's values of a centre with the layer research has over them (centres.mjs): the fields it filled,
 * and its services and agencies after OpenStreetMap's own.
 */
const centreOverlay = (osm, found) => {
  const out = { ...osm };
  // What else its row remembers is no value of the centre (`read_on`: centres.mjs).
  for (const [field, value] of Object.entries(found ?? {})) {
    if (isEmpty(value) || !CENTRE_FOUND.includes(field)) continue;
    out[field] = Array.isArray(value) ? [...new Set([...(osm[field] ?? []), ...value])] : value;
  }
  return out;
};

/** A place's source with research laid over it, as each kind of place takes it. */
export const laid = (table, osm, research) => (table === 'dive_centers' ? centreOverlay(osm, research) : overlay(osm, research));

/**
 * `values` with what the owner decided laid over them; a field the owner said nothing of is not in `owner`.
 * What else their row remembers (`pin_from`, `said`, `dived`: beside.mjs) is no value of the place.
 */
const REMEMBERED = ['pin_from', 'said', 'dived'];
export const withOwner = (values, owner) => ({
  ...values,
  ...Object.fromEntries(Object.entries(owner ?? {}).filter(([field, value]) => !REMEMBERED.includes(field) && !isEmpty(value))),
});
