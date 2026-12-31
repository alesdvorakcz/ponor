// Which OpenStreetMap features count as Ponor dive centres and dive sites (#76).
//
// The rule measured on 2026-11-30 and recorded in DESIGN.md §5. It sorts one element's tags
// into four classes:
//   centre           a dive centre or shop
//   site             a place tagged for diving
//   wreck_candidate  a named wreck with no diving tag whose charted depth is within 40 m,
//                    imported only once research confirms divers go there
//   skip             everything else: springboard diving, pools, and charted wrecks that are
//                    unnamed, deeper than 40 m or have no charted depth at all
// No network and no state, so `measure.mjs` and the import can share it.

const SCUBA_SPORTS = new Set(['scuba_diving', 'free_diving', 'freediving', 'snorkeling', 'snorkelling']);

// Keys that describe what a centre sells or teaches. A dive spot carries none of them.
const CENTRE_KEYS = [
  'scuba_diving:courses',
  'scuba_diving:rental',
  'scuba_diving:filling',
  'scuba_diving:air_filling',
  'scuba_diving:nitrox_filling',
  'scuba_diving:repair',
  'scuba_diving:education',
  'scuba_diving:organization',
];

// A street address or a way to call: something you visit or ring, not something you dive.
const CONTACT_KEYS = ['phone', 'contact:phone', 'email', 'contact:email', 'addr:street', 'addr:full'];

// With a diving sport these name an organisation, not a place in the water: a club, a sports
// centre (often a pool-based club), a shop or office, or a dive resort.
const isBusiness = (tags) =>
  tags.club !== undefined ||
  tags.shop !== undefined ||
  tags.office !== undefined ||
  tags.craft !== undefined ||
  tags.leisure === 'sports_centre' ||
  tags.tourism === 'hotel' ||
  tags.tourism === 'guest_house';

const WRECK_DEPTH_KEYS =['depth', 'wreck:depth', 'seamark:wreck:depth'];
const WRECK_CANDIDATE_MAX_DEPTH_M = 40;

const sportValues = (tags) =>
  (tags.sport ?? '')
    .split(';')
    .map((value) => value.trim())
    .filter(Boolean);

const isScuba = (tags) =>
  sportValues(tags).some((value) => SCUBA_SPORTS.has(value)) ||
  Object.keys(tags).some((key) => key.startsWith('scuba_diving'));

const isDiveSpot = (tags) => tags['scuba_diving:divespot'] !== undefined && tags['scuba_diving:divespot'] !== 'no';

const isWreck = (tags) => tags.historic === 'wreck' || tags['seamark:type'] === 'wreck';

/** The first number in a charted depth tag, as metres below the surface; null when there is none. */
const chartedDepthM = (tags) => {
  for (const key of WRECK_DEPTH_KEYS) {
    const match = /-?\d+(?:\.\d+)?/.exec(tags[key] ?? '');
    if (match) return Math.abs(Number(match[0]));
  }
  return null;
};

/** The element's name: `name`, else the diving-specific `scuba_diving:name`, else null. */
export const displayName = (tags) => tags.name ?? tags['scuba_diving:name'] ?? null;

/**
 * A wreck with a name, whatever its charted depth. Most are no candidates (`skip`), as nobody has said that
 * people dive there; the import takes one all the same once research has read about it (#236).
 */
export const isNamedWreck = (tags) => isWreck(tags) && displayName(tags) !== null;

/** @returns {'centre' | 'site' | 'wreck_candidate' | 'skip'} */
export const classifyOsmTags = (tags) => {
  // A pool is a pool, even a deep one tagged as a dive spot or one with an address: only an
  // explicit dive centre or shop in it counts.
  if (tags.leisure === 'swimming_pool') {
    return tags.amenity === 'dive_centre' || tags.shop === 'scuba_diving' ? 'centre' : 'skip';
  }
  const divespot = isDiveSpot(tags);
  if (!divespot) {
    if (tags.amenity === 'dive_centre' || tags.shop === 'scuba_diving') return 'centre';
    if (CENTRE_KEYS.some((key) => key in tags)) return 'centre';
    if (isScuba(tags) && isBusiness(tags)) return 'centre';
    if (
      isScuba(tags) &&
      CONTACT_KEYS.some((key) => key in tags) &&
      tags.tourism !== 'attraction' &&
      tags.natural === undefined
    ) {
      return 'centre';
    }
  }
  if (divespot) return 'site';
  if (tags['scuba_diving:divespot'] === 'no') return 'skip';
  if (isScuba(tags)) return 'site';
  if (isNamedWreck(tags)) {
    const depth = chartedDepthM(tags);
    if (depth !== null && depth <= WRECK_CANDIDATE_MAX_DEPTH_M) return 'wreck_candidate';
  }
  return 'skip';
};
