// Builders the tests of places from other sources share (#236): the sources of a run, the run over an
// in-memory catalogue, and what the next one may do. Not a test file itself. Every place here is invented.
import assert from 'node:assert/strict';

import { noAnswers } from './answers.mjs';
import { decide } from './import.mjs';
import { emptyState, result, stateAfter } from './testing.mjs';

export const ID = '01a2c65d-0000-7000-8000-00000000000a';
export const MALTA = { lat: 35.9, lon: 14.5 };
export const BALI = { lat: -8.2739, lon: 115.5926 };
export const SOUTH = '019ad000-0000-7000-8000-0000000000a1';
export const EAST = '019ad000-0000-7000-8000-0000000000b2';
const REGIONS = [
  { id: SOUTH, name: 'South', countries: ['MT'], areas: [{ box: [35.5, 14, 36.5, 15] }] },
  { id: EAST, name: 'East', countries: ['ID'], areas: [{ box: [-9, 115, -8, 116] }] },
];
/** `metres` north of `at`. */
export const north = ({ lat, lon }, metres) => ({ lat: lat + metres / 111_195, lon });

export const other = (over = {}) => ({
  id: ID,
  source: 'wikidata',
  source_id: 'wikidata_Q1',
  name: 'Kelpstone',
  ...MALTA,
  page: 'https://data.example/Q1',
  read_at: '2026-12-30',
  ...over,
});
/** Research of a place OpenStreetMap does not have: no tags, and the name the list gives it. */
export const found = (over = {}) =>
  result({ key: `site:${ID}`, osm: { id: null, name: 'Kelpstone', ...MALTA, tags: {} }, researched_at: '2026-12-30T12:00:00.000Z', ...over });
export const element = (id, at, tags = {}) => ({ type: 'node', id, ...at, tags: { name: 'Kelpstone', sport: 'scuba_diving', ...tags } });
export const answers = (...rows) => ({
  ...noAnswers(),
  samePlace: new Map(rows.map((row) => [`${ID} ${row.key ?? 'osm:node/1'}`, { at: '2027-01-02T10:00:00.000Z', id: ID, key: 'osm:node/1', ...row }])),
});

/** Ids no place of the catalogue has yet. */
const ids = (state) => {
  let n = 0;
  const next = () => (state.places.has(`new-${++n}`) ? next() : `new-${n}`);
  return next;
};
export const run = (inputs, state = emptyState()) =>
  decide({ elements: [], results: [], regions: REGIONS, others: [], answers: answers(), centres: [], places: [], ...inputs }, state, ids(state)).plan;
export const rowsOf = (plan) => plan.provenance.map((row) => [row.source, row.source_id, row.place_id]);
export const quiet = (plan) => {
  for (const part of ['inserts', 'updates', 'provenance', 'layers', 'suggestions', 'forgets', 'merges']) assert.deepEqual(plan[part], [], part);
};
/** Runs the inputs again over what the plan wrote, and expects nothing. */
export const settles = (inputs, plan, before) => {
  const state = stateAfter(plan, before);
  quiet(run(inputs, state));
  return state;
};
