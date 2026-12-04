// Run with `node --test 'scripts/catalogue/*.test.mjs'`. Hand-built elements and results: no network.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { CENTRE_FIELDS, SITE_FIELDS, fieldsOf, sameValue } from './fields.mjs';
import { result } from './testing.mjs';
import { builtFromOsm, correctedFrom, osmValues, overlay, researchValues } from './values.mjs';

const node = (id, tags, lat = 35.9026619, lon = 14.5155983) => ({ type: 'node', id, lat, lon, tags });

test('the field lists', () => {
  assert.deepEqual(fieldsOf('dive_sites'), SITE_FIELDS);
  assert.deepEqual(fieldsOf('dive_centers'), CENTRE_FIELDS);
  assert.ok(SITE_FIELDS.includes('status') && CENTRE_FIELDS.includes('status'));
});

test('a site: the mapping, its country, its key, and every site field present', () => {
  const { table, sourceId, values } = osmValues(
    node(7, { name: 'Reef', sport: 'scuba_diving', 'scuba_diving:maxdepth': '5-30', natural: 'reef' }),
    'site',
  );
  assert.equal(table, 'dive_sites');
  assert.equal(sourceId, 'node/7');
  assert.deepEqual(Object.keys(values).sort(), [...SITE_FIELDS].sort());
  assert.equal(values.name, 'Reef');
  assert.equal(values.country, 'MT');
  assert.deepEqual(values.location, { latitude: 35.9026619, longitude: 14.5155983 });
  assert.equal(values.max_depth_m, 30);
  assert.deepEqual(values.site_types, ['reef']);
  assert.equal(values.water_body, 'ocean');
  assert.equal(values.status, 'active');
  assert.equal(values.research, null);
  assert.equal(values.min_depth_m, null);
  assert.equal(values.region_id, null);
  assert.equal(values.source, 'osm');
});

test('a dive-links site is unclear', () => {
  const { values } = osmValues(node(8, { name: 'X', sport: 'scuba_diving', source: 'dive-links.com;survey' }), 'site');
  assert.equal(values.research, 'unclear');
});

test('a wreck gets its name as wreck_name, and a wreck candidate maps as a site', () => {
  const { table, values } = osmValues(
    node(9, { name: 'HMS Maori', historic: 'wreck', 'wreck:date_sunk': '1942-02-12', depth: '16' }),
    'wreck_candidate',
  );
  assert.equal(table, 'dive_sites');
  assert.equal(values.wreck_name, 'HMS Maori');
  assert.ok(values.site_types.includes('wreck'));
  assert.equal(values.wreck_sunk_year, 1942);
});

test("a centre's values", () => {
  const { table, values } = osmValues(
    {
      type: 'way',
      id: 5,
      center: { lat: 27.8, lon: 33.9 },
      tags: {
        name: 'Blue Divers',
        amenity: 'dive_centre',
        website: 'https://blue.example',
        'addr:street': 'Main',
        'addr:city': 'Town',
        'scuba_diving:rental': 'yes',
        'scuba_diving:organization': 'PADI',
        description: '  A shop.  ',
      },
    },
    'centre',
  );
  assert.equal(table, 'dive_centers');
  assert.deepEqual(Object.keys(values).sort(), [...CENTRE_FIELDS].sort());
  assert.equal(values.website, 'https://blue.example');
  assert.equal(values.address, 'Main, Town');
  assert.deepEqual(values.services, ['rental']);
  assert.deepEqual(values.agencies, ['padi']);
  assert.equal(values.description, 'A shop.');
  assert.equal(values.country, 'EG');
  assert.equal(values.status, 'active');
  assert.equal(values.source, 'osm');
});

test('research: description text, the verdict, a known region only, no → hidden', () => {
  const regions = new Set(['r-1']);
  const verified = researchValues(result({ region: { id: 'r-1', proposal: null } }), regions);
  assert.equal(verified.sourceId, 'node/1');
  assert.equal(verified.verdict, 'verified');
  assert.equal(verified.values.description, 'A wreck on sand.');
  assert.equal(verified.values.research, 'verified');
  assert.equal(verified.values.region_id, 'r-1');
  assert.equal(verified.values.status, 'active');
  assert.equal(verified.values.min_depth_m, 12);
  assert.equal(verified.values.name, null);
  assert.equal(verified.values.wreck_name, null);
  assert.equal('suitable_for_basis' in verified.values, false);

  const unknownRegion = researchValues(result({ region: { id: 'r-9', proposal: null } }), regions);
  assert.equal(unknownRegion.values.region_id, null);
  const no = researchValues(result({ verdict: 'no' }), regions);
  assert.equal(no.values.status, 'hidden');
  assert.equal(no.values.research, null);
  assert.equal('source' in verified.values, false);
});

test('research: a place research calls no dive site because diving is banned there stays, saying so', () => {
  const banned = researchValues(result({ verdict: 'no', notice: 'prohibited' }), new Set());
  assert.equal(banned.verdict, 'no');
  assert.equal(banned.values.status, 'active');
  assert.equal(banned.values.research, null);
  assert.equal(banned.values.notice, 'prohibited');
  // Another notice does not keep a place research found no dive site at.
  assert.equal(researchValues(result({ verdict: 'no', notice: 'sensitive' }), new Set()).values.status, 'hidden');
});

test('research: a region id is matched whatever its case, and kept in lower case', () => {
  const id = '019ad000-0000-7000-8000-0000000000a1';
  const { values } = researchValues(result({ region: { id: id.toUpperCase(), proposal: null } }), new Set([id]));
  assert.equal(values.region_id, id);
});

test('research: a corrected name is the place’s, and OpenStreetMap’s stays as another name of it', () => {
  const osmOf = (tags) => osmValues(node(1, { sport: 'scuba_diving', ...tags }), 'site').values;
  const of = (compact, tags) => researchValues(result({ compact: { ...result().compact, ...compact } }), new Set(), osmOf(tags)).values;

  const corrected = of({ name: 'Messerschmitt 109', alt_names: ['Me 109', 'messerschmitt  109'] }, { name: 'Messerschmit' });
  assert.equal(corrected.name, 'Messerschmitt 109');
  assert.deepEqual(corrected.alt_names, ['Messerschmit', 'Me 109']);

  // Research that found no other name leaves OSM's others in place, under its name.
  const osmOthers = of({ name: 'Soto-umi' }, { name: 'Outer bay', alt_name: 'Outer Sea;Soto-umi' });
  assert.deepEqual(osmOthers.alt_names, ['Outer bay', 'Outer Sea']);

  // OSM takes the correction over: its name is no other name any more.
  assert.deepEqual(of({ name: 'Soto-umi' }, { name: 'Soto-Umi' }).alt_names, []);

  // A name that differs in its accents or in Japanese voicing marks is still one to find it by.
  assert.deepEqual(of({ name: 'Cannón' }, { name: 'Cannon' }).alt_names, ['Cannon']);
  assert.deepEqual(of({ name: 'ババ' }, { name: 'ハハ' }).alt_names, ['ハハ']);

  const untouched = of({ alt_names: ['Me 109'] }, { name: 'Messerschmit' });
  assert.equal(untouched.name, null);
  assert.deepEqual(untouched.alt_names, ['Me 109']);
});

test('a name in another script gives way to its English one, and stays another name (#120)', () => {
  const site = osmValues(node(1, { name: 'شعب جاكسون', 'name:en': 'Jackson Reef', sport: 'scuba_diving' }), 'site');
  assert.equal(site.values.name, 'Jackson Reef');
  assert.deepEqual(site.values.alt_names, ['شعب جاكسون']);
  assert.equal(site.ownName, 'شعب جاكسون');
  const centre = osmValues(node(2, { name: 'อ่าวม่วง ไดฟ์', 'name:en': 'Mango Bay Divers', amenity: 'dive_centre' }), 'centre');
  assert.equal(centre.values.name, 'Mango Bay Divers');
  assert.equal(osmValues(node(3, { name: 'Kleines Bootswrack', 'name:en': 'Little Boat Wreck', sport: 'scuba_diving' }), 'site').values.name, 'Kleines Bootswrack');
});

test('research: OpenStreetMap’s name in another script stays another name, whatever research found (#120)', () => {
  const run = (tags, compact) => {
    const osm = osmValues(node(1, { sport: 'scuba_diving', ...tags }), 'site');
    const res = result({ osm: { ...result().osm, name: tags.name, tags }, compact: { ...result().compact, ...compact } });
    const values = researchValues(res, new Set(), osm.values, osm.ownName).values;
    return { values, shown: overlay(osm.values, values), correctedFrom: correctedFrom(res), builtFromOsm: builtFromOsm(res) };
  };

  // Researched before #120: research's other names hold the English one, not OSM's own.
  const before = run({ name: 'شعب جاكسون', 'name:en': 'Jackson Reef' }, { alt_names: ['Jackson Reef'] });
  assert.equal(before.shown.name, 'Jackson Reef');
  assert.deepEqual(before.shown.alt_names, ['شعب جاكسون']);

  // Research that gave the English name as a correction, before #120, corrects nothing now.
  const same = run({ name: 'الجزر', 'name:en': 'The Islands' }, { name: 'The Islands', alt_names: ['Islands'] });
  assert.equal(same.values.name, null);
  assert.equal(same.shown.name, 'The Islands');
  assert.deepEqual(same.shown.alt_names, ['الجزر', 'Islands']);
  assert.equal(same.correctedFrom, undefined);
  // Its other names hold OSM's own: OSM changing them contradicts nothing research found.
  assert.deepEqual(same.builtFromOsm, ['wreck_name', 'alt_names']);
  assert.deepEqual(run({ name: 'Kleines Bootswrack', 'name:en': 'Little Boat Wreck' }, { alt_names: ['Bootswrack'] }).builtFromOsm, ['wreck_name']);

  // Research corrects the English name as any other.
  const corrected = run({ name: 'อ่าวโตนด', 'name:en': 'Ao Tanot' }, { name: 'Tanote Bay', alt_names: ['Aow Tanote'] });
  assert.equal(corrected.shown.name, 'Tanote Bay');
  assert.deepEqual(corrected.shown.alt_names, ['Ao Tanot', 'อ่าวโตนด', 'Aow Tanote']);
  assert.equal(corrected.correctedFrom, 'Ao Tanot');

  // Where OSM has no name in Latin letters, research's is the name.
  const found = run({ name: 'Москвич под водой' }, { name: 'Moskvich' });
  assert.equal(found.shown.name, 'Moskvich');
  assert.deepEqual(found.shown.alt_names, ['Москвич под водой']);
  assert.equal(found.correctedFrom, 'Москвич под водой');

  // Research with no other names leaves OSM's, its own name first.
  assert.deepEqual(run({ name: 'شعب جاكسون', 'name:en': 'Jackson Reef' }, {}).shown.alt_names, ['شعب جاكسون']);
});

test('research: a corrected name is the wreck’s name where OpenStreetMap’s was', () => {
  const of = (tags) => {
    const osm = osmValues(node(1, { name: 'Ribolovc', ...tags }), 'site').values;
    const corrected = result({ compact: { ...result().compact, name: 'Ribolovac' } });
    return overlay(osm, researchValues(corrected, new Set(), osm).values);
  };
  const wreck = of({ historic: 'wreck' });
  assert.equal(wreck.name, 'Ribolovac');
  assert.equal(wreck.wreck_name, 'Ribolovac');
  assert.equal(of({ sport: 'scuba_diving' }).wreck_name, null);
});

test('overlay: research’s verdict replaces the dive-links unclear mark, a `no` with none; without a result the mark stays', () => {
  const diveLinks = osmValues(node(8, { name: 'UB-81', sport: 'scuba_diving', source: 'www.dive-links.com' }), 'site').values;
  const of = (over) => overlay(diveLinks, researchValues(result(over), new Set(), diveLinks).values);

  const banned = of({ verdict: 'no', notice: 'prohibited' });
  assert.equal(banned.research, null);
  assert.equal(banned.notice, 'prohibited');
  assert.equal(banned.status, 'active');
  assert.equal(of({ verdict: 'no' }).research, null);
  assert.equal(of({ verdict: 'verified' }).research, 'verified');
  assert.equal(of({ verdict: 'unclear' }).research, 'unclear');
  assert.equal(overlay(diveLinks, null).research, 'unclear');
});

test("overlay: research wins except over position and country; research's null or [] keeps OSM's", () => {
  const osm = { name: 'Reef', country: 'MT', max_depth_m: 30, entry: ['shore'], site_types: [], description: 'osm', status: 'active' };
  const research = { name: 'Other', country: 'IT', max_depth_m: 16, entry: [], site_types: ['wall'], description: null, status: 'hidden' };
  assert.equal(overlay(osm, { ...research, name: null }).name, 'Reef');
  assert.deepEqual(overlay(osm, research), {
    name: 'Other',
    country: 'MT',
    max_depth_m: 16,
    entry: ['shore'],
    site_types: ['wall'],
    description: 'osm',
    status: 'hidden',
  });
  assert.equal(overlay(osm, null), osm);
});

test('sameValue: location to 7 decimals, sets in order, null and undefined alike', () => {
  assert.ok(sameValue({ latitude: 35.90266190000001, longitude: 14.5155983 }, { latitude: 35.9026619, longitude: 14.5155983 }));
  assert.ok(!sameValue({ latitude: 35.9026, longitude: 14.5 }, { latitude: 35.9027, longitude: 14.5 }));
  assert.ok(sameValue(['a', 'b'], ['a', 'b']));
  assert.ok(!sameValue(['a', 'b'], ['b', 'a']));
  assert.ok(sameValue(null, undefined));
  assert.ok(!sameValue(null, 0));
  assert.ok(!sameValue([], null));
  assert.ok(sameValue(30, 30));
});
