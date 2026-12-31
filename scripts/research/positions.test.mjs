import { test } from 'node:test';
import assert from 'node:assert/strict';

import { gives, positionsIn } from './positions.mjs';

test('positions are read out of a text however they are written', () => {
  const near = (text, latitude, longitude) => {
    const found = positionsIn(text);
    assert.equal(found.length, 1, text);
    assert.ok(Math.abs(found[0].latitude - latitude) < 0.0001 && Math.abs(found[0].longitude - longitude) < 0.0001, `${text}: ${JSON.stringify(found[0])}`);
  };
  near('at 52.3418, -5.2630 off the island', 52.3418, -5.263);
  near('The chart gives 52.3418, -5.2630.', 52.3418, -5.263);
  near('gives 52 20 30 N, 5 15 45 W there', 52.34167, -5.2625);
  near('gives 52 20.508 N, 5 15.780 W there', 52.3418, -5.263);
  near(`gives 52° 20' 30.6" N, 5° 15' 46.8" W there`, 52.34183, -5.263);
  near('at 52 deg 20.508 min N, 5 deg 15.780 min E', 52.3418, 5.263);
  near('puts it at N52 20.508 W5 15.780 there', 52.3418, -5.263);
  near('near 3.25 S, 61.40 E', -3.25, 61.4);
  assert.deepEqual(positionsIn('a barge 31 m long, 12.5, sunk in 1944'), []);
  assert.deepEqual(positionsIn('version 52.3418, -5.2630.7'), []);
  assert.deepEqual(positionsIn('at 92.3418, -5.2630 or 52 72 8 N, 5 15 45 W'), [], 'no such place on the globe');
});

test('a quote gives a position when it writes that one, to four decimals', () => {
  const quote = "The barge lies at 52 20.508 N, 5 15.780 W, on sand";
  assert.ok(gives(quote, { lat: 52.3418, lon: -5.263 }));
  assert.ok(!gives(quote, { lat: 52.3428, lon: -5.263 }), 'a hundred metres off');
  assert.ok(!gives(quote, { lat: 52.3418, lon: 5.263 }), 'the other side of Greenwich');
  assert.ok(!gives('The barge lies on sand', { lat: 52.3418, lon: -5.263 }));
});

test('the ways pages write a position beyond the plain ones', () => {
  const at = (text) => positionsIn(text).map(({ latitude, longitude }) => [latitude, longitude].map((value) => Math.round(value * 1e4) / 1e4));
  const north = [[52.3418, -5.263]];
  for (const text of [
    'Latitude: 52.3418, Longitude: -5.2630',
    'lat 52.3418 long -5.2630',
    'Lat. 52.3418° N, Long. 5.2630° W',
    'Latitude: 52° 20.508\u2032 N Longitude: 5° 15.780\u2032 W',
    '52.3418 -5.2630',
    '52.3418°, -5.2630°',
    '52.3418; -5.2630',
    '52,3418; -5,2630',
    "52° 20,508' N, 5° 15,780' W",
    '52 20.508 North, 5 15.780 West',
    "N 52° 20.508' and W 5° 15.780'",
    'N: 52.3418, W: 5.2630',
    '52° 20.508´ Nord, 5° 15.780´ Ouest',
    '52.3418, \u22125.2630',
    '52.3418, \u20135.2630',
  ]) assert.deepEqual(at(text), north, text);
  assert.deepEqual(at('\u22128.2739, 115.5926'), [[-8.2739, 115.5926]], 'a real minus');
  assert.deepEqual(at('8° 16.434\u2032 Süd, 115° 35.556\u2032 Ost'), [[-8.2739, 115.5926]]);
});

test('a position with one side left to guess is not read', () => {
  // O is east in German and west in French; one letter alone leaves the other to the reader.
  for (const text of ["52° 20.508' N, 5° 15.780' O", '52.3418, 5.2630 W', '52.3418, 5.2630° West', 'S 8.2739, 115.5926', '8.2739 S, 115.5926', '52.3418, 5.2630 O']) {
    assert.deepEqual(positionsIn(text), [], text);
  }
  for (const text of ['from 12.50 18.30 to 20.10 m', 'between 12.5 and 18.3 m', '12.34 56.78', 'the reef lies 3 N, the wall 5 m']) assert.deepEqual(positionsIn(text), [], text);
});
