import { test } from 'node:test';
import assert from 'node:assert/strict';

import { siteOf, isListed, kindOf, loadDomainLists } from './domains.mjs';

test('siteOf folds subdomains and two-label suffixes', () => {
  assert.equal(siteOf('https://attersee-attergau.salzkammergut.at/x.pdf'), 'salzkammergut.at');
  assert.equal(siteOf('https://www.bbc.co.uk/news'), 'bbc.co.uk');
});

test('a listed directory overrides the researcher’s label', () => {
  const lists = { blocked: ['dive-links.com'], directory: ['dive-the-world.com'] };
  assert.equal(kindOf('https://www.dive-the-world.com/a', 'other', lists), 'directory');
  assert.equal(kindOf('https://example.org/a', 'official', lists), 'official');
  assert.equal(isListed('https://sub.dive-links.com/x', lists.blocked), true);
  assert.equal(isListed('https://notdive-links.com/x', lists.blocked), false);
});

test('the shipped lists block dive-links.com', () => {
  assert.ok(loadDomainLists().blocked.includes('dive-links.com'));
});

test('a fully qualified hostname with a trailing dot is still the same site', () => {
  assert.equal(isListed('https://dive-links.com./x', ['dive-links.com']), true);
  assert.equal(siteOf('https://bbc.co.uk./x'), 'bbc.co.uk');
});
