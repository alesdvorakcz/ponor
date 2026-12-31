// Run with `node --test 'scripts/osm/*.test.mjs'`. jest.config.js leaves `scripts/` out of Jest,
// which cannot load these ES modules, and CI runs them in a step of its own.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { classifyOsmTags, isNamedWreck, displayName } from './classify.mjs';

test('a tagged dive centre or dive shop is a centre', () => {
  assert.equal(classifyOsmTags({ amenity: 'dive_centre' }), 'centre');
  assert.equal(classifyOsmTags({ shop: 'scuba_diving' }), 'centre');
});

test('a scuba point with a phone or street address is a centre, unless it is an attraction', () => {
  const shop = { sport: 'scuba_diving', phone: '+00 000 000 000', 'addr:street': 'Harbour Road' };
  assert.equal(classifyOsmTags(shop), 'centre');
  assert.equal(classifyOsmTags({ ...shop, tourism: 'attraction' }), 'site');
});

test('a diving club, sports centre, shop or dive resort is a centre', () => {
  assert.equal(classifyOsmTags({ sport: 'scuba_diving', club: 'sport' }), 'centre');
  assert.equal(classifyOsmTags({ sport: 'scuba_diving', leisure: 'sports_centre' }), 'centre');
  assert.equal(classifyOsmTags({ sport: 'scuba_diving', shop: 'sports' }), 'centre');
  assert.equal(classifyOsmTags({ sport: 'scuba_diving', tourism: 'hotel' }), 'centre');
});

test('a dive spot is a site, and divespot=no is not', () => {
  assert.equal(classifyOsmTags({ 'scuba_diving:divespot': 'yes' }), 'site');
  assert.equal(classifyOsmTags({ 'scuba_diving:divespot': 'no' }), 'skip');
});

test('scuba among several sport values is still scuba', () => {
  assert.equal(classifyOsmTags({ sport: 'swimming;scuba_diving' }), 'site');
  assert.equal(classifyOsmTags({ sport: 'scuba_diving; snorkeling' }), 'site');
});

test('a wreck tagged for diving is a site', () => {
  assert.equal(classifyOsmTags({ historic: 'wreck', sport: 'scuba_diving' }), 'site');
});

test('a named charted wreck within 40 m is only a candidate', () => {
  assert.equal(classifyOsmTags({ 'seamark:type': 'wreck', name: 'Villon', depth: '17.8' }), 'wreck_candidate');
});

test('a charted wreck too deep, unnamed, or with no charted depth is skipped', () => {
  assert.equal(classifyOsmTags({ 'seamark:type': 'wreck', name: 'X', depth: '55' }), 'skip');
  assert.equal(classifyOsmTags({ 'seamark:type': 'wreck', depth: '12' }), 'skip');
  assert.equal(classifyOsmTags({ historic: 'wreck', name: 'X' }), 'skip');
});

test('a pool with an address is still not a dive centre', () => {
  const pool = { leisure: 'swimming_pool', sport: 'swimming;scuba_diving', 'addr:street': 'Harbour Road' };
  assert.equal(classifyOsmTags(pool), 'skip');
  assert.equal(classifyOsmTags({ ...pool, amenity: 'dive_centre' }), 'centre');
});

test('a deep pool tagged as a dive spot is still a pool', () => {
  assert.equal(classifyOsmTags({ leisure: 'swimming_pool', 'scuba_diving:divespot': 'yes', name: 'Deep Pool' }), 'skip');
  assert.equal(classifyOsmTags({ leisure: 'swimming_pool', 'scuba_diving:divespot': 'yes', shop: 'scuba_diving' }), 'centre');
});

test('springboard diving and pools are not dive places', () => {
  assert.equal(classifyOsmTags({ sport: 'diving', leisure: 'sports_centre' }), 'skip');
  assert.equal(classifyOsmTags({ sport: 'scuba_diving', leisure: 'swimming_pool' }), 'skip');
});

test('the name falls back to scuba_diving:name', () => {
  assert.equal(displayName({ 'scuba_diving:name': 'Kempervennen' }), 'Kempervennen');
  assert.equal(displayName({}), null);
});

test('isNamedWreck: a wreck with a name, whatever its depth, and no other element', () => {
  assert.equal(isNamedWreck({ name: 'Kelpstone', historic: 'wreck' }), true);
  assert.equal(isNamedWreck({ name: 'Kelpstone', 'seamark:type': 'wreck', depth: '80' }), true);
  assert.equal(isNamedWreck({ historic: 'wreck' }), false);
  assert.equal(isNamedWreck({ name: 'Kelpstone', sport: 'scuba_diving' }), false);
  // The queue's rule does not change: such a wreck is still no candidate by its tags alone.
  assert.equal(classifyOsmTags({ name: 'Kelpstone', historic: 'wreck' }), 'skip');
});
