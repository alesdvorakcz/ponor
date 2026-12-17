import {
  ON_YOUR_POSITION_M,
  PLACING_MAX_DELTA,
  WORLD_REGION,
  movedFrom,
  needsPosition,
  onYourPosition,
  pickerMapOpening,
  preciseEnough,
  refusedRegion,
  zoomTowards,
  type OpeningInput,
} from './pickerMap';

const at = (latitude: number, longitude: number) => ({ latitude, longitude });
const nothing: OpeningInput = { chosen: null, fix: null, selected: null, anchor: null, dived: [] };

describe('pickerMapOpening', () => {
  it('opens on the chosen place before anything else', () => {
    const region = pickerMapOpening({
      ...nothing,
      chosen: at(42, 15),
      selected: at(45, 14),
      anchor: at(44, 13),
      fix: at(43, 16),
      dived: [at(44, 15)],
    });
    expect(region).toEqual(zoomTowards(at(42, 15)));
  });

  it('opens on the held place before the position', () => {
    const region = pickerMapOpening({ ...nothing, selected: at(45, 14), fix: at(43, 16), dived: [at(44, 15)] });
    expect(region).toMatchObject(at(45, 14));
  });

  it("opens on the dive's site before the position", () => {
    const region = pickerMapOpening({ ...nothing, anchor: at(44, 13), fix: at(43, 16), dived: [at(1, 1)] });
    expect(region).toMatchObject(at(44, 13));
  });

  it('opens on the position before the places dived', () => {
    expect(pickerMapOpening({ ...nothing, fix: at(43, 16), dived: [at(44, 15)] })).toMatchObject(at(43, 16));
    const framed = pickerMapOpening({ ...nothing, dived: [at(43, 16), at(44, 17)] });
    expect(framed).toMatchObject({ latitude: 43.5, longitude: 16.5 });
  });

  it('asks when there is nothing at all', () => {
    expect(pickerMapOpening(nothing)).toBe('ask');
  });
});

describe('needsPosition', () => {
  it('is true only with no chosen, held or anchor place', () => {
    expect(needsPosition({ chosen: null, selected: null, anchor: null, dived: [at(1, 1)] })).toBe(true);
    expect(needsPosition({ chosen: at(1, 1), selected: null, anchor: null, dived: [] })).toBe(false);
    expect(needsPosition({ chosen: null, selected: at(1, 1), anchor: null, dived: [] })).toBe(false);
    expect(needsPosition({ chosen: null, selected: null, anchor: at(1, 1), dived: [] })).toBe(false);
  });
});

describe('zoomTowards', () => {
  it('zooms a lone point to a single place’s span', () => {
    const region = zoomTowards(at(43.1, 16.2));
    expect(region).toMatchObject({ latitude: 43.1, latitudeDelta: 0.02, longitudeDelta: 0.02 });
    // `regionFor` centres longitudes on an arc, so the centre carries float rounding.
    expect(region.longitude).toBeCloseTo(16.2, 9);
  });
});

describe('preciseEnough', () => {
  it('is precise enough at a single place’s zoom and not at a country’s', () => {
    expect(preciseEnough(zoomTowards(at(43, 16)))).toBe(true);
    expect(preciseEnough({ latitude: 43, longitude: 16, latitudeDelta: 3, longitudeDelta: 3 })).toBe(false);
    expect(preciseEnough({ latitude: 43, longitude: 16, latitudeDelta: 1, longitudeDelta: PLACING_MAX_DELTA })).toBe(true);
  });
});

describe('movedFrom', () => {
  const OPENED = { latitude: 43.1, longitude: 16.3, latitudeDelta: 0.02, longitudeDelta: 0.02 };
  it('is no move when the map reports where it opened, zoom aside', () => {
    expect(movedFrom(OPENED, { ...OPENED, latitudeDelta: 0.031 })).toBe(false);
  });
  it('is a move once the centre has gone anywhere else', () => {
    expect(movedFrom(OPENED, { ...OPENED, longitude: 16.3001 })).toBe(true);
    expect(movedFrom(OPENED, { ...OPENED, latitude: 43.0999 })).toBe(true);
  });
});

describe('WORLD_REGION', () => {
  // A region reaching a pole, or spanning the whole 360°, is on MapKit's limits: some versions
  // refuse it with "Invalid Region". The whole-world view stays inside them (review of PR #88).
  it('stays strictly inside what a map accepts', () => {
    expect(Math.abs(WORLD_REGION.latitude) + WORLD_REGION.latitudeDelta / 2).toBeLessThan(90);
    expect(WORLD_REGION.longitudeDelta).toBeLessThan(360);
  });
});

describe('refusedRegion', () => {
  it('frames every place the phone holds', () => {
    expect(refusedRegion([at(43, 16), at(45, 18)])).toMatchObject({ latitude: 44, longitude: 17 });
  });

  it('falls back to the whole world when the phone holds no place', () => {
    expect(refusedRegion([])).toEqual(WORLD_REGION);
  });
});

describe('onYourPosition', () => {
  const fix = at(43.08416, 16.26286);

  it('is true on the very same point', () => {
    expect(onYourPosition(fix, fix)).toBe(true);
  });

  it('is true a little under 50 m away (+0.00044 degrees of latitude, about 49 m)', () => {
    expect(onYourPosition(at(fix.latitude + 0.00044, fix.longitude), fix)).toBe(true);
  });

  it('is false past 50 m (+0.0005 degrees of latitude, about 56 m)', () => {
    expect(onYourPosition(at(fix.latitude + 0.0005, fix.longitude), fix)).toBe(false);
  });

  it('names its radius', () => {
    expect(ON_YOUR_POSITION_M).toBe(50);
  });
});
