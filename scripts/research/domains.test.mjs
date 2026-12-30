import { test } from 'node:test';
import assert from 'node:assert/strict';

import { FIXED_REASONS, closedDomain, homeOf, tenantOf, siteOf, isListed, kindOf, loadDomainLists } from './domains.mjs';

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

// --- shared hosts (#235) --------------------------------------------------------------------

test('on a shared host each customer is a website of its own, elsewhere a subdomain belongs to its site', () => {
  const { shared } = loadDomainLists();
  const same = (a, b) => tenantOf(a, shared) === tenantOf(b, shared);
  assert.ok(same('https://shop.blue.example/x', 'http://www.blue.example/'));
  for (const [ours, theirs] of [
    ['https://blue.wixsite.com/diving', 'https://red.wixsite.com/diving'],
    ['https://blue.jimdofree.com/', 'https://red.jimdofree.com/'],
    ['https://blue.blogspot.com/', 'https://red.blogspot.com/'],
    ['https://blue.blogspot.com.es/', 'https://red.blogspot.com.es/'],
    ['https://blue.webnode.cz/', 'https://red.webnode.cz/'],
    ['https://blue.my.canva.site/', 'https://red.my.canva.site/'],
    ['https://sites.google.com/view/blue/home', 'https://sites.google.com/view/red/home'],
    // The clubs and shops of the queue, and suffixes that only look like somebody's domain.
    ['https://blue.vpdive.com/', 'https://red.vpdive.com/'],
    ['https://blue.asso.fr/', 'https://red.asso.fr/'],
    ['https://blog.naver.com/blue/1', 'https://blog.naver.com/red/1'],
    ['https://blue.uk.com/', 'https://red.uk.com/'],
    ['https://blue.web.id/', 'https://red.web.id/'],
    ['https://blue.in.th/', 'https://red.in.th/'],
    ['https://blue.co.th/', 'https://red.co.th/'],
    ['https://blue.sakura.ne.jp/', 'https://red.sakura.ne.jp/'],
    ['https://blue.coocan.jp/', 'https://red.coocan.jp/'],
    ['https://blue.sslserve.jp/', 'https://red.sslserve.jp/'],
    ['https://blue.at.tf/', 'https://red.at.tf/'],
    ['https://blue.pageride.cz/', 'https://red.pageride.cz/'],
  ]) {
    assert.ok(!same(ours, theirs), `${ours} is not ${theirs}`);
    assert.ok(same(ours, `${ours}#top`));
  }
  assert.ok(same('https://shop.blue.web.id/', 'https://blue.web.id/'));
  assert.ok(same('https://93.184.216.34/a', 'https://93.184.216.34/b'), 'an address with no name is its own');
  assert.ok(same('https://sites.google.com/view/blue/home', 'https://sites.google.com/view/blue/contact'));
  assert.ok(!same('https://blue.wixsite.com/diving', 'https://www.wixsite.com/'), 'nor is the host itself');
  assert.ok(same('https://myblogspot.example/a', 'https://b.myblogspot.example/'), 'a name that only holds the word is no shared host');
});

test('homeOf is where a website starts: its host, or its folder on a host it shares', () => {
  const { shared } = loadDomainLists();
  assert.equal(homeOf('https://www.blue.example/en/home?x=1#a', shared), 'https://www.blue.example/');
  assert.equal(homeOf('https://blue.wixsite.com/diving', shared), 'https://blue.wixsite.com/');
  assert.equal(homeOf('https://sites.google.com/view/blue/home', shared), 'https://sites.google.com/view/blue');
});

test('every shared host is written as it is read: a bare domain, any ending, or folders', () => {
  for (const entry of loadDomainLists().shared) assert.match(entry, /^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:[a-z0-9-]+|\*)(?:\/\*)*$/, entry);
});
