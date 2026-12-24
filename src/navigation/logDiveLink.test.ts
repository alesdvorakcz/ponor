import { logDiveHref, pressedPlaceFrom } from './logDiveLink';

/**
 * The link to a new dive at a place. The two ends live in files that cannot check each other: the map
 * and the places' pages push it, and `src/app/dive/new.tsx`, which carries no tests, reads it back.
 */
describe('logging a dive at a place', () => {
  it('names the route and the place', () => {
    expect(logDiveHref('site', 's1')).toEqual({ pathname: '/dive/new', params: { site: 's1' } });
    expect(logDiveHref('center', 'c1')).toEqual({ pathname: '/dive/new', params: { center: 'c1' } });
  });

  it('is read back as the place it was made from', () => {
    expect(pressedPlaceFrom(logDiveHref('site', 's1').params)).toEqual({ kind: 'site', id: 's1' });
    expect(pressedPlaceFrom(logDiveHref('center', 'c1').params)).toEqual({ kind: 'center', id: 'c1' });
  });

  it('is no place from +, or from an address that names none', () => {
    expect(pressedPlaceFrom({})).toBeNull();
    expect(pressedPlaceFrom({ site: '' })).toBeNull();
    expect(pressedPlaceFrom({ center: [] })).toBeNull();
  });

  it('takes the first of a repeated param, and the site when an address names both', () => {
    expect(pressedPlaceFrom({ center: ['c1', 'c2'] })).toEqual({ kind: 'center', id: 'c1' });
    expect(pressedPlaceFrom({ site: 's1', center: 'c1' })).toEqual({ kind: 'site', id: 's1' });
  });
});
