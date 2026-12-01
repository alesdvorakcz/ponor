// Run with `node --test 'scripts/osm/*.test.mjs'`. Pure functions: no network, no files.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { altNames, entryOf, maxDepthM, osmFacts, siteTypesOf, waterBodyOf, wreckSunkYear } from './map.mjs';
import { position } from './overpass.mjs';

test('depth: a range gives the larger figure, feet convert, ">50" is empty', () => {
  assert.deepEqual(maxDepthM({ 'scuba_diving:maxdepth': '5-30' }), { value: 30, tag: 'scuba_diving:maxdepth=5-30' });
  assert.equal(maxDepthM({ 'scuba_diving:depth': '100 ft' }).value, 30.5);
  assert.equal(maxDepthM({ 'scuba_diving:maxdepth': '>50' }), null);
});

test('depth: units, separators and the values that stay empty', () => {
  assert.equal(maxDepthM({ 'scuba_diving:maxdepth': '18 m' }).value, 18);
  assert.equal(maxDepthM({ 'scuba_diving:maxdepth': '12.5metres' }).value, 12.5);
  assert.equal(maxDepthM({ 'scuba_diving:maxdepth': '8,24' }).value, 24);
  assert.equal(maxDepthM({ 'scuba_diving:maxdepth': '15;30' }).value, 30);
  assert.equal(maxDepthM({ 'scuba_diving:maxdepth': "60'" }).value, 18.3);
  assert.equal(maxDepthM({ 'scuba_diving:maxdepth': '-5' }), null);
  assert.equal(maxDepthM({ 'scuba_diving:maxdepth': 'deep' }), null);
  assert.equal(maxDepthM({}), null);
});

test('depth: the first tag that is there wins, and plain `depth` counts only on a wreck', () => {
  assert.equal(maxDepthM({ 'scuba_diving:maxdepth': '20', 'scuba_diving:depth': '30' }).value, 20);
  assert.equal(maxDepthM({ depth: '25' }), null);
  assert.deepEqual(maxDepthM({ historic: 'wreck', depth: '25' }), { value: 25, tag: 'depth=25' });
});

test('entry: tokens, sets and the per-way yes tags', () => {
  assert.deepEqual(entryOf({ 'scuba_diving:entry': 'boat;stairs or pier' }), {
    value: ['boat', 'shore'],
    tags: ['scuba_diving:entry=boat;stairs or pier', 'scuba_diving:entry=boat;stairs or pier'],
  });
  assert.deepEqual(entryOf({ 'scuba_diving:entry:boat': 'yes', 'scuba_diving:entry:ladder': 'yes' }), {
    value: ['boat', 'shore'],
    tags: ['scuba_diving:entry:boat=yes', 'scuba_diving:entry:ladder=yes'],
  });
  assert.deepEqual(entryOf({ 'scuba_diving:entry': 'helicopter', 'scuba_diving:entry:boat': 'no' }), { value: [], tags: [] });
});

test('site types: diving types, wreck and reef tags, anything else left out', () => {
  assert.deepEqual(siteTypesOf({ 'scuba_diving:type': 'wall; sharks, reef:sand', 'scuba_diving:type:drift': 'yes' }), {
    value: ['wall', 'reef', 'drift'],
    tags: ['scuba_diving:type=wall; sharks, reef:sand', 'scuba_diving:type=wall; sharks, reef:sand', 'scuba_diving:type:drift=yes'],
  });
  assert.deepEqual(siteTypesOf({ 'seamark:type': 'wreck', natural: 'reef' }), {
    value: ['wreck', 'reef'],
    tags: ['seamark:type=wreck', 'natural=reef'],
  });
  assert.deepEqual(siteTypesOf({ 'scuba_diving:type': 'attraction;artificial_reef' }).value, ['reef']);
  assert.deepEqual(siteTypesOf({ 'scuba_diving:type': 'sea' }), { value: [], tags: [] });
});

test('water body: lakes, river, quarry (three ways), cave, reef; the rest is empty', () => {
  assert.deepEqual(waterBodyOf({ water: 'reservoir' }), { value: 'lake', tag: 'water=reservoir' });
  assert.deepEqual(waterBodyOf({ water: 'river' }), { value: 'river', tag: 'water=river' });
  assert.deepEqual(waterBodyOf({ water: 'quarry' }), { value: 'quarry', tag: 'water=quarry' });
  assert.deepEqual(waterBodyOf({ landuse: 'quarry' }), { value: 'quarry', tag: 'landuse=quarry' });
  assert.deepEqual(waterBodyOf({ 'scuba_diving:type': 'quarry' }), { value: 'quarry', tag: 'scuba_diving:type=quarry' });
  assert.deepEqual(waterBodyOf({ natural: 'cave_entrance' }), { value: 'cave', tag: 'natural=cave_entrance' });
  assert.deepEqual(waterBodyOf({ natural: 'reef' }), { value: 'ocean', tag: 'natural=reef' });
  assert.equal(waterBodyOf({ water: 'canal' }), null);
});

test('wreck year: the four-digit year of any date shape', () => {
  for (const [raw, year] of [['1942', 1942], ['2006-08-12', 2006], ['9 June 1940', 1940]]) {
    assert.deepEqual(wreckSunkYear({ 'wreck:date_sunk': raw }), { value: year, tag: `wreck:date_sunk=${raw}` });
  }
  assert.equal(wreckSunkYear({ 'wreck:date_sunk': 'WWII' }), null);
  assert.equal(wreckSunkYear({}), null);
});

test('other names: split on ;, without the name itself or repeats', () => {
  assert.deepEqual(altNames({ name: 'Blue Hole', alt_name: 'blue hole; Das Loch', 'name:en': 'Das Loch', old_name: ' ' }), ['Das Loch']);
  assert.deepEqual(altNames({ name: 'X' }), []);
});

test('osmFacts lists every mapped field with its tag', () => {
  assert.deepEqual(osmFacts({ historic: 'wreck', 'scuba_diving:entry': 'shore', 'wreck:date_sunk': '9 June 1940' }), [
    { field: 'entry', value: 'shore', evidence: 'scuba_diving:entry=shore' },
    { field: 'site_types', value: 'wreck', evidence: 'historic=wreck' },
    { field: 'wreck_sunk_year', value: 1940, evidence: 'wreck:date_sunk=9 June 1940' },
  ]);
});

test('osmFacts: field order, one fact per set member, evidence is the tag that gave it', () => {
  const facts = osmFacts({
    name: 'Blue Hole',
    alt_name: 'Das Loch;The Hole',
    'scuba_diving:maxdepth': '40',
    'scuba_diving:entry:boat': 'yes',
    'scuba_diving:entry:pier': 'yes',
    'scuba_diving:type': 'wall',
    water: 'lake',
  });
  assert.deepEqual(facts, [
    { field: 'max_depth_m', value: 40, evidence: 'scuba_diving:maxdepth=40' },
    { field: 'entry', value: 'boat', evidence: 'scuba_diving:entry:boat=yes' },
    { field: 'entry', value: 'shore', evidence: 'scuba_diving:entry:pier=yes' },
    { field: 'site_types', value: 'wall', evidence: 'scuba_diving:type=wall' },
    { field: 'water_body', value: 'lake', evidence: 'water=lake' },
    { field: 'alt_name', value: 'Das Loch', evidence: 'alt_name=Das Loch;The Hole' },
    { field: 'alt_name', value: 'The Hole', evidence: 'alt_name=Das Loch;The Hole' },
  ]);
  assert.deepEqual(osmFacts({ name: 'Nothing mapped' }), []);
});

test('position: a node, a way centre, or nothing', () => {
  assert.deepEqual(position({ lat: 1, lon: 2 }), { latitude: 1, longitude: 2 });
  assert.deepEqual(position({ center: { lat: 3, lon: 4 } }), { latitude: 3, longitude: 4 });
  assert.equal(position({}), null);
});
