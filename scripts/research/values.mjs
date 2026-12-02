// One value per field for the compact catalogue, every disputed value kept for the site page.
// Sources disagree on most numbers; the value most independent publishers agree on is the safest
// single answer, and the rest stay visible as variants instead of being silently dropped.
import { publisherOf } from './domains.mjs';

export const FIELDS = {
  number: ['min_depth_m', 'max_depth_m', 'visibility_min_m', 'visibility_max_m', 'water_temp_min_c', 'water_temp_max_c', 'wreck_sunk_year'],
  word: ['current', 'water_body'],
  set: ['site_types', 'entry', 'best_months'],
  verdict: ['is_dive_site', 'notice'],
  name: ['name'],
  text: ['history', 'highlight', 'hazard', 'difficulty_wording', 'region', 'alt_name', 'other'],
};

// The range each figure can take, so a slip (a lost minus, a year with a decimal) is refused, not
// published: depths and visibility are never negative, the water a diver is in lies between -5 and
// 40 °C, and a wreck's year is a whole year from 3000 BC (-3000; Roman and older wrecks are dived)
// to 2100. schema.json holds the same bounds.
export const NUMBER_BOUNDS = {
  min_depth_m: { min: 0 },
  max_depth_m: { min: 0 },
  visibility_min_m: { min: 0 },
  visibility_max_m: { min: 0 },
  water_temp_min_c: { min: -5, max: 40 },
  water_temp_max_c: { min: -5, max: 40 },
  wreck_sunk_year: { min: -3000, max: 2100, integer: true },
};

const RANGES = [
  ['min_depth_m', 'max_depth_m'],
  ['visibility_min_m', 'visibility_max_m'],
  ['water_temp_min_c', 'water_temp_max_c'],
];
const CURRENT_ORDER = ['none', 'mild', 'moderate', 'variable', 'strong'];
const KIND_RANK = ['official', 'wikipedia', 'wikivoyage', 'article', 'dive_centre', 'osm', 'other', 'directory'];

export const round = (v) => Math.round(v * 10) / 10;
const kindRank = (kind) => {
  const i = KIND_RANK.indexOf(kind);
  return i === -1 ? KIND_RANK.length : i;
};

// Positive when a should win over b among values tied on publisher count.
function tieBreak(field, a, b) {
  switch (field) {
    case 'max_depth_m':
    case 'min_depth_m':
      return a.value - b.value;
    case 'visibility_min_m':
    case 'visibility_max_m':
    case 'water_temp_min_c':
    case 'water_temp_max_c':
      return b.value - a.value;
    case 'current':
      return CURRENT_ORDER.indexOf(a.value) - CURRENT_ORDER.indexOf(b.value);
    case 'wreck_sunk_year':
      return kindRank(b.bestKind) - kindRank(a.bestKind) || b.value - a.value;
    default:
      return 0;
  }
}

const compareValues = (a, b) => (typeof a === 'number' ? a - b : a < b ? -1 : a > b ? 1 : 0);

// Facts of the field, joined to their source and grouped by value.
function group(field, facts, sourcesByN) {
  const isNumber = FIELDS.number.includes(field);
  const groups = new Map();
  for (const f of facts) {
    const source = sourcesByN.get(f.source);
    const value = isNumber ? round(f.value) : f.value;
    if (!groups.has(value)) groups.set(value, { value, publishers: new Set(), sources: new Set(), bestKind: 'directory' });
    const g = groups.get(value);
    g.publishers.add(publisherOf(source));
    g.sources.add(f.source);
    if (kindRank(source.kind) < kindRank(g.bestKind)) g.bestKind = source.kind;
  }
  return [...groups.values()];
}

function pickOne(field, facts, sourcesByN) {
  const site = facts.filter((f) => f.scope === 'site');
  const deciding = site.length ? site : facts;
  const groups = group(field, deciding, sourcesByN);
  if (!groups.length) return null;
  const top = Math.max(...groups.map((g) => g.publishers.size));
  const tied = groups.filter((g) => g.publishers.size === top);
  if (tied.length === 1) return tied[0].value;
  if (field === 'water_body') return null;
  return tied.reduce((best, g) => (tieBreak(field, g, best) > 0 ? g : best)).value;
}

function unionOf(field, facts) {
  const site = facts.filter((f) => f.scope === 'site');
  const members = new Set((site.length ? site : facts).map((f) => f.value));
  return [...members].sort(compareValues);
}

export function pickValues(allFacts, sourcesByN) {
  // Dropped once, up front, so scope choice, unions, grouping and variants all see the same facts.
  const facts = allFacts.filter((f) => sourcesByN.has(f.source));
  const values = {};
  const variants = [];
  for (const field of [...FIELDS.number, ...FIELDS.word]) {
    const own = facts.filter((f) => f.field === field);
    values[field] = pickOne(field, own, sourcesByN);
    const all = group(field, own, sourcesByN);
    if (all.length >= 2) {
      all.sort((a, b) => compareValues(a.value, b.value));
      variants.push({
        field,
        values: all.map((g) => ({ value: g.value, sources: [...g.sources].sort((a, b) => a - b) })),
      });
    }
  }
  // Each end is picked on its own, so they can cross (one source's minimum above another's maximum),
  // and a range that runs backwards is no answer. The minimum gives way, as the maximum depth is the
  // figure the compact catalogue leads with; one rule serves all three pairs, and the minimum's
  // values still show among the variants.
  for (const [min, max] of RANGES) {
    if (values[min] !== null && values[max] !== null && values[min] > values[max]) values[min] = null;
  }
  for (const field of FIELDS.set) {
    values[field] = unionOf(field, facts.filter((f) => f.field === field));
  }
  return { values, variants };
}
