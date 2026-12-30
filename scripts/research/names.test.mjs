// The comparison itself is tested where it came from, through the lists of review.test.mjs. This holds
// what the places without a position (#235) rest on. The names are made up or those of real dive sites.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { fold, folded, isSharedName, oneName, SHARED_NAMES } from './names.mjs';

const same = (a, b) => folded(a).plain === folded(b).plain;
const near = (a, b) => oneName(folded(a), folded(b));

test('one name is one however it is written', () => {
  for (const [a, b] of [
    ['El Águila', 'El Aguila'],
    ['The Odyssey', 'Odyssey'],
    ['Mary’s Place', "MARY'S PLACE"],
    ['Aquarium II', 'Aquarium 2'],
    ['Nord Wand', 'North Wand'],
  ]) assert.ok(same(a, b), `${a} = ${b}`);
});

test('a number or a side tells two places apart, and neither is ever dropped', () => {
  for (const [a, b] of [
    ['2 Mile Reef', '9 Mile Reef'],
    ['Aquarium I', 'Aquarium II'],
    ['Aquarium', 'Aquarium II'],
    ['North Wall', 'South Wall'],
    ['Lighthouse North', 'Lighthouse South'],
  ]) {
    assert.ok(!same(a, b), `${a} is not ${b}`);
    assert.ok(!near(a, b), `${a} is not even near ${b}`);
  }
  // A side only one of them has makes another name, but one worth a look.
  assert.ok(!same('Lighthouse', 'Lighthouse North'));
  assert.ok(near('Lighthouse', 'Lighthouse North'));
});

test('a spelling a letter away is near, not the same', () => {
  for (const [a, b] of [['Confetti Bay', 'Confettis Bay'], ['Seal Cave', 'Seals Cave'], ['Nestor wreck', 'Tugboat Nestor Wreck']]) {
    assert.ok(!same(a, b));
    assert.ok(near(a, b), `${a} ~ ${b}`);
  }
});

test('the shared names hold what #235 lists, each written the way names are compared', () => {
  for (const name of ['Aquarium', 'The Aquarium', 'The Wall', 'Canyon', 'Canyons', 'Lighthouse', 'Coral Garden', 'Coral Gardens', 'The Cave', 'Caves', 'Blue Hole', 'Japanese Garden', 'Japanese Gardens', 'Big Rock']) {
    assert.ok(isSharedName(name), name);
  }
  for (const name of SHARED_NAMES) assert.equal(folded(name).plain, name, `${name} would never be met`);
});

test('a number, a side or a plain word for the place does not make a shared name its own', () => {
  for (const name of ['Aquarium I', 'Aquarium II', 'North Wall', 'Lighthouse Reef', 'Canyon Reef', 'Dive Site Lighthouse', 'Blue Hole South', 'House Reef', 'The Reef', 'Reef 2', 'Wreck']) {
    assert.ok(isSharedName(name), name);
  }
  for (const name of ['Grand Bay Aquarium', 'Blackrock Lighthouse', 'Spooky Channel', '9 Mile Reef', 'Texas', 'Duchess of Kent']) {
    assert.ok(!isSharedName(name), name);
  }
});

test('fold keeps letters of another script whole', () => {
  assert.notEqual(fold('ハハ'), fold('ババ'));
  assert.equal(fold('Σπηλιά'), fold('ΣΠΗΛΙΆ'));
});
