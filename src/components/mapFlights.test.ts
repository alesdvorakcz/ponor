import { Platform } from 'react-native';
import type MapView from 'react-native-maps';

import { type MapRegion } from '../domain/mapSites';
import { mapFlights } from './mapFlights';

/**
 * **When a map in flight is asked where it is** (review of PR #208). What the rest of `mapFlights` does is
 * `DiveMap.test.tsx`'s, through the map; this is the waiting, against a map whose camera the test flies.
 * Asking puts the camera where it stands, so asking too early would leave the map there, short of the diver.
 */
const OPENS_ON: MapRegion = { latitude: 44, longitude: 15, latitudeDelta: 5, longitudeDelta: 5 };
const BONAIRE: MapRegion = { latitude: 12.16, longitude: -68.28, latitudeDelta: 0.5, longitudeDelta: 0.5 };

interface Camera { center: { latitude: number; longitude: number }; altitude?: number; heading: number; pitch: number }
const camera = (latitude: number, longitude: number, altitude: number | undefined = 181_000): Camera => ({ center: { latitude, longitude }, altitude, heading: 0, pitch: 0 });

/** A map whose camera stands wherever `at` says, and which keeps what it is told. */
function flown(at: () => Camera) {
  const nudged: Camera[] = [];
  const put: [MapRegion, number][] = [];
  const getCamera = jest.fn(async () => at());
  const map = {
    getCamera,
    setCamera: (to: Camera) => nudged.push(to),
    animateToRegion: (to: MapRegion, duration: number) => put.push([to, duration]),
  } as unknown as MapView;
  return { map, nudged, put, getCamera };
}

const pass = (milliseconds: number) => jest.advanceTimersByTimeAsync(milliseconds);

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

it('asks once two readings of the camera agree, and leaves the middle where it is', async () => {
  const { map, nudged } = flown(() => camera(12.16, -68.28));
  const flights = mapFlights(OPENS_ON);
  flights.flown(map, BONAIRE);
  flights.setOff();
  await pass(749);
  expect(nudged).toEqual([]);
  await pass(1);
  expect(nudged).toHaveLength(1);
  expect(nudged[0]?.center).toEqual({ latitude: 12.16, longitude: -68.28 });
  expect(nudged[0]?.altitude).toBeGreaterThan(181_000);
  expect(nudged[0]?.altitude).toBeLessThan(181_001);
  await pass(5000);
  expect(nudged).toHaveLength(1);
});

// Bali to Bonaire, as it was measured on the simulator: still over the Caribbean at nine tenths of a second.
it('waits for as long as the map is still on its way', async () => {
  const began = Date.now();
  const { map, nudged } = flown(() => {
    const share = Math.min((Date.now() - began) / 2200, 1);
    return camera(-8.34 + 20.5 * share, 115.6 + 176.12 * share);
  });
  const flights = mapFlights(OPENS_ON);
  flights.flown(map, BONAIRE);
  flights.setOff();
  await pass(2200);
  expect(nudged).toEqual([]);
  await pass(600);
  expect(nudged).toHaveLength(1);
  expect(nudged[0]?.center.latitude).toBeCloseTo(12.16, 9);
});

it('does not take a map that only comes closer for one that has landed', async () => {
  const began = Date.now();
  const { map, nudged } = flown(() => camera(12.16, -68.28, 400_000 - 100 * Math.min(Date.now() - began, 2000)));
  const flights = mapFlights(OPENS_ON);
  flights.flown(map, BONAIRE);
  flights.setOff();
  await pass(2000);
  expect(nudged).toEqual([]);
  await pass(600);
  expect(nudged).toHaveLength(1);
});

it.each([
  ['the map says where it is', (flights: ReturnType<typeof mapFlights>) => flights.rested(BONAIRE)],
  ['the diver takes hold of it', (flights: ReturnType<typeof mapFlights>) => flights.setOff()],
  ['it is gone', (flights: ReturnType<typeof mapFlights>) => flights.over()],
])('stops asking when %s between two readings', async (_what, happens) => {
  const { map, nudged, getCamera } = flown(() => camera(12.16, -68.28));
  const flights = mapFlights(OPENS_ON);
  flights.flown(map, BONAIRE);
  flights.setOff();
  await pass(600);
  expect(getCamera).toHaveBeenCalledTimes(1);
  happens(flights);
  await pass(5000);
  expect(nudged).toEqual([]);
  expect(getCamera).toHaveBeenCalledTimes(1);
});

it('does not act on a reading that comes back after the diver took hold of the map', async () => {
  const { map, nudged, getCamera } = flown(() => camera(12.16, -68.28));
  const flights = mapFlights(OPENS_ON);
  flights.flown(map, BONAIRE);
  flights.setOff();
  await pass(600);
  let answer: (at: Camera) => void = () => {};
  getCamera.mockReturnValue(new Promise((resolve) => (answer = resolve)));
  await pass(150);
  flights.setOff();
  answer(camera(12.16, -68.28));
  await pass(5000);
  expect(nudged).toEqual([]);
});

it('a flight that never sets off is put there, and then asked the same way', async () => {
  const { map, nudged, put } = flown(() => camera(12.16, -68.28));
  const flights = mapFlights(OPENS_ON);
  flights.flown(map, BONAIRE);
  await pass(250);
  expect(put).toEqual([[BONAIRE, 0]]);
  expect(nudged).toEqual([]);
  await pass(250);
  expect(nudged).toHaveLength(1);
});

it('lets a map be that cannot say how high it stands, or anything at all', async () => {
  const blind = flown(() => ({ center: { latitude: 12.16, longitude: -68.28 }, heading: 0, pitch: 0 }));
  const flights = mapFlights(OPENS_ON);
  flights.flown(blind.map, BONAIRE);
  flights.setOff();
  await pass(5000);
  expect(blind.nudged).toEqual([]);
  expect(blind.getCamera).toHaveBeenCalledTimes(1);
  blind.getCamera.mockRejectedValue(new Error('no map'));
  flights.flown(blind.map, BONAIRE);
  flights.setOff();
  await pass(5000);
  expect(blind.nudged).toEqual([]);
});

it('watches nothing on Android', async () => {
  const os = jest.replaceProperty(Platform, 'OS', 'android');
  const { map, put, getCamera } = flown(() => camera(12.16, -68.28));
  const flights = mapFlights(OPENS_ON);
  flights.flown(map, BONAIRE);
  flights.setOff();
  await pass(5000);
  expect(put).toEqual([]);
  expect(getCamera).not.toHaveBeenCalled();
  os.restore();
});
