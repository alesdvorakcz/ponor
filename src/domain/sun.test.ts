import { nightAt, sunTimes, zoneAt } from './sun';

describe('zoneAt', () => {
  it('names the IANA zone of a place', () => {
    expect(zoneAt(43.0353, 16.1608)).toBe('Europe/Zagreb');
    expect(zoneAt(20.42, -86.92)).toBe('America/Cancun');
  });

  it('is null for input that is not a place', () => {
    expect(zoneAt(Number.NaN, 16)).toBeNull();
    expect(zoneAt(95, 16)).toBeNull();
  });
});

/** Minutes since midnight, so a time can be compared to within a minute. */
const minutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));
const near = (actual: string | undefined, expected: string) =>
  expect(Math.abs(minutes(actual ?? '00:00') - minutes(expected))).toBeLessThanOrEqual(1);

describe('sunTimes', () => {
  it('gives local sunrise and sunset on Vis in summer (CEST)', () => {
    const t = sunTimes(43.0353, 16.1608, '2026-05-18');
    near(t?.sunrise, '05:29');
    near(t?.sunset, '20:15');
  });

  it('gives local sunset on Vis in winter (CET)', () => {
    near(sunTimes(43.0353, 16.1608, '2026-12-21')?.sunset, '16:23');
  });

  it('gives local sunset at Cozumel (UTC-5)', () => {
    near(sunTimes(20.42, -86.92, '2026-03-03')?.sunset, '18:53');
  });

  it('gives local times in Sydney, whose sunrise is the previous UTC day (UTC+10)', () => {
    const t = sunTimes(-33.86, 151.21, '2026-06-21');
    near(t?.sunrise, '07:00');
    near(t?.sunset, '16:54');
  });

  it('is null in polar day and polar night', () => {
    expect(sunTimes(69.65, 18.96, '2026-06-21')).toBeNull();
    expect(sunTimes(69.65, 18.96, '2026-12-21')).toBeNull();
  });

  it('is null for a date that is not a date', () => {
    expect(sunTimes(43, 16, '2026-02-30')).toBeNull();
  });
});

describe('nightAt', () => {
  const vis = { latitude: 43.0353, longitude: 16.1608, date: '2026-05-18' };

  it('is night after sunset, naming the sunset', () => {
    const r = nightAt({ ...vis, timeIn: '20:40' });
    expect(r?.night).toBe(true);
    expect(r?.because).toBe('after_sunset');
    near(r?.at ?? undefined, '20:15');
  });

  it('is not night in the morning', () => {
    expect(nightAt({ ...vis, timeIn: '09:42' })).toEqual({ night: false, because: null, at: null });
  });

  it('is night before sunrise, naming the sunrise', () => {
    const r = nightAt({ ...vis, timeIn: '05:00' });
    expect(r?.night).toBe(true);
    expect(r?.because).toBe('before_sunrise');
    near(r?.at ?? undefined, '05:29');
  });

  it('has no answer without a place, a time or a real date', () => {
    expect(nightAt({ ...vis, latitude: null, timeIn: '20:40' })).toBeNull();
    expect(nightAt({ ...vis, longitude: null, timeIn: '20:40' })).toBeNull();
    expect(nightAt({ ...vis, timeIn: null })).toBeNull();
    expect(nightAt({ ...vis, timeIn: '25:00' })).toBeNull();
    expect(nightAt({ ...vis, date: 'nope', timeIn: '20:40' })).toBeNull();
  });

  it('has no answer in polar day', () => {
    expect(nightAt({ latitude: 69.65, longitude: 18.96, date: '2026-06-21', timeIn: '23:00' })).toBeNull();
  });

  it('has no answer when no zone is known for the place (pins existing behaviour)', () => {
    expect(nightAt({ latitude: Number.NaN, longitude: 16, date: '2026-05-18', timeIn: '20:40' })).toBeNull();
  });

  it('has no answer when the platform cannot format the zone', () => {
    const spy = jest.spyOn(Intl, 'DateTimeFormat').mockImplementation(() => {
      throw new RangeError('Invalid time zone specified');
    });
    try {
      expect(nightAt({ ...vis, timeIn: '20:40' })).toBeNull();
    } finally {
      spy.mockRestore();
    }
  });

  it('agrees with the clock it shows: a dive at the named minute is not before that sunrise', () => {
    // The compared edge and the shown edge come from one floored minute, all year round.
    for (let day = 0; day < 365; day += 1) {
      const date = new Date(Date.UTC(2026, 0, 1 + day)).toISOString().slice(0, 10);
      const times = sunTimes(vis.latitude, vis.longitude, date);
      if (times === null) continue;
      expect(nightAt({ ...vis, date, timeIn: times.sunrise })?.night).toBe(false);
      const sunset = nightAt({ ...vis, date, timeIn: times.sunset });
      expect(sunset).toEqual({ night: true, because: 'after_sunset', at: times.sunset });
      const before = minutes(times.sunrise) - 1;
      const hhmm = `${String(Math.floor(before / 60)).padStart(2, '0')}:${String(before % 60).padStart(2, '0')}`;
      expect(nightAt({ ...vis, date, timeIn: hhmm })).toEqual({ night: true, because: 'before_sunrise', at: times.sunrise });
    }
  });
});

describe('a sunset after midnight', () => {
  // Reykjavik, 2026-06-21, UTC+0 all year. NOAA's formulas give sunrise 02:55 and sunset 00:03
  // (the next morning, by the clock), which is local minute 1443 of the dive's date.
  const reykjavik = { latitude: 64.1466, longitude: -21.9426, date: '2026-06-21' };

  it('reads sunrise 02:55 and sunset 00:03 on the clock', () => {
    const t = sunTimes(reykjavik.latitude, reykjavik.longitude, reykjavik.date);
    near(t?.sunrise, '02:55');
    near(t?.sunset, '00:03');
  });

  it('is not night at noon, nor at 23:50 (the sun is still up)', () => {
    expect(nightAt({ ...reykjavik, timeIn: '12:00' })).toEqual({ night: false, because: null, at: null });
    expect(nightAt({ ...reykjavik, timeIn: '23:50' })).toEqual({ night: false, because: null, at: null });
  });

  it('is night at 01:00 of the same date, before sunrise', () => {
    const r = nightAt({ ...reykjavik, timeIn: '01:00' });
    expect(r?.night).toBe(true);
    expect(r?.because).toBe('before_sunrise');
    near(r?.at ?? undefined, '02:55');
  });
});

describe('zones whose clock date is ahead of the solar date', () => {
  // Kiritimati is UTC+14: solar noon of UTC date D is 12:28 on the clock of D+1. The edges used
  // for a dive dated D must still be D's own: sunrise 06:24, sunset 18:38.
  const kiritimati = { latitude: 1.87, longitude: -157.4, date: '2026-06-21' };

  it('gives Kiritimati its own day\'s sunrise and sunset', () => {
    const t = sunTimes(kiritimati.latitude, kiritimati.longitude, kiritimati.date);
    near(t?.sunrise, '06:24');
    near(t?.sunset, '18:38');
  });

  it('is not night at 09:00 or 12:00 on Kiritimati, and is after sunset at 20:00', () => {
    expect(nightAt({ ...kiritimati, timeIn: '09:00' })?.night).toBe(false);
    expect(nightAt({ ...kiritimati, timeIn: '12:00' })?.night).toBe(false);
    const r = nightAt({ ...kiritimati, timeIn: '20:00' });
    expect(r?.because).toBe('after_sunset');
    near(r?.at ?? undefined, '18:38');
  });

  it('is not night at noon in Samoa (UTC+13)', () => {
    expect(nightAt({ latitude: -13.83, longitude: -171.76, date: '2026-06-21', timeIn: '12:00' })?.night).toBe(false);
  });
});
