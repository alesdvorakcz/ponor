// Every centre, page and number here is made up.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { REASONS, reviewCentres, reportCentres } from './centre-review.mjs';

let n = 0;
const fact = (field, value, { published = true, quote = `${field} is ${value}` } = {}) => ({
  field, value, quote, source: { url: 'https://blue.example/', final_url: 'https://blue.example/', read_at: '2026-12-30' },
  evidence_check: published ? 'found' : 'not_found', published, unpublished_because: published ? null : 'not_found',
});
const sign = (kind, extra = {}) => ({ kind, date: null, quote: 'We closed for good', url: 'https://blue.example/news', evidence_check: 'found', reason: null, ...extra });
function result({ name = `Centre ${(n += 1)}`, id = (n += 1), tags = {}, ...rest } = {}) {
  return {
    key: `osm:node/${id}`,
    osm: { id: `node/${id}`, name, lat: 45.3, lon: 14.4, tags: { name, amenity: 'dive_centre', ...tags } },
    research_version: 1,
    researched_at: '2026-12-30T10:00:00Z',
    found: true,
    found_because: 'Its imprint gives our street.',
    kind: 'dive_centre',
    signs: [], facts: [], differs: [], sites: [], review_notes: [], website_proof: 'held',
    effort: { searches: 0, pages_read: 2, pages_unreadable: 0, unreadable: [] },
    ...rest,
  };
}
const reasonsOf = (...results) => reviewCentres(results).entries.map((entry) => [entry.result.key, entry.reasons]);
const only = (r, ...others) => Object.fromEntries(reasonsOf(r, ...others))[r.key] ?? [];

test('a centre whose pages agree with ours is not listed', () => {
  assert.deepEqual(only(result({ signs: [sign('activity')], facts: [fact('website', 'https://blue.example/')] })), []);
});

test('each reason lists what it says', () => {
  assert.deepEqual(only(result({ signs: [sign('closed')] })), ['closed']);
  assert.deepEqual(only(result({ signs: [sign('dead_website', { quote: null, reason: 'network' })] })), ['dead-website']);
  assert.deepEqual(only(result({ kind: 'not_diving' })), ['not-diving']);
  assert.deepEqual(only(result({ found: false, kind: 'unclear' })), ['not-found']);
  assert.deepEqual(only(result({ differs: [{ field: 'phone', ours: '1', theirs: '2' }] })), ['differs']);
  assert.deepEqual(only(result({ review_notes: ['The sign says another name.'] })), ['note']);
});

test('a website that only its name speaks for, and one nothing speaks for, are listed', () => {
  const website = [fact('website', 'https://blue.example/')];
  assert.deepEqual(only(result({ facts: website, website_proof: 'name' })), ['name-only-website']);
  for (const proof of ['held', 'contact']) assert.deepEqual(only(result({ facts: website, website_proof: proof })), [], proof);
  assert.deepEqual(only(result({ website_proof: null })), ['unproven-website']);
  assert.deepEqual(only(result({ website_proof: null, found: false })), ['not-found'], 'a centre nobody found has no website to prove');
  const text = reportCentres(reviewCentres([result({ facts: website, website_proof: 'name', tags: { phone: '+385 51 555 099' } })]));
  assert.ok(text.includes('  website found by its name alone: https://blue.example/, we hold +385 51 555 099: "website is https://blue.example/" (https://blue.example/)'), text);
});

test('a result from before the proof was kept is read by what it holds', () => {
  const website = [fact('website', 'https://blue.example/')];
  assert.deepEqual(only(result({ website_proof: undefined, facts: website })), ['name-only-website']);
  assert.deepEqual(only(result({ website_proof: undefined, facts: website, tags: { website: 'https://blue.example/en' } })), []);
  assert.deepEqual(only(result({ website_proof: undefined, facts: [...website, fact('phone', '051 555 012')], tags: { phone: '+385 51 555 012' } })), []);
  assert.deepEqual(only(result({ website_proof: undefined, tags: { website: 'https://blue.example/en' } })), []);
  assert.deepEqual(only(result({ website_proof: undefined, facts: [] })), ['unproven-website']);
});

test('a sign the check did not find is no reason', () => {
  assert.deepEqual(only(result({ signs: [sign('closed', { evidence_check: 'not_found' }), sign('dead_website', { quote: null, reason: 'robots', evidence_check: 'not_found' })] })), []);
});

test('centres with one website are listed with each other, whichever of us says it', () => {
  const held = result({ tags: { website: 'http://www.blue.example' } });
  const published = result({ facts: [fact('website', 'https://blue.example/')] });
  const unpublished = result({ facts: [fact('website', 'https://blue.example/', { published: false })] });
  const branch = result({ tags: { website: 'https://blue.example/?shop=split' } });
  // What its page says stands before what we hold.
  const moved = result({ tags: { website: 'https://blue.example' }, facts: [fact('website', 'https://moved.example/')] });
  const all = [held, published, unpublished, branch, moved];
  assert.deepEqual(reasonsOf(...all), [[held.key, ['one-website']], [published.key, ['one-website']]]);
  const text = reportCentres(reviewCentres(all));
  assert.ok(text.includes(`the same website: ${published.osm.name} · ${published.key} · 0 m`));
});

test('the counts say which fields differ, and a block gives both sides and the quote behind theirs', () => {
  const differing = result({
    name: 'Blue\u001b[31m Dive',
    differs: [{ field: 'phone', ours: '+385 51 1', theirs: '+385 51 2' }, { field: 'services', ours: ['courses'], theirs: ['courses', 'boat'] }],
    facts: [fact('phone', '+385 51 2', { quote: 'Call\n+385 51 2' }), fact('services', 'boat', { quote: 'our two boats' }), fact('services', 'courses')],
    signs: [sign('closed', { date: '2025-10' })],
  });
  const text = reportCentres(reviewCentres([differing, result({ differs: [{ field: 'phone', ours: 'a', theirs: 'b' }] })]));
  assert.match(text, /^2 results: 2 found, 0 not found\. 2 to look at\./);
  assert.match(text, /^ {5}2 {2}differs +\S.* \(2 phone, 1 services\)$/m);
  assert.ok(text.includes(`Blue [31m Dive · ${differing.key} · dive_centre · 45.3, 14.4 · HR`), 'no control character reaches the terminal');
  assert.ok(text.includes('  phone: ours +385 51 1, theirs +385 51 2: "Call +385 51 2" (https://blue.example/)'));
  assert.ok(text.includes('  services: ours courses, theirs courses, boat: "our two boats" (https://blue.example/)'));
  assert.ok(text.includes('  says it closed (2025-10): "We closed for good" (https://blue.example/news)'));
  assert.ok(text.includes(`  https://www.openstreetmap.org/${differing.osm.id}`));
});

test('a robots.txt that did not load is called that, as the website may still stand', () => {
  const dead = (reason) => reportCentres(reviewCentres([result({ found: false, signs: [sign('dead_website', { quote: null, reason })] })]));
  assert.ok(dead('robots-unavailable').includes('  robots.txt did not load: https://blue.example/news'));
  assert.ok(dead('network').includes('  no answer (network): https://blue.example/news'));
});

test('--only picks the reasons and their order; an unknown one is refused', () => {
  const repo = mkdtempSync(path.join(tmpdir(), 'centre-review-'));
  const run = (...args) => spawnSync(process.execPath, [path.join(import.meta.dirname, 'centre-review.mjs'), '--repo', repo, ...args], { encoding: 'utf8' });
  assert.equal(run().stdout, 'No results yet.\n');
  mkdirSync(path.join(repo, 'centres'));
  const files = [result({ name: 'Lost', found: false, kind: 'unclear' }), result({ name: 'Pool', kind: 'not_diving' }), result({ name: 'Gone', signs: [sign('closed')] })];
  for (const r of files) writeFileSync(path.join(repo, 'centres', `${r.key.replace(/[:/]/g, '_')}.json`), JSON.stringify(r));
  const blocks = (...args) => [...run(...args).stdout.matchAll(/^(\S+) · osm:/gm)].map((m) => m[1]);
  assert.deepEqual(blocks(), ['Gone', 'Pool', 'Lost']);
  assert.deepEqual(blocks('--only', 'not-found,closed'), ['Lost', 'Gone']);
  const bad = run('--only', 'nope');
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /--only takes one or more of: closed, dead-website, not-diving, not-found, unproven-website, name-only-website, differs, one-website, note/);
  assert.equal(REASONS.length, 9);
  assert.equal(JSON.parse(readFileSync(path.join(repo, 'centres', `${files[0].key.replace(/[:/]/g, '_')}.json`), 'utf8')).found, false, 'nothing is changed');
});
