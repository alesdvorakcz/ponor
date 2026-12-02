// What each source says about a place, as plain values in the import's columns (#76 step 3).
//
// OpenStreetMap gives every place its name, position and country, and what its tags map to
// (scripts/osm/README.md, `map.mjs`). Research gives a researched site its compact fields, verdict,
// notice and region (#91), and a corrected name where OSM's is wrong (#118). `overlay` puts them
// together the way DESIGN.md §5 decides: research wins, except over position and country, and a
// research value that is empty means research found nothing, not that the place has nothing — so
// OSM's value stays.
import { displayName } from '../osm/classify.mjs';
import {
  addressOf,
  agenciesOf,
  altNames,
  emailOf,
  entryOf,
  maxDepthM,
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
import { IDENTITY_FIELDS } from './fields.mjs';

const trimmed = (value) => (typeof value === 'string' && value.trim() !== '' ? value.trim() : null);

/** `ele`, a plain number of metres; anything else is no value. */
const altitudeM = (tags) => {
  const ele = (tags.ele ?? '').trim();
  return /^-?\d+(?:\.\d+)?$/.test(ele) ? Number(ele) : null;
};

/**
 * One OSM element's values. `kind` is `classifyOsmTags`' answer; a `wreck_candidate` becomes a site.
 * The caller has already left out elements with no name or no position.
 * @returns {{ table: 'dive_sites' | 'dive_centers', sourceId: string, values: object }}
 */
export const osmValues = (element, kind) => {
  const tags = element.tags ?? {};
  const at = position(element);
  const location = { latitude: at.latitude, longitude: at.longitude };
  const common = {
    name: trimmed(displayName(tags)),
    location,
    country: countryAt(location.latitude, location.longitude),
    description: trimmed(tags.description),
  };
  const sourceId = `${element.type}/${element.id}`;
  if (kind === 'centre') {
    return {
      table: 'dive_centers',
      sourceId,
      values: {
        ...common,
        website: websiteOf(tags),
        phone: phoneOf(tags),
        email: emailOf(tags),
        address: addressOf(tags),
        opening_hours: openingHoursOf(tags),
        services: servicesOf(tags),
        agencies: agenciesOf(tags),
        status: 'active',
      },
    };
  }
  const siteTypes = siteTypesOf(tags).value;
  return {
    table: 'dive_sites',
    sourceId,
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
      status: 'active',
    },
  };
};

/**
 * Research's other names. Under a corrected name OSM's own name is the first of them, so the place is
 * still found by it, and OSM's others stay where research found none. The corrected name is not one.
 */
const otherNames = (compact, name, osm) => {
  if (name === null) return compact.alt_names;
  const seen = new Set([spelling(name)]);
  return [osm.name, ...(compact.alt_names.length > 0 ? compact.alt_names : osm.alt_names)].filter((other) => {
    const spelled = spelling(other);
    if (seen.has(spelled)) return false;
    seen.add(spelled);
    return true;
  });
};

/**
 * The fields whose research value is put together from OSM's own, not found by research: a corrected
 * wreck's name, and the other names under a corrected name where research found none. OSM changing
 * them contradicts nothing. Without a result (it is being researched again) only the first is known.
 */
export const builtFromOsm = (result) =>
  result && result.compact.alt_names.length === 0 && (result.compact.name ?? null) !== null ? ['wreck_name', 'alt_names'] : ['wreck_name'];

/** The OSM name a result corrects, as the import stores a name; undefined when it corrects none. */
export const correctedFrom = (result) => ((result?.compact.name ?? null) === null ? undefined : trimmed(result.osm.name));

/**
 * One research result's values. `regionIds` are the regions in `regions.json`: a region the list does
 * not hold (or a proposal) sets none. `osm` is what `osmValues` says about the same place. A verdict of
 * `no` hides the place (DESIGN.md §5).
 */
export const researchValues = (result, regionIds, osm) => {
  const { compact } = result;
  // Results from before #118 have no name.
  const name = compact.name ?? null;
  return {
    sourceId: result.key.replace(/^osm:/, ''),
    verdict: result.verdict,
    values: {
      name,
      description: compact.description?.text ?? null,
      alt_names: otherNames(compact, name, osm),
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
      status: result.verdict === 'no' ? 'hidden' : 'active',
    },
  };
};

const isEmpty = (value) => value === null || value === undefined || (Array.isArray(value) && value.length === 0);

/** OSM's values with research's laid over them: research wins where it found something, never over position and country. */
export const overlay = (osm, research) => {
  if (research === null || research === undefined) return osm;
  const out = { ...osm };
  for (const [field, value] of Object.entries(research)) {
    if (IDENTITY_FIELDS.includes(field) || isEmpty(value)) continue;
    out[field] = value;
  }
  return out;
};
