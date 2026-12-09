import { fieldStates, overlayCenter, overlayPlaces, overlaySite } from './ownVersion';
import { PLACE_FIELDS } from './suggestion';
import type { DiveCenter, DiveSite, OwnVersion } from './types';

const site = {
  id: 's1',
  name: 'Galeb',
  country: 'HR',
  entry: ['shore', 'boat'],
  siteTypes: ['wreck'],
  latitude: 44.1,
  longitude: 15.2,
  description: null,
} as unknown as DiveSite;
const centre = { id: 'c1', name: 'Blue', services: ['air'], latitude: 1, longitude: 2 } as unknown as DiveCenter;

const version = (over: Partial<OwnVersion> = {}): OwnVersion => ({
  id: 's1',
  kind: 'site',
  fields: {},
  waiting: {},
  ...over,
});

const sample = (key: string): unknown =>
  ['entry', 'siteTypes', 'services', 'agencies', 'suitableFor', 'altNames'].includes(key)
    ? ['x', 'y']
    : ['maxDepthM', 'altitudeM', 'wreckSunkYear'].includes(key)
      ? 42
      : 'changed';

describe('overlay', () => {
  it('a site with no version is returned as is', () => {
    expect(overlaySite(site, null)).toBe(site);
    expect(overlaySite(site, undefined)).toBe(site);
    expect(overlayCenter(centre, undefined)).toBe(centre);
  });

  it.each([
    ...PLACE_FIELDS.site.map(([wire, key]) => ['site', wire, key] as const),
    ...PLACE_FIELDS.center.map(([wire, key]) => ['center', wire, key] as const),
  ])('each suggestible field overlays by its row name: %s %s', (kind, wire, key) => {
    const value = sample(key);
    const v = version({ id: kind === 'site' ? 's1' : 'c1', kind, fields: { [wire]: value } });
    const out = (kind === 'site' ? overlaySite(site, v) : overlayCenter(centre, v)) as unknown as Record<string, unknown>;
    expect(out[key]).toEqual(value);
  });

  it('the position overlays only as a pair', () => {
    expect(overlaySite(site, version({ fields: { latitude: 1 } }))).toBe(site);
    expect(overlaySite(site, version({ fields: { latitude: 1, longitude: 'x' } }))).toBe(site);
    const both = overlaySite(site, version({ fields: { latitude: 1, longitude: 2 } }));
    expect([both.latitude, both.longitude]).toEqual([1, 2]);
  });

  it('an unknown key and a foreign kind are skipped', () => {
    expect(overlaySite(site, version({ fields: { nonsense: 1 } }))).toBe(site);
    expect(overlaySite(site, version({ kind: 'center', fields: { name: 'X' } }))).toBe(site);
    expect(overlayCenter(centre, version({ kind: 'site', fields: { name: 'X' } }))).toBe(centre);
  });

  it('overlayPlaces keeps the array when nothing is overlaid', () => {
    const rows = [site];
    expect(overlayPlaces('site', rows, new Map())).toBe(rows);
    const out = overlayPlaces('site', rows, new Map([['s1', version({ fields: { name: 'Mine' } })]]));
    expect(out).not.toBe(rows);
    expect(out[0]?.name).toBe('Mine');
  });
});

describe('fieldStates', () => {
  it('a field equal to the public value has no state', () => {
    const v = version({ fields: { name: ' Galeb ', entry: ['boat', 'shore'], latitude: 44.1, longitude: 15.2 } });
    expect(fieldStates('site', site, v, []).size).toBe(0);
  });

  it('a held field that differs is yours; no version is nothing', () => {
    expect(fieldStates('site', site, null, []).size).toBe(0);
    const states = fieldStates('site', site, version({ fields: { name: 'Mine' } }), []);
    expect([...states]).toEqual([['name', 'yours']]);
  });

  it('a marked field is waiting', () => {
    const v = version({ fields: { name: 'Mine' }, waiting: { name: 'sg1' } });
    expect(fieldStates('site', site, v, []).get('name')).toBe('waiting');
  });

  it('the position is one value, waiting only when both halves are marked', () => {
    const fields = { latitude: 1, longitude: 2 };
    expect(fieldStates('site', site, version({ fields }), []).get('position')).toBe('yours');
    expect(fieldStates('site', site, version({ fields, waiting: { latitude: 'a' } }), []).get('position')).toBe('yours');
    expect(fieldStates('site', site, version({ fields, waiting: { latitude: 'a', longitude: 'a' } }), []).get('position')).toBe('waiting');
    expect(fieldStates('site', site, version({ fields: { latitude: 1 } }), []).size).toBe(0);
    expect(fieldStates('site', site, version({ fields: { latitude: 44.1, longitude: 2 } }), []).get('position')).toBe('yours');
  });

  it('a queued suggestion of the held value is waiting; of an older value is not', () => {
    const v = version({ fields: { name: 'Mine', latitude: 1, longitude: 2 } });
    const same = [{ placeId: 's1', fields: { name: ' Mine ', latitude: 1, longitude: 2 } }];
    const states = fieldStates('site', site, v, same);
    expect(states.get('name')).toBe('waiting');
    expect(states.get('position')).toBe('waiting');
    const old = [{ placeId: 's1', fields: { name: 'Older', latitude: 1 } }];
    const older = fieldStates('site', site, v, old);
    expect(older.get('name')).toBe('yours');
    expect(older.get('position')).toBe('yours');
    const other = [{ placeId: 'other', fields: { name: 'Mine' } }];
    expect(fieldStates('site', site, v, other).get('name')).toBe('yours');
  });
});
