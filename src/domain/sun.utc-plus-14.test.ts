/**
 * @jest-environment ./jest/timeZoneEnvironment.js
 * @jest-environment-options {"timeZone": "Pacific/Kiritimati"}
 */

import { nightAt } from './sun';

/**
 * The site's zone, not the phone's: with the process in UTC+14 a dive on Vis (UTC+2 in May)
 * must still be read against Vis's own sunset, or a diver logging from the far east of the
 * date line would see every answer shifted by twelve hours.
 */
describe('nightAt with the device in UTC+14', () => {
  const vis = { latitude: 43.0353, longitude: 16.1608, date: '2026-05-18' };

  it('still reads 20:40 on Vis as after sunset', () => {
    expect(nightAt({ ...vis, timeIn: '20:40' })?.night).toBe(true);
  });

  it('still reads 09:42 on Vis as daylight', () => {
    expect(nightAt({ ...vis, timeIn: '09:42' })).toEqual({ night: false, because: null, at: null });
  });
});
