// Run with `node --test 'scripts/catalogue/*.test.mjs'`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { CAPS, capValues } from './caps.mjs';

const TRIGGERS = readFileSync(
  new URL('../../supabase/migrations/20260902090700_text_caps.sql', import.meta.url),
  'utf8',
);

/** The caps one trigger function applies, read from its body as file 8 spells them. */
const capsIn = (fn) => {
  const body = TRIGGERS.slice(TRIGGERS.indexOf(`function public.${fn}()`));
  const end = body.indexOf('$$;');
  const text = body.slice(0, end);
  const caps = {};
  for (const [, column, n] of text.matchAll(/new\.(\w+) := left\(new\.\1, (\d+)\)/g)) caps[column] = { text: Number(n) };
  for (const [, column, items, each] of text.matchAll(/new\.(\w+) := public\.cap_text_set\(new\.\1, (\d+), (\d+)\)/g)) {
    caps[column] = { items: Number(items), each: Number(each) };
  }
  return caps;
};

test('the caps are file 8 trigger caps, column for column', () => {
  assert.deepEqual(CAPS.dive_sites, capsIn('cap_site_text'));
  assert.deepEqual(CAPS.dive_centers, capsIn('cap_center_text'));
});

test('text is cut by code points, as left() counts them', () => {
  const fish = '🐠'.repeat(300);
  assert.equal(capValues('dive_sites', { name: fish }).name, '🐠'.repeat(255));
  assert.equal(capValues('dive_sites', { name: null }).name, null);
  assert.equal(capValues('dive_sites', { name: 'Short' }).name, 'Short');
});

test('sets keep their first items, drop nulls, turn other members into text', () => {
  const names = Array.from({ length: 12 }, (_, i) => `n${i}`);
  assert.deepEqual(capValues('dive_sites', { alt_names: names }).alt_names, names.slice(0, 10));
  assert.deepEqual(capValues('dive_sites', { entry: [null, 'a'] }).entry, ['a']);
  // The trigger writes a non-text member as jsonb text, which JS cannot reproduce exactly (`5.0`,
  // `{"a": 1}`); a place holding one would differ from its last values on every run. Our mappers and
  // research's schema only give text, so one is a bug, and it stops the run.
  assert.throws(() => capValues('dive_sites', { entry: ['a', 5] }), /entry holds a member that is not text/);
  assert.deepEqual(capValues('dive_sites', { site_types: 'x' }).site_types, []);
  assert.deepEqual(capValues('dive_centers', { services: ['x'.repeat(50)] }).services, ['x'.repeat(40)]);
});

test('fields without a cap pass through, and the input is not changed', () => {
  const values = { max_depth_m: 30, location: { latitude: 1, longitude: 2 }, name: 'x'.repeat(300) };
  const capped = capValues('dive_sites', values);
  assert.equal(capped.max_depth_m, 30);
  assert.deepEqual(capped.location, { latitude: 1, longitude: 2 });
  assert.equal(values.name.length, 300);
});
