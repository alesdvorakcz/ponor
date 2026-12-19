import { distanceKm } from './geo';
import { aroundRegion, centredOn, EUROPE_AFRICA, openingView, WORLD } from './mapOpening';
import { regionContains, type MapPoint, type MapRegion } from './mapSites';

const PRAGUE: MapPoint = { latitude: 50.087, longitude: 14.42 };

/** A point so many kilometres east of another, near enough for a fixture. */
const east = (from: MapPoint, km: number): MapPoint => ({
  latitude: from.latitude,
  longitude: from.longitude + km / (111.32 * Math.cos((from.latitude * Math.PI) / 180)),
});

/** How far the region reaches north of its middle, in kilometres. */
const reachOf = (region: MapRegion): number =>
  distanceKm({ latitude: region.latitude, longitude: 0 }, { latitude: region.latitude + region.latitudeDelta / 2, longitude: 0 });

describe('the opening view', () => {
  it('is Europe, Africa and the Red Sea on a phone', () => {
    expect(openingView({ width: 393, height: 852 })).toEqual(EUROPE_AFRICA);
    expect(EUROPE_AFRICA).toEqual({ latitude: 25, longitude: 20, latitudeDelta: 110, longitudeDelta: 120 });
  });

  it('is the whole world where the window is wider than it is tall', () => {
    const view = openingView({ width: 1280, height: 800 });
    expect(view).toEqual(WORLD);
    for (const place of [
      { latitude: 64.2, longitude: -21.1 }, // Silfra
      { latitude: -17.7, longitude: 177.1 }, // Fiji
      { latitude: 20.8, longitude: -156.7 }, // Hawaii
      { latitude: -43.6, longitude: 146.9 }, // Tasmania
    ]) {
      expect(regionContains(view, place)).toBe(true);
    }
  });
});

describe('around the diver', () => {
  it('reaches the tenth nearest site and no further than it needs to', () => {
    const sites = Array.from({ length: 10 }, (_, i) => east(PRAGUE, (i + 1) * 10));
    const region = aroundRegion(PRAGUE, [east(PRAGUE, 300), ...sites]);
    for (const site of sites) expect(regionContains(region, site)).toBe(true);
    expect(regionContains(region, east(PRAGUE, 300))).toBe(false);
    expect(region.latitude).toBeCloseTo(PRAGUE.latitude);
    expect(region.longitude).toBeCloseTo(PRAGUE.longitude);
  });

  it('stays at least 25 km each way where the sites are thick', () => {
    const sites = Array.from({ length: 10 }, (_, i) => east(PRAGUE, (i + 1) / 2));
    const reach = reachOf(aroundRegion(PRAGUE, sites));
    expect(reach).toBeGreaterThanOrEqual(25);
    expect(reach).toBeLessThan(35);
  });

  it.each([0, 3, 9])('shows 100 km each way while only %i sites are known', (known) => {
    const reach = reachOf(aroundRegion(PRAGUE, Array.from({ length: known }, (_, i) => east(PRAGUE, i + 1))));
    expect(reach).toBeGreaterThanOrEqual(100);
    expect(reach).toBeLessThan(120);
  });

  it('holds the near sites on the other side of 180°', () => {
    const taveuni: MapPoint = { latitude: -18, longitude: 179.9 };
    const sites = Array.from({ length: 10 }, (_, i) => ({ latitude: -18, longitude: -179.9 + i / 100 }));
    const region = aroundRegion(taveuni, sites);
    for (const site of sites) expect(regionContains(region, site)).toBe(true);
    expect(region.longitudeDelta).toBeLessThan(10);
  });

  it('is a region a map accepts near a pole', () => {
    const region = aroundRegion({ latitude: 89, longitude: 15 }, [PRAGUE]);
    expect(region.latitude + region.latitudeDelta / 2).toBeLessThanOrEqual(90);
    expect(region.latitude - region.latitudeDelta / 2).toBeGreaterThanOrEqual(-90);
    expect(region.longitudeDelta).toBeLessThanOrEqual(360);
  });

  it('is a region a map accepts when every site is an ocean away', () => {
    const sites = Array.from({ length: 10 }, (_, i) => ({ latitude: -60 - i, longitude: -120 }));
    const region = aroundRegion({ latitude: 60, longitude: 60 }, sites);
    expect(region.latitudeDelta).toBeLessThanOrEqual(180);
    expect(region.longitudeDelta).toBeLessThanOrEqual(360);
    expect(Math.abs(region.latitude) + region.latitudeDelta / 2).toBeLessThanOrEqual(90);
  });
});

/** **Whether a map stands on the diver** (#159): what keeps *Show where I am* standing on. */
describe('a map centred on a point', () => {
  const region = (over: Partial<MapRegion> = {}): MapRegion => ({ latitude: 28, longitude: 34, latitudeDelta: 1, longitudeDelta: 1, ...over });

  it('is, at its centre and within a twentieth of what it shows', () => {
    expect(centredOn(region(), { latitude: 28, longitude: 34 })).toBe(true);
    expect(centredOn(region(), { latitude: 28.049, longitude: 34 })).toBe(true);
    expect(centredOn(region(), { latitude: 28, longitude: 33.951 })).toBe(true);
  });

  it('is not, further off either way', () => {
    expect(centredOn(region(), { latitude: 28.051, longitude: 34 })).toBe(false);
    expect(centredOn(region(), { latitude: 28, longitude: 33.949 })).toBe(false);
  });

  it('measures by what the map shows: the same step leaves a closer map', () => {
    const close = region({ latitudeDelta: 0.1, longitudeDelta: 0.1 });
    expect(centredOn(close, { latitude: 28.02, longitude: 34 })).toBe(false);
    expect(centredOn(close, { latitude: 28, longitude: 34.02 })).toBe(false);
  });

  it('takes the short way round across the 180° line', () => {
    expect(centredOn(region({ longitude: -179.99 }), { latitude: 28, longitude: 179.99 })).toBe(true);
    expect(centredOn(region({ longitude: -179.9 }), { latitude: 28, longitude: 179.9 })).toBe(false);
  });
});
