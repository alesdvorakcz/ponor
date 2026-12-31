// Positions as pages write them: what the check holds a quoted position to, and how the reviews read one out
// of a note.

// Degrees, then minutes and seconds if any, with or without their signs: 52 20 31, 52° 20' 30.6", 52.34.
const SIGN = String.raw`(?:\s*(?:°|º|deg|min|sec|''|['′’"″”])\s*|\s+)`;
const PART = String.raw`(\d{1,2}(?:\.\d+)?)`;
const ANGLE = String.raw`(?<![\d.])(\d{1,3}(?:\.\d+)?)(?:${SIGN}${PART})?(?:${SIGN}${PART})?${SIGN}?`;
const AFTER = new RegExp(String.raw`${ANGLE}([NS])\b[\s,;/]*${ANGLE}([EW])\b`, 'gu');
const BEFORE = new RegExp(String.raw`\b([NS])\s?${ANGLE}[\s,;/]*\b([EW])\s?${ANGLE}`, 'gu');
const DECIMAL = /(?<![\d.])(-?\d{1,2}\.\d{2,})\s*,\s*(-?\d{1,3}\.\d{2,})(?!\d|\.\d)/gu;

const degrees = (side, whole, minutes = '0', seconds = '0') => {
  if (Number(minutes) >= 60 || Number(seconds) >= 60) return NaN;
  const value = Number(whole) + Number(minutes) / 60 + Number(seconds) / 3600;
  return side === 'S' || side === 'W' ? -value : value;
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
  take(AFTER, ([, a, b, c, ns, d, e, f, ew]) => [degrees(ns, a, b, c), degrees(ew, d, e, f)]);
  take(BEFORE, ([, ns, a, b, c, ew, d, e, f]) => [degrees(ns, a, b, c), degrees(ew, d, e, f)]);
  take(DECIMAL, ([, latitude, longitude]) => [Number(latitude), Number(longitude)]);
  return found;
}

// A page's minutes and seconds in degrees, rounded to four decimals: some ten metres.
const SAME_DEG = 0.0001;

/** Whether two positions are the same one, rounding aside; either may be `{ lat, lon }` or read from a text. */
export const isSamePosition = (a, b) =>
  Math.abs((a.lat ?? a.latitude) - (b.lat ?? b.latitude)) <= SAME_DEG && Math.abs((a.lon ?? a.longitude) - (b.lon ?? b.longitude)) <= SAME_DEG;

/** Whether a quote writes this position. */
export const gives = (quote, position) => positionsIn(quote).some((read) => isSamePosition(read, position));
