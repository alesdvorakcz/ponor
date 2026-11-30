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

/** The wall-clock `HH:MM` that a UTC instant shows in a zone, or null if `Intl` cannot say. */
function wallClockIn(timeZone: string, instantMs: number): string | null {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      hour: '2-digit',
      minute: '2-digit',
    }).formatToParts(new Date(instantMs));
    const hour = parts.find((p) => p.type === 'hour')?.value;
    const minute = parts.find((p) => p.type === 'minute')?.value;
    if (hour === undefined || minute === undefined) return null;
    return `${hour === '24' ? '00' : hour}:${minute}`;
  } catch {
    return null;
  }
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
  const dateUtcMs = calendarDateToUtcMs(date);
  const zone = zoneAt(latitude, longitude);
  if (dateUtcMs === null || zone === null) return null;
  const edges = solarEdgesUtcMin(latitude, longitude, dateUtcMs);
  if (edges === null) return null;
  const sunrise = wallClockIn(zone, dateUtcMs + edges.sunrise * 60_000);
  const sunset = wallClockIn(zone, dateUtcMs + edges.sunset * 60_000);
  return sunrise === null || sunset === null ? null : { sunrise, sunset };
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
  const sun = sunTimes(latitude, longitude, date);
  const sunrise = sun === null ? null : timeOfDayToMinutes(sun.sunrise);
  const sunset = sun === null ? null : timeOfDayToMinutes(sun.sunset);
  if (sun === null || sunrise === null || sunset === null) return null;
  if (time >= sunset) return { night: true, because: 'after_sunset', at: sun.sunset };
  if (time < sunrise) return { night: true, because: 'before_sunrise', at: sun.sunrise };
  return { night: false, because: null, at: null };
}
