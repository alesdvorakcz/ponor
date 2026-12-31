// Positions as pages write them: what the check holds a quoted position to, and how the reviews read one out
// of a note.
//
// A WRONG HEMISPHERE IS WORSE THAN NO POSITION. So a real minus and a dash are read as one, and a text that
// leaves a side to guess is not read: one letter alone, and O, which is east in German and west in French.
import { normalise } from './text.mjs';

// Degrees, then minutes and seconds if any, with or without their signs: 52 20 31, 52° 20' 30.6", 52.34.
const SIGN = String.raw`(?:\s*(?:°|º|deg|min|sec|''|['′’´${'`'}"″”])\s*|\s+)`;
const PART = String.raw`(\d{1,2}(?:[.,]\d+)?)`;
const ANGLE = String.raw`(?<![\d.])(?<!\d,)(\d{1,3}(?:[.,]\d+)?)(?:${SIGN}${PART})?(?:${SIGN}${PART})?${SIGN}?`;
const NORTH_SOUTH = String.raw`(N|S|North|South|Nord|Norte|Süd|Sud|Sur)`;
const EAST_WEST = String.raw`(E|W|East|West|Est|Este|Ost|Ouest|Oeste|Ovest)`;
const WORD_END = String.raw`(?![\p{L}\p{N}])`;
const LATITUDE = String.raw`\b[Ll]at(?:itude)?\.?\s*[:=]?\s*`;
const LONGITUDE = String.raw`\b[Ll](?:on(?:gitude|g)?|ng)\.?\s*[:=]?\s*`;
const BETWEEN = String.raw`[\s,;/]*(?:(?:and|und|et|y)\s+)?(?:${LONGITUDE})?`;
const AFTER = new RegExp(`${ANGLE}${NORTH_SOUTH}${WORD_END}${BETWEEN}${ANGLE}${EAST_WEST}${WORD_END}`, 'gu');
const BEFORE = new RegExp(String.raw`(?<![\p{L}\p{N}])${NORTH_SOUTH}\s?:?\s?${ANGLE}${BETWEEN}\b${EAST_WEST}\s?:?\s?${ANGLE}`, 'gu');

// Decimal degrees, the sign saying which side. A letter beside them says it instead, and is not one of these.
const ANY_SIDE = String.raw`(?:[NSEWO]|North|South|East|West|Nord|Norte|Süd|Sud|Sur|Est|Este|Ost|Ouest|Oeste|Ovest)`;
const START = String.raw`(?<![\d.])(?<!\d,)(?<!(?<![\p{L}\p{N}])[NSEWO]\s?:?\s?)`;
const END = String.raw`(?!\d|[.,]\d|\s*[°º]?\s*${ANY_SIDE}${WORD_END})`;
const pair = (decimals, between) => new RegExp(String.raw`${START}(-?\d{1,2}${decimals})\s*[°º]?${between}(-?\d{1,3}${decimals})${END}`, 'gu');
const DECIMAL = [
  new RegExp(String.raw`${LATITUDE}(-?\d{1,2}[.,]\d{2,})\s*[°º]?[\s,;/]*${LONGITUDE}(-?\d{1,3}[.,]\d{2,})${END}`, 'gu'),
  pair(String.raw`\.\d{2,}`, String.raw`\s*[,;]\s*`),
  // With no more than a space between them, or a comma for the point, they need the look of a position.
  pair(String.raw`\.\d{4,}`, String.raw`\s+`),
  pair(String.raw`,\d{4,}`, String.raw`(?:\s*[,;]\s*|\s+)`),
];

// A minus, a real one or a dash typed for it, and not the dash of a range.
const MINUS = /(?<![\p{L}\p{N}])[-−–](?=\d)/gu;

const number = (text) => Number(text.replace(',', '.'));
const degrees = (side, whole, minutes = '0', seconds = '0') => {
  if (number(minutes) >= 60 || number(seconds) >= 60) return NaN;
  const value = number(whole) + number(minutes) / 60 + number(seconds) / 3600;
  return /^(?:S|W|Ou|Oe|Ov)/.test(side) ? -value : value;
};

/** The positions a text gives, in any of the ways pages write them. */
export function positionsIn(text) {
  const found = [];
  const take = (pattern, read) => {
    text = text.replace(pattern, (...match) => {
      const [latitude, longitude] = read(match);
      if (Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180) found.push({ latitude, longitude });
      // Read once: "52 20 N 5 15 W 35 m" is not also a position that starts at its N.
      return ' | ';
    });
  };
  text = text.replace(MINUS, '-');
  take(AFTER, ([, a, b, c, ns, d, e, f, ew]) => [degrees(ns, a, b, c), degrees(ew, d, e, f)]);
  take(BEFORE, ([, ns, a, b, c, ew, d, e, f]) => [degrees(ns, a, b, c), degrees(ew, d, e, f)]);
  for (const pattern of DECIMAL) take(pattern, ([, latitude, longitude]) => [number(latitude), number(longitude)]);
  return found;
}

// A page's minutes and seconds in degrees, rounded to four decimals: some ten metres.
const SAME_DEG = 0.0001;

/** Whether two positions are the same one, rounding aside; either may be `{ lat, lon }` or read from a text. */
export const isSamePosition = (a, b) =>
  Math.abs((a.lat ?? a.latitude) - (b.lat ?? b.latitude)) <= SAME_DEG && Math.abs((a.lon ?? a.longitude) - (b.lon ?? b.longitude)) <= SAME_DEG;

/** Whether a quote writes this position. */
export const gives = (quote, position) => positionsIn(quote).some((read) => isSamePosition(read, position));

const signed = (text) => ` ${normalise(text.replace(MINUS, ' minus '))} `;
const SIDES = /^(?:minus|[nsewo]|north|south|east|west|nord|norte|sud|sur|est|este|ost|ouest|oeste|ovest)$/;

/**
 * Whether a page has a position's quote, signs and all. Every other quote is looked for without its signs
 * (`normalise`), which here would turn a place round; so would a quote that stops short of a minus or of the
 * letter that says which side.
 */
export const hasPositionQuote = (page, quote) => {
  const [text, words] = [signed(page), signed(quote)];
  if (words.trim() === '') return false;
  const isWhole = (i) => {
    const before = text.slice(Math.max(0, i - 12), i).split(' ').at(-1);
    const after = text.slice(i + words.length, i + words.length + 12).split(' ')[0];
    return !(/^ \d/.test(words) && SIDES.test(before)) && !(/\d $/.test(words) && SIDES.test(after));
  };
  for (let i = text.indexOf(words); i >= 0; i = text.indexOf(words, i + 1)) if (isWhole(i)) return true;
  return false;
};
