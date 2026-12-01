// Run with `node --test 'scripts/catalogue/*.test.mjs'`. No network: the borders ship with the package.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { countryAt } from './country.mjs';

const KNOWN = new Set(
  [...readFileSync(new URL('../../src/i18n/countryNames.ts', import.meta.url), 'utf8').matchAll(/^\s+([A-Z]{2}):/gm)].map(
    (match) => match[1],
  ),
);

test('a point in the sea gets the country whose waters it is in', () => {
  assert.equal(countryAt(35.9027, 14.5156), 'MT'); // the mouth of Marsamxett Harbour, off Valletta
  assert.equal(countryAt(27.8136, 33.9206), 'EG'); // the Red Sea, kilometres offshore
});

test('a territory gets its own code, as a phone names it', () => {
  assert.equal(countryAt(18.4, -66.1), 'PR');
  assert.equal(countryAt(-21.1, 55.5), 'RE');
});

test('open water belongs to no country', () => {
  assert.equal(countryAt(35.0, 18.0), null);
});

test('every code it gives is one the app can name', () => {
  for (const [lat, lon] of [
    [35.9027, 14.5156],
    [27.8136, 33.9206],
    [18.4, -66.1],
    [-21.1, 55.5],
    [12.15, -68.27],
  ]) {
    const code = countryAt(lat, lon);
    assert.ok(KNOWN.has(code), `${code} is not in src/i18n/countryNames.ts`);
  }
});
