// The columns the catalogue import owns, and how it compares two values of one (#76 step 3).
//
// The import writes these and nothing else. `salinity` is not among them: #53's rule derives it on
// the phone from the water body, so an imported site leaves it null. `created_by`, `merged_into` and
// `deleted_at` are not the import's either — only the reset clears the last two.

export const SITE_FIELDS = [
  'name',
  'location',
  'country',
  'description',
  'alt_names',
  'min_depth_m',
  'max_depth_m',
  'entry',
  'site_types',
  'suitable_for',
  'water_body',
  'altitude_m',
  'wreck_name',
  'wreck_sunk_year',
  'research',
  'notice',
  'region_id',
  'source',
  'status',
];

export const CENTRE_FIELDS = [
  'name',
  'location',
  'country',
  'description',
  'website',
  'phone',
  'email',
  'address',
  'opening_hours',
  'services',
  'agencies',
  'source',
  'status',
];

/**
 * What a suggestion may propose (#54): file 6's `suggestible_fields`, in the import's names, so
 * `location` stands for its `latitude`/`longitude` pair. A disagreement on any other field is listed
 * and held, never filed. `salinity` is on the server's list but is not the import's (above), so it
 * never comes up. plan.test.mjs reads file 6 and holds these to it.
 */
export const SITE_SUGGESTIBLE = [
  'name',
  'country',
  'location',
  'salinity',
  'water_body',
  'entry',
  'max_depth_m',
  'altitude_m',
  'site_types',
  'suitable_for',
  'alt_names',
  'description',
  'wreck_name',
  'wreck_sunk_year',
];

export const CENTRE_SUGGESTIBLE = [
  'name',
  'country',
  'location',
  'website',
  'address',
  'phone',
  'email',
  'opening_hours',
  'services',
  'agencies',
  'description',
];

/**
 * What research may fill in on a place a diver added (#148): never its name, position, country or
 * status, which are the diver's and the admin's, nor what only the import writes (`source`).
 */
export const FOUND_FIELDS = [
  'description',
  'alt_names',
  'max_depth_m',
  'min_depth_m',
  'entry',
  'site_types',
  'suitable_for',
  'water_body',
  'wreck_sunk_year',
  'research',
  'notice',
  'region_id',
];

/** What the research of a dive centre may fill in (#236): its contacts, and what it offers. Nothing else is taken from it. */
export const CENTRE_FOUND = ['website', 'phone', 'email', 'address', 'opening_hours', 'services', 'agencies'];

/**
 * The provenance words that say what somebody found out or decided about a place, not where it came from
 * (#236): a place is imported when a row of any other source names it. A place a diver added has research's
 * alone once it was marked (#148).
 */
export const NOT_A_SOURCE = ['research', 'centre_research', 'owner'];

/** @param {'dive_sites' | 'dive_centers'} table */
export const suggestibleOf = (table) => (table === 'dive_sites' ? SITE_SUGGESTIBLE : CENTRE_SUGGESTIBLE);

/** Where a place is — research never changes these (DESIGN.md §5: it writes a review note instead). */
export const IDENTITY_FIELDS = ['location', 'country'];

/** The `jsonb` sets: NOT NULL, `[]` when empty. */
export const SET_FIELDS = ['alt_names', 'entry', 'site_types', 'services', 'agencies'];

/** @param {'dive_sites' | 'dive_centers'} table */
export const fieldsOf = (table) => (table === 'dive_sites' ? SITE_FIELDS : CENTRE_FIELDS);

const isPoint = (value) =>
  value !== null && typeof value === 'object' && typeof value.latitude === 'number' && typeof value.longitude === 'number';

const round7 = (n) => Math.round(n * 1e7) / 1e7;

/** Objects with their keys sorted, so two equal documents give one text. */
const canonical = (value) =>
  Array.isArray(value)
    ? value.map(canonical)
    : value !== null && typeof value === 'object'
      ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical(value[key])]))
      : value;

/**
 * Whether two values of one field are the same value. Null and undefined are both "no value"; a set
 * is equal in order (the order a source gave is the order shown); a point is equal to 7 decimals,
 * OSM's own precision, because PostGIS hands back a double that may differ in the last bit.
 */
export const sameValue = (a, b) => {
  if (a === null || a === undefined || b === null || b === undefined) {
    return (a === null || a === undefined) && (b === null || b === undefined);
  }
  if (isPoint(a) && isPoint(b)) return round7(a.latitude) === round7(b.latitude) && round7(a.longitude) === round7(b.longitude);
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((item, i) => sameValue(item, b[i]));
  }
  if (typeof a === 'object' || typeof b === 'object') return JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
  return a === b;
};

/** Whether a value is spelled as a country's two-letter code; not whether the country exists. */
export const isCountryCode = (value) => typeof value === 'string' && /^[A-Z]{2}$/.test(value);
