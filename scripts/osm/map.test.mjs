// Run with `node --test 'scripts/osm/*.test.mjs'`. Pure functions: no network, no files.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  addressOf,
  agenciesOf,
  altNames,
  emailOf,
  entryOf,
  inLatinLetters,
  maxDepthM,
  nameOf,
  openingHoursOf,
  osmFacts,
  phoneOf,
  servicesOf,
  siteTypesOf,
  waterBodyOf,
  websiteOf,
  wreckSunkYear,
} from './map.mjs';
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

test('in Latin letters: every letter is Latin, accents and digits included', () => {
  for (const text of ['Blue Hole', 'Għar Ħanżira', 'Île Maskali', 'U-352', 'Hải Phòng', '40 m']) assert.equal(inLatinLetters(text), true, text);
  for (const text of ['شعب جاكسون', 'อ่าวม่วง', '海底地形', 'Москвич под водой', 'Île Moucha جزيرة موشا']) assert.equal(inLatinLetters(text), false, text);
});

test('the name: OSM’s own in Latin letters, else its English one (#120)', () => {
  assert.equal(nameOf({ name: 'Kleines Bootswrack', 'name:en': 'Little Boat Wreck' }), 'Kleines Bootswrack');
  assert.equal(nameOf({ name: 'شعب جاكسون', 'name:en': 'Jackson Reef' }), 'Jackson Reef');
  assert.equal(nameOf({ name: 'Île Moucha جزيرة موشا', 'name:en': ' Moucha Island ' }), 'Moucha Island');
  assert.equal(nameOf({ 'scuba_diving:name': 'エモンズ', 'name:en': 'USS Emmons' }), 'USS Emmons');
  // No English name, or none a diver could read: OSM's own stays.
  assert.equal(nameOf({ name: 'Москвич под водой' }), 'Москвич под водой');
  assert.equal(nameOf({ name: 'อ่าวม่วง', 'name:en': ' ' }), 'อ่าวม่วง');
  assert.equal(nameOf({ name: 'อ่าวม่วง', 'name:en': 'Ао Муанг' }), 'อ่าวม่วง');
  assert.equal(nameOf({ 'name:en': 'Jackson Reef' }), null);
});

test('other names: OSM’s own leads them when the name is its English one (#120)', () => {
  assert.deepEqual(altNames({ name: 'شعب جاكسون', 'name:en': 'Jackson Reef', alt_name: 'Jackson;jackson reef' }), ['شعب جاكسون', 'Jackson']);
  assert.deepEqual(altNames({ name: 'Москвич под водой', alt_name: 'Moskvich' }), ['Moskvich']);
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
  // OSM's own name, when the place goes by its English one, is another name it goes by.
  assert.deepEqual(osmFacts({ name: 'شعب جاكسون', 'name:en': 'Jackson Reef' }), [
    { field: 'alt_name', value: 'شعب جاكسون', evidence: 'name=شعب جاكسون' },
  ]);
});

test('position: a node, a way centre, or nothing', () => {
  assert.deepEqual(position({ lat: 1, lon: 2 }), { latitude: 1, longitude: 2 });
  assert.deepEqual(position({ center: { lat: 3, lon: 4 } }), { latitude: 3, longitude: 4 });
  assert.equal(position({}), null);
});

// ---- centres ----------------------------------------------------------------------------------

test('website: website, then contact:website, then url', () => {
  assert.equal(websiteOf({ url: 'u', 'contact:website': 'c' }), 'c');
  assert.equal(websiteOf({ website: ' w ', url: 'u' }), 'w');
  assert.equal(websiteOf({ url: 'u' }), 'u');
  assert.equal(websiteOf({}), null);
});

test('phone and email: the plain tag, then contact:, several numbers kept as written', () => {
  assert.equal(phoneOf({ phone: '+1 2; +1 3' }), '+1 2; +1 3');
  assert.equal(phoneOf({ 'contact:phone': '+44 1' }), '+44 1');
  assert.equal(emailOf({ 'contact:email': 'a@b.c' }), 'a@b.c');
  assert.equal(emailOf({ email: '  ' }), null);
});

test('address: addr:full wins; else street + housenumber, postcode + city', () => {
  assert.equal(addressOf({ 'addr:full': 'Somewhere 1', 'addr:street': 'X' }), 'Somewhere 1');
  assert.equal(
    addressOf({ 'addr:street': 'Harbour Road', 'addr:housenumber': '12', 'addr:postcode': '12345', 'addr:city': 'Seatown' }),
    'Harbour Road 12, 12345 Seatown',
  );
  assert.equal(addressOf({ 'addr:place': 'Dahab', 'addr:city': 'Dahab' }), 'Dahab, Dahab');
  assert.equal(addressOf({ 'addr:city': 'X' }), 'X');
  assert.equal(addressOf({}), null);
});

test('opening hours as written', () => {
  assert.equal(openingHoursOf({ opening_hours: 'Mo-Su 08:00-18:00' }), 'Mo-Su 08:00-18:00');
  assert.equal(openingHoursOf({}), null);
});

test('services: yes only, each once', () => {
  assert.deepEqual(
    servicesOf({
      'scuba_diving:courses': 'yes',
      'scuba_diving:rental': 'no',
      'scuba_diving:filling': 'yes',
      'scuba_diving:nitrox_filling': 'yes',
      'scuba_diving:trimix_filling': 'yes',
      'scuba_diving:repair': 'yes',
    }),
    ['courses', 'air', 'nitrox', 'trimix', 'repair'],
  );
  assert.deepEqual(servicesOf({ 'scuba_diving:education': 'yes', 'scuba_diving:courses': 'yes' }), ['courses']);
  assert.deepEqual(servicesOf({ 'scuba_diving:air_filling': 'yes', 'scuba_diving:rental': 'yes' }), ['rental', 'air']);
  assert.deepEqual(servicesOf({}), []);
});

test('agencies: known names, SDI or TDI as one, anything else as other once', () => {
  assert.deepEqual(agenciesOf({ 'scuba_diving:organization': 'PADI; ssi / TDI, SDI, Foo, Bar' }), [
    'padi',
    'ssi',
    'sdi_tdi',
    'other',
  ]);
  assert.deepEqual(agenciesOf({ 'scuba_diving:organization': 'CMAS,NAUI,BSAC,RAID,GUE,IANTD' }), [
    'cmas',
    'naui',
    'bsac',
    'raid',
    'gue',
    'iantd',
  ]);
  assert.deepEqual(agenciesOf({}), []);
});
