// Run with `node --test scripts/osm/`. Jest's default testMatch does not pick up `.mjs`,
// so this stays out of `npm test` and CI's Jest run.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { classifyOsmTags, displayName } from './classify.mjs';

test('a tagged dive centre or dive shop is a centre', () => {
  assert.equal(classifyOsmTags({ amenity: 'dive_centre' }), 'centre');
  assert.equal(classifyOsmTags({ shop: 'scuba_diving' }), 'centre');
});

test('a scuba point with a phone or street address is a centre, unless it is an attraction', () => {
  const shop = { sport: 'scuba_diving', phone: '+393396094156', 'addr:street': 'Via Volterra' };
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

test('a charted wreck too deep, or unnamed, is skipped', () => {
  assert.equal(classifyOsmTags({ 'seamark:type': 'wreck', name: 'X', depth: '55' }), 'skip');
  assert.equal(classifyOsmTags({ 'seamark:type': 'wreck', depth: '12' }), 'skip');
});

test('springboard diving and pools are not dive places', () => {
  assert.equal(classifyOsmTags({ sport: 'diving', leisure: 'sports_centre' }), 'skip');
  assert.equal(classifyOsmTags({ sport: 'scuba_diving', leisure: 'swimming_pool' }), 'skip');
});

test('the name falls back to scuba_diving:name', () => {
  assert.equal(displayName({ 'scuba_diving:name': 'Kempervennen' }), 'Kempervennen');
  assert.equal(displayName({}), null);
});
