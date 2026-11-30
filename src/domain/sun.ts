import tzLookup from '@photostructure/tz-lookup';

import { calendarDateToUtcMs, timeOfDayToMinutes } from './datetime';

/**
 * Sunrise, sunset and the site's time zone — what the dive form needs to preset "Night"
 * (issue #63). A dive stores a local date and a local time and never a zone, so the zone
 * has to come from where the dive was: the site's coordinates.
 *
 * Everything here answers `null` rather than guess: a coordinate with no zone, a polar day
 * or night with no sunrise, a date that is not a date, or a runtime whose `Intl` refuses the
 * zone. The caller then simply presets nothing.
 */

const RAD = Math.PI / 180;
const MS_PER_DAY = 86_400_000;
/** Sun's centre 0.833 degrees below the horizon: refraction plus the solar radius. */
const SUNRISE_ZENITH = 90.833;

/** The IANA zone covering a place, or null for a non-finite or out-of-range coordinate. */
export function zoneAt(latitude: number, longitude: number): string | null {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  try {
    return tzLookup(latitude, longitude) || null;
  } catch {
    return null;
  }
}

/**
 * NOAA's general solar position formulas (their solar calculator spreadsheet), for the
 * calendar date at the site's longitude. Returns sunrise and sunset as minutes from that
 * date's UTC midnight — they may fall outside 0-1440 — or null when the sun never crosses
 * the horizon that day.
 */
function solarEdgesUtcMin(
  latitude: number,
  longitude: number,
  dateUtcMs: number,
): { sunrise: number; sunset: number } | null {
  // Julian day of the date at the site's own noon, then Julian centuries from J2000.
  const julianDay = dateUtcMs / MS_PER_DAY + 2440587.5 + 0.5 - longitude / 360;
  const t = (julianDay - 2451545) / 36525;

  const meanLongitude = (280.46646 + t * (36000.76983 + t * 0.0003032)) % 360;
  const meanAnomaly = 357.52911 + t * (35999.05029 - 0.0001537 * t);
  const eccentricity = 0.016708634 - t * (0.000042037 + 0.0000001267 * t);
  const m = meanAnomaly * RAD;
  const centre =
    Math.sin(m) * (1.914602 - t * (0.004817 + 0.000014 * t)) +
    Math.sin(2 * m) * (0.019993 - 0.000101 * t) +
    Math.sin(3 * m) * 0.000289;
  const apparentLongitude =
    meanLongitude + centre - 0.00569 - 0.00478 * Math.sin((125.04 - 1934.136 * t) * RAD);

  const meanObliquity =
    23 + (26 + (21.448 - t * (46.815 + t * (0.00059 - t * 0.001813))) / 60) / 60;
  const obliquity = meanObliquity + 0.00256 * Math.cos((125.04 - 1934.136 * t) * RAD);
  const declination = Math.asin(Math.sin(obliquity * RAD) * Math.sin(apparentLongitude * RAD));

  const y = Math.tan((obliquity / 2) * RAD) ** 2;
  const l0 = meanLongitude * RAD;
  const equationOfTime =
    4 *
    (1 / RAD) *
    (y * Math.sin(2 * l0) -
      2 * eccentricity * Math.sin(m) +
      4 * eccentricity * y * Math.sin(m) * Math.cos(2 * l0) -
      0.5 * y * y * Math.sin(4 * l0) -
      1.25 * eccentricity * eccentricity * Math.sin(2 * m));

  const lat = latitude * RAD;
  const cosHourAngle =
    Math.cos(SUNRISE_ZENITH * RAD) / (Math.cos(lat) * Math.cos(declination)) -
    Math.tan(lat) * Math.tan(declination);
  if (!Number.isFinite(cosHourAngle) || cosHourAngle < -1 || cosHourAngle > 1) return null;
  const hourAngle = Math.acos(cosHourAngle) / RAD;

  const solarNoon = 720 - 4 * longitude - equationOfTime;
  return { sunrise: solarNoon - 4 * hourAngle, sunset: solarNoon + 4 * hourAngle };
}

/**
 * What a UTC instant looks like on a zone's clock: the wall-clock `HH:MM`, and the same moment
 * as minutes counted from the zone's midnight on the calendar date (`dateUtcMs` is that date's
 * UTC midnight), so it can run below 0 or past 1440. A sunset at 00:03 the next morning is
 * 1443, not 3 — which is what makes it comparable with a dive's time in. Null if `Intl`
 * cannot say.
 */
function localEdge(
  timeZone: string,
  instantMs: number,
  dateUtcMs: number,
): { clock: string; minutes: number } | null {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).formatToParts(new Date(instantMs));
    const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
    const hour = get('hour') % 24;
    const minute = get('minute');
    const wallAsUtcMs = Date.UTC(get('year'), get('month') - 1, get('day'), hour, minute);
    if (!Number.isFinite(wallAsUtcMs)) return null;
    const pad = (n: number) => String(n).padStart(2, '0');
    return {
      clock: `${pad(hour)}:${pad(minute)}`,
      // Both fields come from the one floored wall-clock minute, so the edge a dive is compared
      // with and the clock shown for it can never differ by a minute.
      minutes: (wallAsUtcMs - dateUtcMs) / 60_000,
    };
  } catch {
    return null;
  }
}

function localSunEdges(
  latitude: number,
  longitude: number,
  date: string,
): { sunrise: { clock: string; minutes: number }; sunset: { clock: string; minutes: number } } | null {
  const dateUtcMs = calendarDateToUtcMs(date);
  const zone = zoneAt(latitude, longitude);
  if (dateUtcMs === null || zone === null) return null;
  let edges = solarEdgesUtcMin(latitude, longitude, dateUtcMs);
  if (edges === null) return null;
  // The solar day of UTC date D is not always the one whose local noon is on wall-clock date D:
  // at UTC+13/+14 its noon is already D+1 on the clock. (A D-1 reading is not reachable in a real
  // zone; the floor below only guards it.) Read
  // the wall-clock date of that noon and, if it is off, take the neighbouring solar day, so the
  // edges used for a dive dated D are those of the day it is actually lived in.
  const noon = localEdge(zone, dateUtcMs + ((edges.sunrise + edges.sunset) / 2) * 60_000, dateUtcMs);
  if (noon === null) return null;
  const shift = Math.floor(noon.minutes / 1440);
  let solarDateMs = dateUtcMs;
  if (shift !== 0) {
    solarDateMs = dateUtcMs - shift * MS_PER_DAY;
    edges = solarEdgesUtcMin(latitude, longitude, solarDateMs);
    if (edges === null) return null;
  }
  const sunrise = localEdge(zone, solarDateMs + edges.sunrise * 60_000, dateUtcMs);
  const sunset = localEdge(zone, solarDateMs + edges.sunset * 60_000, dateUtcMs);
  return sunrise === null || sunset === null ? null : { sunrise, sunset };
}

/**
 * Local sunrise and sunset (`HH:MM`, on the site's own clock) at a place on a calendar date,
 * or null for polar day or night, an unknown zone or a date that is not one.
 */
export function sunTimes(
  latitude: number,
  longitude: number,
  date: string,
): { sunrise: string; sunset: string } | null {
  const edges = localSunEdges(latitude, longitude, date);
  return edges === null ? null : { sunrise: edges.sunrise.clock, sunset: edges.sunset.clock };
}

/**
 * Whether a dive's local time in falls in the dark at its site, and which edge of the day
 * made it so (`at` is that edge's local `HH:MM`). Null whenever there is no answer.
 */
export function nightAt(input: {
  latitude: number | null;
  longitude: number | null;
  date: string;
  timeIn: string | null;
}): { night: boolean; because: 'after_sunset' | 'before_sunrise' | null; at: string | null } | null {
  const { latitude, longitude, date, timeIn } = input;
  if (latitude === null || longitude === null || timeIn === null) return null;
  const time = timeOfDayToMinutes(timeIn);
  if (time === null) return null;
  // Compared as unwrapped minutes from the date's local midnight, not as clock readings: at
  // high latitudes the summer sunset can be 00:03, which as a clock reading would sort before noon.
  const sun = localSunEdges(latitude, longitude, date);
  if (sun === null) return null;
  if (time >= sun.sunset.minutes) return { night: true, because: 'after_sunset', at: sun.sunset.clock };
  if (time < sun.sunrise.minutes) return { night: true, because: 'before_sunrise', at: sun.sunrise.clock };
  return { night: false, because: null, at: null };
}
