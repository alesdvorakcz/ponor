// Run with `node --test 'scripts/catalogue/*.test.mjs'`. Every place here is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { matchPlaces } from './same-place.mjs';

const OURS = '01a2c65d-0000-7000-8000-00000000000a';
const SECOND = '01a2c65d-0000-7000-8000-00000000000b';
// One degree of latitude is 111,195 m on the sphere the comparison measures on.
const north = (metres) => ({ latitude: 10 + metres / 111_195, longitude: 20 });
const other = (names, over = {}) => ({ key: `site:${OURS}`, names: [names].flat(), location: north(0), ...over });
const osm = (names, metres, key = 'osm:node/1') => ({ key, names: [names].flat(), location: north(metres) });
const answered = (...rows) => ({ samePlace: new Map(rows.map((row) => [`${row.id ?? OURS} ${row.key ?? 'osm:node/1'}`, { id: OURS, key: 'osm:node/1', ...row }])) });
const NONE = answered();
const joined = (result) => [...result.joined].map(([key, { key: osmKey, pin }]) => [key, osmKey, pin]);
const asked = (result) => result.asks.map(({ id, key, because }) => [id, key, because]);

test('the same name within 200 m is one place, however it is spelled', () => {
  const found = matchPlaces([other('Kelpstone Réef')], [osm('KELPSTONE REEF', 150)], NONE);
  assert.deepEqual(joined(found), [[`site:${OURS}`, 'osm:node/1', null]]);
  assert.deepEqual(found.asks, []);
});

test('the same name within 5 km asks, and says how far', () => {
  const found = matchPlaces([other('Kelpstone')], [osm('Kelpstone', 1100)], NONE);
  assert.deepEqual(joined(found), []);
  assert.deepEqual(asked(found), [[OURS, 'osm:node/1', 'near']]);
  assert.equal(Math.round(found.asks[0].metres), 1100);
});

test('farther away, or by another name, they are two places', () => {
  const far = matchPlaces([other('Kelpstone')], [osm('Kelpstone', 5100)], NONE);
  const unlike = matchPlaces([other('Kelpstone')], [osm('Stone Gate', 10)], NONE);
  for (const found of [far, unlike]) assert.deepEqual([joined(found), found.asks], [[], []]);
});

test('a name that is only alike asks, also next door', () => {
  assert.deepEqual(asked(matchPlaces([other('Kelpstone')], [osm('USS Kelpstone Shipwreck', 100)], NONE)), [[OURS, 'osm:node/1', 'alike']]);
});

test('a name many places share asks, also next door', () => {
  assert.deepEqual(asked(matchPlaces([other('Lighthouse')], [osm('Lighthouse', 50)], NONE)), [[OURS, 'osm:node/1', 'shared']]);
});

test('two places of that name within 200 m: neither is joined, both are asked about', () => {
  const found = matchPlaces([other('Kelpstone')], [osm('Kelpstone', 50), osm('Kelpstone', 150, 'osm:node/2')], NONE);
  assert.deepEqual(joined(found), []);
  assert.deepEqual(asked(found), [
    [OURS, 'osm:node/1', 'several'],
    [OURS, 'osm:node/2', 'several'],
  ]);
});

test('while two stand next door unanswered, one of the name farther off is asked about as well', () => {
  const found = matchPlaces([other('Kelpstone')], [osm('Kelpstone', 50), osm('Kelpstone', 150, 'osm:node/2'), osm('Kelpstone', 2000, 'osm:node/3')], NONE);
  assert.deepEqual(asked(found).map(([, key, because]) => [key, because]), [
    ['osm:node/1', 'several'],
    ['osm:node/2', 'several'],
    ['osm:node/3', 'near'],
  ]);
});

test('two of ours for one OpenStreetMap place: neither is joined, both are asked about', () => {
  const found = matchPlaces([other('Kelpstone'), other('Kelpstone', { key: `site:${SECOND}`, location: north(20) })], [osm('Kelpstone', 50)], NONE);
  assert.deepEqual(joined(found), []);
  assert.deepEqual(asked(found), [
    [OURS, 'osm:node/1', 'several'],
    [SECOND, 'osm:node/1', 'several'],
  ]);
});

test('the near one of the name is joined, though another stands farther off', () => {
  const found = matchPlaces([other('Kelpstone')], [osm('Kelpstone', 50), osm('Kelpstone', 2000, 'osm:node/2')], NONE);
  assert.deepEqual(joined(found), [[`site:${OURS}`, 'osm:node/1', null]]);
  assert.deepEqual(found.asks, []);
});

test('any name of either counts', () => {
  assert.equal(joined(matchPlaces([other(['K-1', 'Kelpstone'])], [osm(['Wreck of 1941', 'Kelpstone'], 150)], NONE)).length, 1);
});

test('a yes joins at any distance and says whose pin is right', () => {
  const yes = answered({ answer: 'yes', pin: 'ours' });
  const found = matchPlaces([other('Kelpstone')], [osm('Kelpstone', 1100), osm('Kelpstone', 1200, 'osm:node/2')], yes);
  assert.deepEqual(joined(found), [[`site:${OURS}`, 'osm:node/1', 'ours']]);
  assert.deepEqual(found.asks, []);
  // The owner may know what no name tells.
  assert.equal(joined(matchPlaces([other('Kelpstone')], [osm('Stone Gate', 9000)], yes)).length, 1);
});

test('a no parts two of one name for good, and asks no more', () => {
  const no = answered({ answer: 'no' });
  const found = matchPlaces([other('Kelpstone')], [osm('Kelpstone', 150)], no);
  assert.deepEqual([joined(found), found.asks], [[], []]);
  // …which leaves the other one of the name to be joined.
  assert.deepEqual(joined(matchPlaces([other('Kelpstone')], [osm('Kelpstone', 150), osm('Kelpstone', 180, 'osm:node/2')], no)), [
    [`site:${OURS}`, 'osm:node/2', null],
  ]);
});

test('a yes for one of ours outranks another that only has the name', () => {
  const yes = answered({ id: SECOND, answer: 'yes', pin: 'osm' });
  const both = [other('Kelpstone'), other('Stone Gate', { key: `site:${SECOND}` })];
  const found = matchPlaces(both, [osm('Kelpstone', 50)], yes);
  assert.deepEqual(joined(found), [[`site:${SECOND}`, 'osm:node/1', 'osm']]);
  assert.deepEqual(asked(found), [[OURS, 'osm:node/1', 'several']]);
});

test('an answer about a place that is not there any more changes nothing', () => {
  const gone = answered({ key: 'osm:node/9', answer: 'yes', pin: 'osm' }, { id: SECOND, answer: 'no' });
  assert.equal(joined(matchPlaces([other('Kelpstone')], [osm('Kelpstone', 150)], gone)).length, 1);
});

test('an element that is one of our places already is joined to no other, by its name or by a yes', () => {
  const spokenFor = new Set(['osm:node/1']);
  for (const said of [NONE, answered({ answer: 'yes', pin: 'osm' })]) {
    const found = matchPlaces([other('Kelpstone')], [osm('Kelpstone', 50)], said, spokenFor);
    assert.deepEqual([joined(found), asked(found)], [[], [[OURS, 'osm:node/1', 'several']]]);
  }
});

test('two yeses that cannot both be right join nothing until one is taken back', () => {
  const twice = answered({ answer: 'yes', pin: 'osm' }, { id: SECOND, answer: 'yes', pin: 'osm' });
  const both = [other('Kelpstone'), other('Stone Gate', { key: `site:${SECOND}` })];
  const oneElement = matchPlaces(both, [osm('Kelpstone', 50)], twice);
  assert.deepEqual([joined(oneElement), asked(oneElement).map(([, , because]) => because)], [[], ['several', 'several']]);

  const split = answered({ answer: 'yes', pin: 'osm' }, { key: 'osm:node/2', answer: 'yes', pin: 'osm' });
  const onePlace = matchPlaces([other('Kelpstone')], [osm('Kelpstone', 50), osm('Kelpstone', 90, 'osm:node/2')], split);
  assert.deepEqual([joined(onePlace), asked(onePlace).map(([, , because]) => because)], [[], ['several', 'several']]);
});
