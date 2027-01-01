// The land around a place, for its picture (#181, board b181 strip 16, pick 14 B). Natural Earth's countries at
// 1 : 10 million, in the public domain, as `world-atlas` packs them, and its lakes at 1 : 50 million (`sane-topojson`):
// in the first a wreck in Lake Superior lies on dry land.
import { createRequire } from 'node:module';

import { feature, mergeArcs } from 'topojson-client';

const require = createRequire(import.meta.url);
const world = require('world-atlas/countries-10m.json');
const waters = ['50m', '110m'].map((scale) => require(`sane-topojson/dist/world_${scale}.json`));

/** Our names of countries that are not Natural Earth's, which are short for the edge of a map. A part of a country that has a name of its own with us is that country's there. */
const CALLED = {
  'Antigua & Barbuda': 'Antigua and Barb.',
  'Ascension Island': 'Saint Helena',
  'Åland Islands': 'Åland',
  'British Indian Ocean Territory': 'Br. Indian Ocean Ter.',
  'Bosnia & Herzegovina': 'Bosnia and Herz.',
  'British Virgin Islands': 'British Virgin Is.',
  'Canary Islands': 'Spain',
  'Cape Verde': 'Cabo Verde',
  'Caribbean Netherlands': 'Netherlands',
  'Cayman Islands': 'Cayman Is.',
  'Central African Republic': 'Central African Rep.',
  'Ceuta & Melilla': 'Spain',
  'Christmas Island': 'Indian Ocean Ter.',
  'Clipperton Island': 'Clipperton I.',
  'Cocos (Keeling) Islands': 'Indian Ocean Ter.',
  'Congo - Brazzaville': 'Congo',
  'Congo - Kinshasa': 'Dem. Rep. Congo',
  'Cook Islands': 'Cook Is.',
  'Côte d’Ivoire': "Côte d'Ivoire",
  'Diego Garcia': 'Br. Indian Ocean Ter.',
  'Dominican Republic': 'Dominican Rep.',
  'Equatorial Guinea': 'Eq. Guinea',
  Eswatini: 'eSwatini',
  'Falkland Islands': 'Falkland Is.',
  'Faroe Islands': 'Faeroe Is.',
  'French Guiana': 'France',
  'French Polynesia': 'Fr. Polynesia',
  'French Southern Territories': 'Fr. S. Antarctic Lands',
  Guadeloupe: 'France',
  'Heard & McDonald Islands': 'Heard I. and McDonald Is.',
  'Hong Kong SAR China': 'Hong Kong',
  'Macao SAR China': 'Macao',
  'Marshall Islands': 'Marshall Is.',
  Martinique: 'France',
  Mayotte: 'France',
  'Myanmar (Burma)': 'Myanmar',
  'North Macedonia': 'Macedonia',
  'Northern Mariana Islands': 'N. Mariana Is.',
  'Palestinian Territories': 'Palestine',
  'Pitcairn Islands': 'Pitcairn Is.',
  Réunion: 'France',
  'Solomon Islands': 'Solomon Is.',
  'South Georgia & South Sandwich Islands': 'S. Geo. and the Is.',
  'South Sudan': 'S. Sudan',
  'St. Barthélemy': 'St-Barthélemy',
  'St. Helena': 'Saint Helena',
  'St. Kitts & Nevis': 'St. Kitts and Nevis',
  'St. Lucia': 'Saint Lucia',
  'St. Martin': 'St-Martin',
  'St. Pierre & Miquelon': 'St. Pierre and Miquelon',
  'St. Vincent & Grenadines': 'St. Vin. and Gren.',
  'Svalbard & Jan Mayen': 'Norway',
  'São Tomé & Príncipe': 'São Tomé and Principe',
  Tokelau: 'New Zealand',
  'Trinidad & Tobago': 'Trinidad and Tobago',
  'Tristan da Cunha': 'Saint Helena',
  'Turks & Caicos Islands': 'Turks and Caicos Is.',
  Türkiye: 'Turkey',
  'U.S. Outlying Islands': 'U.S. Minor Outlying Is.',
  'U.S. Virgin Islands': 'U.S. Virgin Is.',
  'United States': 'United States of America',
  'Vatican City': 'Vatican',
  'Wallis & Futuna': 'Wallis and Futuna Is.',
};

/** The box a ring lies in, as it goes round. */
const boxOf = (ring) => {
  const box = { west: 180, south: 90, east: -180, north: -90 };
  for (const [longitude, latitude] of ring) {
    box.west = Math.min(box.west, longitude);
    box.east = Math.max(box.east, longitude);
    box.south = Math.min(box.south, latitude);
    box.north = Math.max(box.north, latitude);
  }
  return box;
};

/**
 * Natural Earth draws who holds a piece of land. By the law of nations Crimea is Ukraine's, the north of Cyprus with
 * the strip that parts it is Cyprus's, and Somaliland is Somalia's. They are drawn so here, in one piece with the rest
 * of the country.
 */
const isCrimea = ({ west, east, south, north }) => west > 32 && east < 37 && south > 44 && north < 47;
const OWNERS = { 'N. Cyprus': 'Cyprus', 'Cyprus U.N. Buffer Zone': 'Cyprus', Somaliland: 'Somalia' };
const JOINED = new Set(['Ukraine', ...Object.values(OWNERS)]);

const drawnBy = new Map();
for (const { type, arcs, properties } of world.objects.countries.geometries) {
  for (const polygon of type === 'Polygon' ? [arcs] : (arcs ?? [])) {
    const isMoved = properties.name === 'Russia' && isCrimea(boxOf(feature(world, { type: 'Polygon', arcs: polygon }).geometry.coordinates[0]));
    const name = isMoved ? 'Ukraine' : (OWNERS[properties.name] ?? properties.name);
    drawnBy.set(name, [...(drawnBy.get(name) ?? []), polygon]);
  }
}

/** Each piece of land or water by itself, with the box it lies in: one picture needs a few of ten thousand. */
const piecesOf = (name, polygons) => polygons.map((rings) => ({ name, rings, ...boxOf(rings[0]) }));
const pieces = [...drawnBy].flatMap(([name, polygons]) => {
  const shape = JOINED.has(name) ? mergeArcs(world, [{ type: 'MultiPolygon', arcs: polygons }]) : { type: 'MultiPolygon', arcs: polygons };
  return piecesOf(name, feature(world, shape).geometry.coordinates);
});
const [lakes, coarse] = waters.map((one) => feature(one, one.objects.lakes).features.flatMap(({ geometry }) => piecesOf('', geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates)));
// The finer list has no Tanganyika and no Balkhash, and the coarser one has.
const holds = (box, { west, east, south, north }) => box.west < (west + east) / 2 && box.east > (west + east) / 2 && box.south < (south + north) / 2 && box.north > (south + north) / 2;
lakes.push(...coarse.filter((lake) => !lakes.some((one) => holds(one, lake))));
const known = new Set(pieces.map(({ name }) => name));

/** The country as the map has it; null for one it does not know, and then no land is told from the rest. */
export const countryOnMap = (country) => {
  const name = CALLED[country] ?? country;
  return known.has(name) ? name : null;
};

const RADIANS = Math.PI / 180;
const EARTH_KM = 6371;
/** So far outside the picture a coast is still followed, so that its line never shows where it is cut. */
const BESIDE = 40;

/** Which sides of the picture a point is beyond. */
const beyond = (x, y, { width, height }) => (x < -BESIDE ? 1 : x > width + BESIDE ? 2 : 0) | (y < -BESIDE ? 4 : y > height + BESIDE ? 8 : 0);

/**
 * The land around a place in a picture so many kilometres wide, with the place at `at`, by an equal-area projection
 * with its middle in the place: a path for each country, and one for all the lakes. `seen` is how long a line of
 * coasts and borders shows in the picture right of `from`, but for what the place's own dot covers: of shapes that
 * somebody could know, and `specks` of everything.
 *
 * Every piece is projected whole and cut only by the picture's edge. A library's clipping takes an islet whose
 * points go round the other way for all the world but the islet, and paints the sea over (d3-geo did).
 */
export function landAround({ latitude, longitude, kilometres, at, size, from = 0 }) {
  const scale = size.width / (kilometres / EARTH_KM);
  const reach = (kilometres / 111) * 0.85;
  const wide = reach / Math.max(0.12, Math.cos(Math.min(89, Math.abs(latitude) + reach / 2) * RADIANS));
  const [sin, cos] = [Math.sin(latitude * RADIANS), Math.cos(latitude * RADIANS)];
  const isSeen = ([x, y]) => x > from && x < size.width && y > 0 && y < size.height && Math.hypot(x - at.x, y - at.y) > DOT;
  let seen = 0;
  let specks = 0;

  const pathOf = (piece) => {
    if (piece.south > latitude + reach || piece.north < latitude - reach) return '';
    // The short way round the world: a piece on the other side of the 180th meridian is beside the place.
    if (![0, 360, -360].some((turn) => piece.west <= longitude + turn + wide && piece.east >= longitude + turn - wide)) return '';
    let path = '';
    for (const ring of piece.rings) {
      let last = '';
      let before = null;
      let side = -1;
      let left = '';
      let drawn = 0;
      let line = 0;
      const shown = { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity };
      for (const [east, north] of ring) {
        const [l, p] = [(east - longitude) * RADIANS, north * RADIANS];
        const k = Math.sqrt(2 / Math.max(0.02, 1 + sin * Math.sin(p) + cos * Math.cos(p) * Math.cos(l))) * scale;
        const x = at.x + k * Math.cos(p) * Math.sin(l);
        const y = at.y - k * (cos * Math.sin(p) - sin * Math.cos(p) * Math.cos(l));
        if (before !== null && isSeen([x, y]) && isSeen(before)) {
          line += Math.hypot(x - before[0], y - before[1]);
          [shown.left, shown.right, shown.top, shown.bottom] = [Math.min(shown.left, x), Math.max(shown.right, x), Math.min(shown.top, y), Math.max(shown.bottom, y)];
        }
        before = [x, y];
        const point = `${Math.round(x * 2) / 2} ${Math.round(y * 2) / 2}`;
        const now = beyond(x, y, size);
        // Of a coast that runs on outside the picture only where it leaves and where it comes back.
        if (now !== 0 && now === side) {
          left = point;
          continue;
        }
        if (left !== '') path += `L${left}`;
        left = '';
        if (point !== last) path += `${drawn++ === 0 ? 'M' : 'L'}${point}`;
        last = point;
        side = now;
      }
      if (drawn > 0) path += 'Z';
      specks += line;
      if (Math.max(shown.right - shown.left, shown.bottom - shown.top) >= SHAPE) seen += line;
    }
    return path;
  };

  const countries = new Map();
  for (const piece of pieces) {
    const path = pathOf(piece);
    if (path === '') continue;
    const country = countries.get(piece.name) ?? { name: piece.name, path: '', islets: '' };
    country.path += path;
    // Too small to be seen by its area alone: the atolls of the Maldives.
    if (path.length < 260) country.islets += path;
    countries.set(piece.name, country);
  }
  return { countries: [...countries.values()], lakes: lakes.map(pathOf).join(''), seen, specks };
}

/** What the dot of the place covers, with a little room round it. */
const DOT = 34;
/** Smaller than this in the picture, an island is a speck: a hundred of them are an atoll, and could be anywhere. */
const SHAPE = 30;
/** A thousand kilometres show where in the world it is. In the open sea, and deep in a large country, it goes out until there is enough of a coast or a border to know it by. */
const WIDE_KM = [1_000, 1_600, 2_500, 4_000, 6_000, 9_000];
export const ENOUGH = 400;

export function landToKnowBy(place) {
  const all = [];
  for (const kilometres of WIDE_KM) {
    const land = { ...landAround({ ...place, kilometres }), kilometres };
    if (land.seen >= ENOUGH) return land;
    all.push(land);
  }
  // In the middle of the Pacific there is no such width, and the islands around are what there is to show: from as near
  // as shows about the most of them, or two places on one coast would have maps of a thousand kilometres and of six.
  const shown = ({ seen, specks }) => seen + specks;
  const most = Math.max(...all.map(shown));
  return all.find((land) => shown(land) >= most * 0.8);
}
