import { test } from 'node:test';
import assert from 'node:assert/strict';

import { FIXED_REASONS, closedDomain, siteOf, isListed, kindOf, loadDomainLists } from './domains.mjs';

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

// --- closed domains (#133) ------------------------------------------------------------------

const ISSUE_133 = {
  'taucher.net': ['no-text'],
  'padi.com': ['bot-protection'],
  'scubadiving.com': ['bot-protection'],
  'diveplannerpro.com': ['robots'],
  'scubaboard.com': ['robots'],
  'divebooker.com': ['bot-protection'],
  'dive.site': ['robots'],
  'travel.padi.com': ['robots', 'bot-protection'],
  'blog.padi.com': ['bot-protection'],
  'diveagainstdebris.org': ['bot-protection'],
  'zubludiving.com': ['bot-protection'],
  'justgottadive.com': ['robots'],
  'kreideseetaucher.de': ['bot-protection'],
  'divers24.com': ['bot-protection'],
  'underwaterphotography.com': ['robots-unavailable'],
  'scubadiverlife.com': ['bot-protection'],
  'maldives-magazine.com': ['robots'],
  'cdws.travel': ['no-text'],
  'volksstimme.de': ['robots'],
};

test('the shipped closed list holds the 19 domains of #133, each with the fixed reasons it refused for', () => {
  const { closed } = loadDomainLists();
  assert.deepEqual(
    Object.fromEntries(Object.entries(closed).map(([d, r]) => [d, [...r].sort()])),
    Object.fromEntries(Object.entries(ISSUE_133).map(([d, r]) => [d, [...r].sort()])),
  );
});

test('every closed entry is a bare lower-case domain with one or more fixed reasons, none repeated', () => {
  for (const [domain, reasons] of Object.entries(loadDomainLists().closed)) {
    assert.match(domain, /^[a-z0-9-]+(\.[a-z0-9-]+)+$/, domain);
    assert.ok(!domain.startsWith('www.'), `${domain} is written without www.`);
    assert.ok(Array.isArray(reasons) && reasons.length > 0, domain);
    assert.equal(new Set(reasons).size, reasons.length, domain);
    for (const r of reasons) assert.ok(FIXED_REASONS.includes(r), `${domain}: ${r} is not a fixed reason`);
  }
});

test('no domain is both blocked and closed: blocked is the rule, closed only today’s fact', () => {
  const { blocked, closed } = loadDomainLists();
  for (const d of blocked) assert.ok(!(d in closed), d);
});

test('closedDomain finds the listed domain a URL falls under, the most specific first', () => {
  const closed = { 'padi.com': ['bot-protection'], 'travel.padi.com': ['robots'] };
  assert.equal(closedDomain('https://www.padi.com/dive-site/x', closed), 'padi.com');
  assert.equal(closedDomain('https://travel.padi.com/d/x', closed), 'travel.padi.com');
  assert.equal(closedDomain('https://pros.padi.com./x', closed), 'padi.com');
  assert.equal(closedDomain('https://notpadi.com/x', closed), null);
  assert.equal(closedDomain('https://example.org/', {}), null);
  assert.equal(closedDomain('https://example.org/', undefined), null);
});
