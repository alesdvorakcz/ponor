import { fieldStates, fitsField, heldEmpty, overlayCenter, overlayPlaces, overlaySite } from './ownVersion';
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
  ['entry', 'siteTypes', 'services', 'agencies', 'altNames'].includes(key)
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

/**
 * A version's value is laid over the place only if it fits its field (the final review of #55): a row
 * holding `country: 5` or `alt_names: null` crashed the pages that read the field as its type. Anything
 * that does not fit reads public, with no state; an explicit null on a text field and `[]` on a list
 * field are the diver's own emptied values (R11), and fit.
 */
describe('a value that does not fit its field', () => {
  const full = {
    ...site,
    country: 'HR',
    salinity: 'salt',
    waterBody: 'sea',
    maxDepthM: 30,
    altitudeM: 0,
    suitableFor: 'beginner',
    altNames: ['Gull'],
    description: 'A wreck',
    wreckName: 'Galeb',
    wreckSunkYear: 1944,
  } as unknown as DiveSite;
  const fullCentre = {
    ...centre,
    country: 'HR',
    website: 'https://blue.example',
    address: 'Obala 1',
    phone: '+385 1',
    email: 'dive@blue.example',
    openingHours: 'Daily',
    services: ['air'],
    agencies: ['padi'],
    description: 'A shop',
  } as unknown as DiveCenter;

  it('every field of a full place fits itself, so the vetting knows each field’s type', () => {
    for (const [kind, place] of [['site', full], ['center', fullCentre]] as const) {
      for (const [wire, key] of PLACE_FIELDS[kind]) {
        expect(`${wire}: ${String(fitsField(wire, (place as unknown as Record<string, unknown>)[key]))}`).toBe(`${wire}: true`);
      }
    }
  });

  it.each([
    ['country', 5, 'country'],
    ['name', ['Mine'], 'name'],
    ['description', { text: 'x' }, 'description'],
    ['suitable_for', ['beginner'], 'suitableFor'],
    ['max_depth_m', '18', 'maxDepthM'],
    ['altitude_m', true, 'altitudeM'],
    ['wreck_sunk_year', { year: 1944 }, 'wreckSunkYear'],
    ['alt_names', null, 'altNames'],
    ['alt_names', 'Gull', 'altNames'],
    ['entry', [1, 2], 'entry'],
    ['site_types', null, 'siteTypes'],
  ] as const)('a site’s %s holding %j reads public, with no state', (wire, value, key) => {
    const v = version({ fields: { [wire]: value } });
    const out = overlaySite(full, v) as unknown as Record<string, unknown>;
    expect(out[key]).toEqual((full as unknown as Record<string, unknown>)[key]);
    expect(fieldStates('site', full, v, []).has(wire)).toBe(false);
    expect(heldEmpty(v, wire)).toBe(false);
  });

  it.each([
    ['services', null, 'services'],
    ['agencies', 'padi', 'agencies'],
    ['phone', 385, 'phone'],
    ['opening_hours', ['Daily'], 'openingHours'],
  ] as const)('a centre’s %s holding %j reads public, with no state', (wire, value, key) => {
    const v = version({ id: 'c1', kind: 'center', fields: { [wire]: value } });
    const out = overlayCenter(fullCentre, v) as unknown as Record<string, unknown>;
    expect(out[key]).toEqual((fullCentre as unknown as Record<string, unknown>)[key]);
    expect(fieldStates('center', fullCentre, v, []).has(wire)).toBe(false);
  });

  it('a value that does not fit leaves the fields that do', () => {
    const v = version({ fields: { country: 5, name: 'Mine', alt_names: null } });
    const out = overlaySite(full, v);
    expect([out.country, out.name, out.altNames]).toEqual(['HR', 'Mine', ['Gull']]);
    expect([...fieldStates('site', full, v, [])]).toEqual([['name', 'yours']]);
  });

  it('an emptied value is the diver’s (R11): null on a text field, [] on a list field, null on a number', () => {
    const v = version({ fields: { description: null, entry: [], alt_names: [], max_depth_m: null } });
    const out = overlaySite(full, v);
    expect([out.description, out.entry, out.altNames, out.maxDepthM]).toEqual([null, [], [], null]);
    const states = fieldStates('site', full, v, []);
    expect(Object.fromEntries(states)).toEqual({ description: 'yours', entry: 'yours', alt_names: 'yours', max_depth_m: 'yours' });
    expect(heldEmpty(v, 'description')).toBe(true);
    expect(heldEmpty(v, 'entry')).toBe(true);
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

// #55, strip 3b's last frame: a field the diver emptied keeps its line where it stood.
describe('heldEmpty', () => {
  it('is a field the version holds with nothing in it: null, blank text, a list with no word', () => {
    const v = version({ fields: { description: null, name: '  ', entry: [], alt_names: ['', '  '], country: 'HR' } });
    expect(heldEmpty(v, 'description')).toBe(true);
    expect(heldEmpty(v, 'name')).toBe(true);
    expect(heldEmpty(v, 'entry')).toBe(true);
    expect(heldEmpty(v, 'alt_names')).toBe(true);
    expect(heldEmpty(v, 'country')).toBe(false);
  });

  it('is never a field the version does not hold, a number, the position, or no version at all', () => {
    const v = version({ fields: { max_depth_m: 0, latitude: 1, longitude: 2, entry: ['boat'] } });
    expect(heldEmpty(v, 'description')).toBe(false);
    expect(heldEmpty(v, 'max_depth_m')).toBe(false);
    expect(heldEmpty(v, 'entry')).toBe(false);
    expect(heldEmpty(v, 'position')).toBe(false);
    expect(heldEmpty(null, 'description')).toBe(false);
  });
});
