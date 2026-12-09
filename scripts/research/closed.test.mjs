import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { MIN_ANSWERS, MIN_SITES, candidates, pastUrl, probe, probeVerdict } from './closed.mjs';

const lists = { blocked: ['dive-links.com'], directory: [], closed: {} };

let n = 0;
// One result as finish.mjs writes it, cut to what the script reads.
function result({ unreadable = [], facts = [], at = '2026-12-09T10:00:00Z' } = {}) {
  n += 1;
  return {
    key: `osm:node/${n}`,
    researched_at: at,
    facts: facts.map(([url, check = 'found', final = url]) => ({
      source: { kind: 'article', url, final_url: final },
      evidence_check: check,
    })),
    effort: { searches: 3, pages_read: 1, pages_unreadable: unreadable.length, unreadable: unreadable.map(([url, reason]) => ({ url, reason })) },
  };
}
// `count` sites, each refused once by `host` for `reason`.
const refusedBy = (host, reason, count) =>
  Array.from({ length: count }, (_, i) => result({ unreadable: [[`https://${host}/page/${i}`, reason]] }));

test('the thresholds are those of #133: 20 answers on 10 sites', () => {
  assert.equal(MIN_ANSWERS, 20);
  assert.equal(MIN_SITES, 10);
});

test('20 answers with a fixed reason on 10 sites make a candidate; 19 answers or 9 sites do not', () => {
  // `sites` sites, each refused `each` times by `host`.
  const refusals = (host, sites, each) => Array.from({ length: sites }, (_, i) => result({
    unreadable: Array.from({ length: each }, (_, j) => [`https://${host}/${i}/${j}`, 'robots']),
  }));
  const results = [
    ...refusals('ten.example', 10, 2), // 20 answers on 10 sites
    ...refusals('nine.example', 9, 3), // 27 answers, but on 9 sites
    ...refusals('nineteen.example', 19, 1), // 19 answers on 19 sites
  ];
  assert.deepEqual(candidates(results, lists).map((c) => [c.domain, c.answers, c.sites]), [['ten.example', 20, 10]]);
});

test('only answers with a fixed reason count, and the others do not spoil a candidate', () => {
  const results = [
    ...refusedBy('walled.example', 'bot-protection', 20),
    ...refusedBy('walled.example', 'http-404', 4),
    ...refusedBy('missing.example', 'http-404', 40),
    ...refusedBy('slow.example', 'timeout', 15),
    ...refusedBy('slow.example', 'no-text', 15),
    ...refusedBy('listed-now.example', 'closed-domain', 30),
  ];
  const [c, ...rest] = candidates(results, lists);
  assert.deepEqual(rest, []);
  assert.deepEqual(c, { domain: 'walled.example', answers: 20, sites: 20, reasons: ['bot-protection'], listed: false });
});

test('a domain refused for two fixed reasons is a candidate with both', () => {
  const results = [...refusedBy('travel.example.com', 'robots', 12), ...refusedBy('travel.example.com', 'bot-protection', 10)];
  assert.deepEqual(candidates(results, lists)[0].reasons, ['robots', 'bot-protection']);
});

test('a fact found on its pages, or on a subdomain’s, keeps a domain off; an unchecked one does not', () => {
  const base = (host) => refusedBy(host, 'robots', 25);
  const results = [
    ...base('cited.example'), result({ facts: [['https://www.cited.example/ok']] }),
    ...base('sub.example'), result({ facts: [['https://shop.sub.example/ok']] }),
    ...base('moved.example'), result({ facts: [['https://short.link/x', 'found', 'https://moved.example/page']] }),
    ...base('unchecked.example'), result({ facts: [['https://unchecked.example/x', 'unchecked'], ['https://unchecked.example/y', 'not_found']] }),
  ];
  assert.deepEqual(candidates(results, lists).map((c) => c.domain), ['unchecked.example']);
});

test('www. is the same host, and a host is counted apart from its subdomains', () => {
  const results = [
    ...refusedBy('www.padi.example', 'bot-protection', 15), ...refusedBy('padi.example', 'bot-protection', 15),
    ...refusedBy('blog.padi.example', 'bot-protection', 12),
  ];
  assert.deepEqual(
    candidates(results, lists).map((c) => [c.domain, c.answers]),
    [['padi.example', 30]],
  );
});

test('listed domains and their subdomains are marked, blocked ones left out, new ones first', () => {
  const results = [
    ...refusedBy('old.example', 'robots', 50),
    ...refusedBy('www.sub.old.example', 'robots', 30),
    ...refusedBy('dive-links.com', 'robots', 40),
    ...refusedBy('fresh.example', 'no-text', 21),
  ];
  const found = candidates(results, { ...lists, closed: { 'old.example': ['robots'] } });
  assert.deepEqual(found.map((c) => [c.domain, c.listed]), [['fresh.example', false], ['old.example', true], ['sub.old.example', true]]);
});

test('a past URL is the latest one refused for a fixed reason on that very host', () => {
  const results = [
    result({ unreadable: [['https://www.closed.example/old', 'robots']], at: '2026-12-02T10:00:00Z' }),
    result({ unreadable: [['https://www.closed.example/new', 'robots']], at: '2026-12-09T10:00:00Z' }),
    result({ unreadable: [['https://closed.example/gone', 'http-404']], at: '2026-12-10T10:00:00Z' }),
    result({ unreadable: [['https://shop.closed.example/x', 'robots']], at: '2026-12-11T10:00:00Z' }),
  ];
  assert.equal(pastUrl(results, 'closed.example'), 'https://www.closed.example/new');
  // A refusal as closed-domain counts too: it is a page a researcher wanted.
  results.push(result({ unreadable: [['https://closed.example/wanted', 'closed-domain']], at: '2026-12-12T10:00:00Z' }));
  assert.equal(pastUrl(results, 'closed.example'), 'https://closed.example/wanted');
  // Then a subdomain's page, then any page, then the home page.
  assert.equal(pastUrl([results[3]], 'closed.example'), 'https://shop.closed.example/x');
  assert.equal(pastUrl([results[2]], 'closed.example'), 'https://closed.example/gone');
  assert.equal(pastUrl([], 'closed.example'), 'https://closed.example/');
});

test('a probe verdict: read is open, a fixed reason is closed, anything else is unsure', () => {
  assert.equal(probeVerdict({ url: 'u', text: 'x' }), 'open');
  for (const r of ['robots', 'bot-protection', 'robots-unavailable', 'no-text']) assert.equal(probeVerdict({ url: 'u', unreadable: r }), 'closed', r);
  for (const r of ['http-404', 'timeout', 'network']) assert.equal(probeVerdict({ url: 'u', unreadable: r }), 'unsure', r);
});

test('a probe reads the page fresh, past the closed list, and leaves no cache behind', async () => {
  const url = 'https://www.closed.example/page';
  const text = '<html><body><p>' + 'dive site visibility text. '.repeat(40) + '</p></body></html>';
  const calls = [];
  const fetch = async (u) => {
    calls.push(String(u));
    if (String(u) === url) return new Response(text, { status: 200, headers: { 'content-type': 'text/html' } });
    return new Response('nope', { status: 404 });
  };
  const lookup = async () => [{ address: '93.184.216.34', family: 4 }];
  const before = readdirSync(tmpdir()).filter((f) => f.startsWith('ponor-closed-')).length;
  const out = await probe('closed.example', url, { lists: { ...lists, closed: { 'closed.example': ['robots'] } }, fetch, lookup, gapMs: 0 });
  assert.deepEqual(out, { domain: 'closed.example', url, answer: 'read', verdict: 'open' });
  assert.ok(calls.includes(url));
  assert.equal(readdirSync(tmpdir()).filter((f) => f.startsWith('ponor-closed-')).length, before);

  const walled = await probe('closed.example', url, {
    lists, lookup, gapMs: 0, fetch: async () => new Response('', { status: 403 }),
  });
  assert.deepEqual(walled, { domain: 'closed.example', url, answer: 'bot-protection', verdict: 'closed' });
  // The blocked list still holds: a probe never reads dive-links.com.
  const blocked = await probe('dive-links.com', 'https://dive-links.com/', { lists: { ...lists, closed: { 'dive-links.com': ['robots'] } }, fetch, lookup, gapMs: 0 });
  assert.equal(blocked.answer, 'blocked-domain');
});

test('a probe that throws gives an error verdict for its domain instead of ending the report', async () => {
  const fetch = async () => new Response('', { status: 404 });
  const lookup = async () => [{ address: '93.184.216.34', family: 4 }];
  // The clock breaks when the reader stamps the robots.txt it cached: an error, not a refusal.
  const out = await probe('broken.example', 'https://broken.example/x', { lists, fetch, lookup, gapMs: 0, now: () => { throw new Error('clock broke'); } });
  assert.deepEqual(out, { domain: 'broken.example', url: 'https://broken.example/x', answer: 'clock broke', verdict: 'error' });
  assert.equal(probeVerdict({ url: 'u', unreadable: 'closed-domain' }), 'unsure');
});

test('a domain is probed with its own pages, never with those of a more specific listed domain', () => {
  const closed = { 'padi.example': ['bot-protection'], 'travel.padi.example': ['robots'] };
  const travel = result({ unreadable: [['https://travel.padi.example/d/x', 'robots']], at: '2026-12-12T10:00:00Z' });
  const missing = result({ unreadable: [['https://www.padi.example/gone', 'http-404']], at: '2026-12-01T10:00:00Z' });
  const shop = result({ unreadable: [['https://shop.padi.example/y', 'http-404']], at: '2026-12-02T10:00:00Z' });
  assert.equal(pastUrl([travel, missing], 'padi.example', closed), 'https://www.padi.example/gone');
  assert.equal(pastUrl([travel, shop], 'padi.example', closed), 'https://shop.padi.example/y', 'a subdomain listed for nothing of its own is the domain’s');
  assert.equal(pastUrl([travel], 'padi.example', closed), 'https://padi.example/');
  assert.equal(pastUrl([travel, missing], 'travel.padi.example', closed), 'https://travel.padi.example/d/x');
});

test('the CLI prints the candidates and the listed domains without probing when told so', () => {
  const repo = mkdtempSync(path.join(tmpdir(), 'closed-cli-'));
  mkdirSync(path.join(repo, 'sites'));
  const results = [...refusedBy('www.walled.example', 'bot-protection', 22), ...refusedBy('padi.com', 'bot-protection', 20)];
  for (const r of results) writeFileSync(path.join(repo, 'sites', `${r.key.replace(/[:/]/g, '_')}.json`), JSON.stringify(r));
  const r = spawnSync(process.execPath, [new URL('./closed.mjs', import.meta.url).pathname, '--no-probe', '--repo', repo], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /42 results, 42 with their unreadable pages/);
  assert.match(r.stdout, /^ {2}new +walled\.example +22 on 22 sites +bot-protection$/m);
  assert.match(r.stdout, /^ {2}listed +padi\.com +20 on 20 sites +bot-protection$/m);
  assert.match(r.stdout, /not probed/);
  assert.doesNotMatch(r.stdout, /still closed|OPEN/);
});
