// The OpenStreetMap tag → field mapping of README.md ("Tag → field mapping", sites and centres), as
// code: research reads a site's OSM values as one of its sources, and the import (#76 step 3,
// scripts/catalogue/) writes the same values into rows. The README is the authority for each rule. A field with no clean mapping is
// null or empty, never guessed. No network and no state.
import { displayName } from './classify.mjs';

const FEET_TO_M = 0.3048;

/** Splits a tag value, trims, drops blanks. */
const tokens = (value, separator) =>
  (value ?? '')
    .split(separator)
    .map((token) => token.trim().toLowerCase())
    .filter(Boolean);

const present = (tags, key) => typeof tags[key] === 'string' && tags[key].trim() !== '';

// ---- name -----------------------------------------------------------------------------------

// A letter of any script but Latin. Accents, digits and marks are not letters of another script.
const OTHER_SCRIPT = /[^\P{L}\p{Script=Latin}]/u;

/** Whether a diver who reads Latin letters can read it: no letter of another script in it. */
export const inLatinLetters = (text) => !OTHER_SCRIPT.test(text);

/**
 * The name a place goes by (#120): OSM's own when it is in Latin letters, else its English one
 * (`name:en`) when that is, else OSM's own. Null when OSM has none.
 */
export const nameOf = (tags) => {
  const own = displayName(tags)?.trim() || null;
  const english = (tags['name:en'] ?? '').trim();
  if (own !== null && !inLatinLetters(own) && english !== '' && inLatinLetters(english)) return english;
  return own;
};

// ---- other names ----------------------------------------------------------------------------

const ALT_NAME_KEYS = ['alt_name', 'name:en', 'loc_name', 'int_name', 'short_name', 'old_name', 'official_name'];

/**
 * The other names with the tag each came from: split on `;`, without the name itself or repeats.
 * OSM's own name leads them when the place goes by its English one.
 */
const altNameEntries = (tags) => {
  const seen = new Set([(nameOf(tags) ?? '').toLowerCase()]);
  const ownKey = tags.name === undefined ? 'scuba_diving:name' : 'name';
  return [ownKey, ...ALT_NAME_KEYS].flatMap((key) =>
    (key === ownKey ? [tags[key] ?? ''] : (tags[key] ?? '').split(';')).map((name) => ({ name: name.trim(), tag: `${key}=${tags[key]}` })),
  ).filter(({ name }) => name !== '' && !seen.has(name.toLowerCase()) && seen.add(name.toLowerCase()));
};

export const altNames = (tags) => altNameEntries(tags).map(({ name }) => name);

// ---- depth ----------------------------------------------------------------------------------

const NUMBER = String.raw`\d+(?:\.\d+)?`;
// One number or a range (`5-30`, `8,24`, `15;30`), then an optional unit. A leading `>`, a sign
// or any other text does not match, so such a value is empty rather than a guess.
const DEPTH = new RegExp(String.raw`^(${NUMBER}(?:\s*[-–;,]\s*${NUMBER})*)\s*(m|metre|metres|meter|meters|ft|feet|')?$`);

const parseDepthM = (raw) => {
  const match = DEPTH.exec(raw.trim().toLowerCase());
  if (match === null) return null;
  const larger = Math.max(...match[1].match(new RegExp(NUMBER, 'g')).map(Number));
  const feet = ['ft', 'feet', "'"].includes(match[2]);
  return feet ? Math.round(larger * FEET_TO_M * 10) / 10 : larger;
};

const isWreck = (tags) => tags.historic === 'wreck' || tags['seamark:type'] === 'wreck';

/** The first depth tag that is present decides; a wreck also reads `depth`. */
export const maxDepthM = (tags) => {
  const keys = ['scuba_diving:maxdepth', 'scuba_diving:depth', ...(isWreck(tags) ? ['depth'] : [])];
  const key = keys.find((candidate) => present(tags, candidate));
  if (key === undefined) return null;
  const value = parseDepthM(tags[key]);
  return value === null ? null : { value, tag: `${key}=${tags[key]}` };
};

// ---- entry ----------------------------------------------------------------------------------

const ENTRY = new Map([
  ['boat', 'boat'],
  ...['shore', 'stair', 'stairs', 'steps', 'pier', 'ladder', 'stone', 'stones'].map((word) => [word, 'shore']),
]);

/** Distinct values in order of appearance, each with the tag that first gave it. */
const collect = (found) => {
  const value = [];
  const tags = [];
  for (const [member, tag] of found) {
    if (member !== undefined && !value.includes(member)) {
      value.push(member);
      tags.push(tag);
    }
  }
  return { value, tags };
};

/** The `x` of every `<prefix>x=yes` tag. */
const yesKeys = (tags, prefix) =>
  Object.keys(tags)
    .filter((key) => key.startsWith(prefix) && tags[key] === 'yes')
    .map((key) => [key.slice(prefix.length), `${key}=yes`]);

export const entryOf = (tags) =>
  collect([
    ...tokens(tags['scuba_diving:entry'], /[;,]|\bor\b/i).map((word) => [ENTRY.get(word), `scuba_diving:entry=${tags['scuba_diving:entry']}`]),
    ...yesKeys(tags, 'scuba_diving:entry:').map(([word, tag]) => [ENTRY.get(word.toLowerCase()), tag]),
  ]);

// ---- site types and water body --------------------------------------------------------------

/** Every diving type word with its tag, before it is mapped to a vocabulary value. */
const typeWords = (tags) => [
  ...tokens(tags['scuba_diving:type'], /[;,]/).map((word) => [word, `scuba_diving:type=${tags['scuba_diving:type']}`]),
  ...yesKeys(tags, 'scuba_diving:type:').map(([word, tag]) => [word.toLowerCase(), tag]),
];

const SITE_TYPE = new Map([
  ['wreck', 'wreck'],
  ['reef', 'reef'],
  ['reef:sand', 'reef'],
  ['artificial_reef', 'reef'],
  ['wall', 'wall'],
  ['drift', 'drift'],
]);

export const siteTypesOf = (tags) =>
  collect([
    ...typeWords(tags).map(([word, tag]) => [SITE_TYPE.get(word), tag]),
    tags.historic === 'wreck' ? ['wreck', 'historic=wreck'] : [],
    tags['seamark:type'] === 'wreck' ? ['wreck', 'seamark:type=wreck'] : [],
    tags.natural === 'reef' ? ['reef', 'natural=reef'] : [],
  ]);

const WATER = new Map([
  ['lake', 'lake'],
  ['pond', 'lake'],
  ['reservoir', 'lake'],
  ['basin', 'lake'],
  ['river', 'river'],
  ['quarry', 'quarry'],
]);

export const waterBodyOf = (tags) => {
  const water = WATER.get(tags.water);
  if (water !== undefined) return { value: water, tag: `water=${tags.water}` };
  if (tags.landuse === 'quarry') return { value: 'quarry', tag: 'landuse=quarry' };
  const quarry = typeWords(tags).find(([word]) => word === 'quarry');
  if (quarry) return { value: 'quarry', tag: quarry[1] };
  if (tags.natural === 'cave_entrance') return { value: 'cave', tag: 'natural=cave_entrance' };
  if (tags.natural === 'reef') return { value: 'ocean', tag: 'natural=reef' };
  return null;
};

// ---- wreck year -----------------------------------------------------------------------------

/** The four-digit year in `wreck:date_sunk` (`1942`, `2006-08-12`, `9 June 1940`). */
export const wreckSunkYear = (tags) => {
  const year = /(?<!\d)(\d{4})(?!\d)/.exec(tags['wreck:date_sunk'] ?? '');
  return year === null ? null : { value: Number(year[1]), tag: `wreck:date_sunk=${tags['wreck:date_sunk']}` };
};

// ---- all of it ------------------------------------------------------------------------------

/** One fact per mapped value, for research's quote check: `{ field, value, evidence }`. */
export const osmFacts = (tags) => {
  const facts = [];
  const add = (field, value, evidence) => facts.push({ field, value, evidence });
  const depth = maxDepthM(tags);
  if (depth) add('max_depth_m', depth.value, depth.tag);
  const entry = entryOf(tags);
  entry.value.forEach((value, i) => add('entry', value, entry.tags[i]));
  const types = siteTypesOf(tags);
  types.value.forEach((value, i) => add('site_types', value, types.tags[i]));
  const water = waterBodyOf(tags);
  if (water) add('water_body', water.value, water.tag);
  const year = wreckSunkYear(tags);
  if (year) add('wreck_sunk_year', year.value, year.tag);
  for (const { name, tag } of altNameEntries(tags)) add('alt_name', name, tag);
  return facts;
};

// ---- centres --------------------------------------------------------------------------------

/** The first of `keys` that holds a non-blank value, trimmed; null when none does. */
const firstOf = (tags, keys) => {
  const key = keys.find((candidate) => present(tags, candidate));
  return key === undefined ? null : tags[key].trim();
};

export const websiteOf = (tags) => firstOf(tags, ['website', 'contact:website', 'url']);

/** As written: OSM separates several numbers with `;`, and every one of them is kept. */
export const phoneOf = (tags) => firstOf(tags, ['phone', 'contact:phone']);

export const emailOf = (tags) => firstOf(tags, ['email', 'contact:email']);

/** `addr:full`, else *street housenumber, postcode city* from the parts that are there. */
export const addressOf = (tags) => {
  const full = firstOf(tags, ['addr:full']);
  if (full !== null) return full;
  const part = (key) => firstOf(tags, [key]);
  const street = [part('addr:street') ?? part('addr:place'), part('addr:housenumber')].filter(Boolean).join(' ');
  const city = [part('addr:postcode'), part('addr:city')].filter(Boolean).join(' ');
  const line = [street, city].filter(Boolean).join(', ');
  return line === '' ? null : line;
};

export const openingHoursOf = (tags) => firstOf(tags, ['opening_hours']);

/** Each service once, in this order, when any of its keys says `yes`. */
const SERVICES = [
  ['courses', ['scuba_diving:courses', 'scuba_diving:education']],
  ['rental', ['scuba_diving:rental']],
  ['air', ['scuba_diving:air_filling', 'scuba_diving:filling']],
  ['nitrox', ['scuba_diving:nitrox_filling']],
  ['trimix', ['scuba_diving:trimix_filling']],
  ['repair', ['scuba_diving:repair']],
];

export const servicesOf = (tags) =>
  SERVICES.filter(([, keys]) => keys.some((key) => tags[key]?.trim().toLowerCase() === 'yes')).map(([service]) => service);

const AGENCIES = new Map([
  ...['padi', 'ssi', 'cmas', 'naui', 'bsac', 'raid', 'gue', 'iantd'].map((name) => [name, name]),
  ['sdi', 'sdi_tdi'],
  ['tdi', 'sdi_tdi'],
]);

/** Known agencies by name, SDI or TDI as `sdi_tdi`, anything else as `other` — each once, in order. */
export const agenciesOf = (tags) => [
  ...new Set(tokens(tags['scuba_diving:organization'], /[,;/]/).map((word) => AGENCIES.get(word) ?? 'other')),
];
