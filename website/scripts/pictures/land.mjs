// The land around a place, for its picture (#181, board b181 strip 16, pick 14 B). Natural Earth's countries at
// 1 : 10 million, in the public domain, as `world-atlas` packs them.
import { createRequire } from 'node:module';

import { feature } from 'topojson-client';

const world = createRequire(import.meta.url)('world-atlas/countries-10m.json');

/** Our names of countries that are not Natural Earth's, which are short for the edge of a map. A part of a country that has a name of its own with us is that country's there. */
const CALLED = {
  'Åland Islands': 'Åland',
  'British Indian Ocean Territory': 'Br. Indian Ocean Ter.',
  'Cape Verde': 'Cabo Verde',
  'Caribbean Netherlands': 'Netherlands',
  'Cayman Islands': 'Cayman Is.',
  'Cocos (Keeling) Islands': 'Indian Ocean Ter.',
  'Dominican Republic': 'Dominican Rep.',
  'French Polynesia': 'Fr. Polynesia',
  Guadeloupe: 'France',
  'Marshall Islands': 'Marshall Is.',
  Martinique: 'France',
  'Myanmar (Burma)': 'Myanmar',
  'Northern Mariana Islands': 'N. Mariana Is.',
  'Pitcairn Islands': 'Pitcairn Is.',
  Réunion: 'France',
  'Solomon Islands': 'Solomon Is.',
  'St. Lucia': 'Saint Lucia',
  'St. Vincent & Grenadines': 'St. Vin. and Gren.',
  Türkiye: 'Turkey',
  'United States': 'United States of America',
};

/** Natural Earth draws who holds a piece of land. Crimea is Ukraine's by the law of nations, and is drawn so here. */
const ownerOf = (name, { west, east, south, north }) => (name === 'Russia' && west > 32 && east < 37 && south > 44 && north < 47 ? 'Ukraine' : name);

/** Each piece of land by itself, with the box it lies in: one picture needs a few of ten thousand. */
const pieces = feature(world, world.objects.countries).features.flatMap(({ geometry, properties: { name } }) =>
  (geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates).map((rings) => {
    const box = { west: 180, south: 90, east: -180, north: -90 };
    for (const [longitude, latitude] of rings[0]) {
      box.west = Math.min(box.west, longitude);
      box.east = Math.max(box.east, longitude);
      box.south = Math.min(box.south, latitude);
      box.north = Math.max(box.north, latitude);
    }
    return { name: ownerOf(name, box), rings, ...box };
  }),
);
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
 * The land around a place in a picture so many kilometres wide, with the place at `at`: a path for each country, by
 * an equal-area projection with its middle in the place. `seen` is how much of a coast or border lies right of `from`.
 *
 * Every piece is projected whole and cut only by the picture's edge. A library's clipping takes an islet whose
 * points go round the other way for all the world but the islet, and paints the sea over (d3-geo did).
 */
export function landAround({ latitude, longitude, kilometres, at, size, from = 0 }) {
  const scale = size.width / (kilometres / EARTH_KM);
  const reach = (kilometres / 111) * 0.85;
  const wide = reach / Math.max(0.12, Math.cos(Math.min(89, Math.abs(latitude) + reach / 2) * RADIANS));
  const [sin, cos] = [Math.sin(latitude * RADIANS), Math.cos(latitude * RADIANS)];
  const countries = new Map();
  for (const piece of pieces) {
    if (piece.south > latitude + reach || piece.north < latitude - reach) continue;
    // The short way round the world: a piece on the other side of the 180th meridian is beside the place.
    if (![0, 360, -360].some((turn) => piece.west <= longitude + turn + wide && piece.east >= longitude + turn - wide)) continue;
    let path = '';
    let seen = 0;
    for (const ring of piece.rings) {
      let last = '';
      let side = -1;
      let left = '';
      let drawn = 0;
      for (const [east, north] of ring) {
        const [l, p] = [(east - longitude) * RADIANS, north * RADIANS];
        const k = Math.sqrt(2 / Math.max(0.02, 1 + sin * Math.sin(p) + cos * Math.cos(p) * Math.cos(l))) * scale;
        const x = at.x + k * Math.cos(p) * Math.sin(l);
        const y = at.y - k * (cos * Math.sin(p) - sin * Math.cos(p) * Math.cos(l));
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
        if (x > from && x < size.width && y > 0 && y < size.height) seen += 1;
        last = point;
        side = now;
      }
      if (drawn > 0) path += 'Z';
    }
    const country = countries.get(piece.name) ?? { name: piece.name, path: '', islets: '', seen: 0 };
    country.path += path;
    country.seen += seen;
    // Too small to be seen by its area alone: the atolls of the Maldives.
    if (path.length < 260) country.islets += path;
    countries.set(piece.name, country);
  }
  return [...countries.values()].filter(({ path }) => path !== '');
}

/** A thousand kilometres show where in the world it is. In the open sea it goes out until there is a coast to know it by. */
const WIDE_KM = [1_000, 1_600, 3_000, 5_500, 9_000];
const ENOUGH = 40;

export function landToKnowBy(place) {
  let land = [];
  for (const kilometres of WIDE_KM) {
    land = landAround({ ...place, kilometres });
    if (land.reduce((all, { seen }) => all + seen, 0) > ENOUGH) break;
  }
  return land;
}
