// Every centre, page, number and site here is made up.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { checkCentre, centreResult, centreSchemaErrors, validateCentreDraft } from './centre-check.mjs';

const lists = { blocked: ['blocked.example'], directory: ['dir.example'], social: ['social.example'], shared: ['host.example', 'pages.example/*'], closed: {} };
const entry = {
  key: 'osm:node/42', name: 'Blue Dive', lat: 45.1, lon: 13.6, country: 'HR', kind: 'centre', tier: 1,
  held: { website: 'https://blue.example/', phone: '+385 51 123 456' },
  tags: { name: 'Blue Dive', amenity: 'dive_centre' },
};
const HOME = 'https://blue.example/';
const SITES = 'https://www.blue.example/sites';

const fact = (field, value, quote, url = HOME, extra = {}) => ({ field, value, quote, url, ...extra });
const site = (name, quote, extra = {}) => ({
  name, quote, url: SITES, goes_there: true, abroad: false, max_depth_m: null, depth_quote: null, types: [], where: null, coordinates: null, ...extra,
});
const draftWith = (extra = {}) => ({
  key: entry.key,
  found: true,
  found_because: 'Its imprint gives the same street and phone as ours.',
  kind: 'dive_centre',
  signs: [],
  facts: [],
  sites: [],
  review_notes: [],
  effort: { searches: 0, pages_read: 2, pages_unreadable: 0 },
  ...extra,
});
const pages = (map) => async (url) => {
  const page = map[url];
  if (page === undefined) return { url, unreadable: 'http-404' };
  if (page.unreadable) return { url, ...page };
  const { text, finalUrl = url } = typeof page === 'string' ? { text: page } : page;
  return { url, finalUrl, title: 'T', readAt: '2026-12-30', kind: 'html', text };
};
const check = (draft, map, e = entry) => checkCentre({ draft, entry: e, pageOf: pages(map), lists });
const why = ({ facts }) => facts.map((f) => f.unpublished_because);
const errorsOf = (extra, e = entry) => validateCentreDraft(draftWith(extra), e);

// ---- facts ----------------------------------------------------------------------------------

test('a fact is published only when its quote is on the centre\'s own page and gives the value', async () => {
  const checked = await check(draftWith({
    facts: [
      fact('phone', '+385 91 555 0123', 'Call us: 091 555 0123'),
      fact('phone', '+385 91 555 0124', 'Call us: 091 555 0123'),
      fact('email', 'info@blue.example', 'Write to us at any time'),
      fact('email', 'sales@blue.example', 'Write to us at any time'),
      fact('address', 'Obala 1, 51000 Rijeka', 'You find us at Obala 1, 51000 Rijeka'),
      fact('address', 'Obala 2, Rijeka', 'You find us at Obala 1, 51000 Rijeka'),
      fact('services', 'courses', 'We teach beginners'),
      fact('services', 'boat', 'We have two boats'),
    ],
  }), { [HOME]: 'Blue Dive\nCall us: 091 555 0123\nWrite to us at any time: info@blue.example\nYou find us at Obala 1, 51000 Rijeka\nWe teach beginners' });
  assert.deepEqual(why(checked), [null, 'value_not_in_quote', null, 'value_not_in_quote', null, 'value_not_in_quote', null, 'not_found']);
  assert.deepEqual(checked.facts[0], {
    field: 'phone',
    value: '+385 91 555 0123',
    quote: 'Call us: 091 555 0123',
    source: { url: HOME, final_url: HOME, read_at: '2026-12-30' },
    evidence_check: 'found',
    published: true,
    unpublished_because: null,
  });
});

test('a directory, a blocked page, somebody else\'s page and an unreadable one publish nothing', async () => {
  const quote = 'Blue Dive offers courses';
  const checked = await check(draftWith({
    facts: ['https://dir.example/blue', 'https://blocked.example/x', 'https://tourism.example/diving', 'https://blue.example/gone', SITES].map((url) => fact('services', 'courses', quote, url)),
  }), { 'https://dir.example/blue': quote, 'https://blocked.example/x': quote, 'https://tourism.example/diving': quote, [SITES]: quote });
  assert.deepEqual(why(checked), ['directory', 'blocked_source', 'not_own_page', 'unchecked', null]);
});

test('a centre\'s own website is the one we hold, where that leads, or the one it says it has on its own page', async () => {
  const quote = 'Blue Dive offers courses';
  const moved = 'https://bluedive.example/';
  // Where the website we hold redirects to.
  const redirected = await check(draftWith({ facts: [fact('services', 'courses', quote), fact('services', 'boat', quote, moved)] }), {
    [HOME]: { text: quote, finalUrl: moved },
    [moved]: quote,
  });
  assert.deepEqual(why(redirected), [null, null]);
  // One the search found: its own page has to name it.
  const none = { ...entry, held: {} };
  const facts = [fact('website', moved, 'Welcome to Blue Dive', moved), fact('services', 'courses', quote, `${moved}courses`)];
  const map = { [moved]: 'Welcome to Blue Dive', [`${moved}courses`]: quote };
  assert.deepEqual(why(await check(draftWith({ facts }), map, none)), [null, null]);
  assert.deepEqual(why(await check(draftWith({ facts: facts.slice(1) }), map, none)), ['not_own_page']);
  // A page elsewhere that says what the centre's website is makes neither its own.
  const said = [fact('website', moved, 'The website of Blue Dive', 'https://tourism.example/'), fact('services', 'courses', quote, 'https://tourism.example/')];
  assert.deepEqual(why(await check(draftWith({ facts: said }), { 'https://tourism.example/': `The website of Blue Dive is bluedive.example. ${quote}` }, none)), ['not_own_page', 'not_own_page']);
});

test('a website is the centre\'s own only when its quote there names the centre', async () => {
  const web = 'https://bluedive.example/';
  const known = { ...entry, held: {}, tags: { name: 'Плава Роница', 'name:en': 'Blue Dive', alt_name: 'BD Diving' } };
  const own = async (quote, extra = [], text = quote) => {
    const facts = [fact('website', web, quote, web), fact('services', 'courses', 'We teach beginners', web), ...extra];
    return why(await check(draftWith({ facts }), { [web]: `${text}\nWe teach beginners`, [`${web}about`]: 'We are Red Dive of Rijeka' }, known)).slice(0, 2);
  };
  for (const quote of ['Welcome to BLUE DIVE', 'Плава роница, Rijeka', 'BD Diving since 1993']) assert.deepEqual(await own(quote), [null, null], quote);
  for (const quote of ['Your diving centre in Rijeka', 'Welcome to Red Dive']) assert.deepEqual(await own(quote), ['not_own_page', 'not_own_page'], quote);
  assert.deepEqual(await own('Welcome to Blue'), ['not_own_page', 'not_own_page'], 'a part of the name is not the name');
  // Another name counts once a page of that website gives it as the centre's.
  const name = fact('name', 'Red Dive', 'We are Red Dive of Rijeka', `${web}about`);
  assert.deepEqual(await own('Welcome to Red Dive', [name]), [null, null]);
  assert.deepEqual(await own('Welcome to Red Dive', [{ ...name, quote: 'We are called Red Dive' }]), ['not_own_page', 'not_own_page'], 'a name whose quote is not there');
});

test('a page on a social network is nobody\'s own website, and on a shared host only the centre\'s part is', async () => {
  const quote = 'Blue Dive offers courses';
  const at = async (website, url) => why(await check(draftWith({ facts: [fact('services', 'courses', quote, url)] }), { [url]: quote }, { ...entry, held: { website } }))[0];
  assert.equal(await at('https://social.example/bluedive', 'https://social.example/bluedive'), 'not_own_page');
  assert.equal(await at('https://blue.host.example/', 'https://blue.host.example/courses'), null);
  assert.equal(await at('https://blue.host.example/', 'https://red.host.example/courses'), 'not_own_page');
  assert.equal(await at('https://pages.example/blue', 'https://pages.example/blue/courses'), null);
  assert.equal(await at('https://pages.example/blue', 'https://pages.example/red'), 'not_own_page');
  assert.equal(await at('https://blue.example/', 'https://shop.blue.example/courses'), null, 'a subdomain of its own is its own');
});

test('an agency has to be named in the quote', async () => {
  const checked = await check(draftWith({ facts: [fact('agencies', 'padi', 'We teach by PADI rules'), fact('agencies', 'ssi', 'We teach by PADI rules'), fact('agencies', 'other', 'We teach by PADI rules')] }), { [HOME]: 'We teach by PADI rules' });
  assert.deepEqual(why(checked), [null, 'value_not_in_quote', null]);
});

test('a website\'s path is kept only when that page was read or is printed; else its host is', async () => {
  const quote = 'Welcome to Blue Dive';
  const valueOf = async (value, { text = quote, read = [] } = {}) => {
    const checked = await checkCentre({
      draft: draftWith({ facts: [fact('website', value, quote)] }), entry, lists, wasRead: (url) => read.includes(url),
      pageOf: pages({ [HOME]: text }),
    });
    return [checked.facts[0].value, checked.unpublished];
  };
  assert.deepEqual(await valueOf('https://blue.example/'), ['https://blue.example/', []]);
  assert.deepEqual(await valueOf('https://blue.example/en/home'), ['https://blue.example/', ['facts[0].value: path_not_seen']]);
  assert.deepEqual(await valueOf('https://blue.example/en/home', { read: ['https://blue.example/en/home'] }), ['https://blue.example/en/home', []]);
  assert.deepEqual(await valueOf('https://blue.example/en/home', { text: `${quote}: www.blue.example/en/home` }), ['https://blue.example/en/home', []]);
});

test('what a person\'s own contact says is left out whole, and counted', async () => {
  const checked = await check(draftWith({
    facts: [fact('phone', '+385 98 555 7777', 'Ana, instructor: 098 555 7777', HOME, { person: true }), fact('phone', '091 555 0123', 'Call us: 091 555 0123')],
  }), { [HOME]: 'Call us: 091 555 0123\nAna, instructor: 098 555 7777' });
  assert.equal(checked.facts.length, 1);
  assert.equal(checked.dropped_personal, 1);
  assert.ok(!JSON.stringify(centreResult(checked, { researchedAt: 'now', unreadable: [] })).includes('7777'));
});

test('a published value that contradicts ours is told, and one that is not published is not', async () => {
  const checked = await check(draftWith({
    facts: [fact('phone', '091 555 0123', 'Call us: 091 555 0123'), fact('website', 'https://blue.example/hr', 'Never on the page')],
  }), { [HOME]: 'Call us: 091 555 0123' });
  assert.deepEqual(checked.differs, [{ field: 'phone', ours: '+385 51 123 456', theirs: '091 555 0123' }]);
});

// ---- the shape of a draft -------------------------------------------------------------------

test('a good draft has no errors; each broken part is named', () => {
  assert.deepEqual(errorsOf({}), []);
  const says = (extra, pattern) => assert.match(errorsOf(extra).join('\n'), pattern);
  says({ key: 'osm:node/1' }, /does not match the queue entry/);
  says({ found: 'yes' }, /found must be true or false/);
  says({ found_because: ' ' }, /found_because/);
  says({ kind: 'hotel' }, /kind must be one of dive_centre\/dive_shop\/dive_club\/not_diving\/unclear/);
  says({ review_notes: [1] }, /review_notes\[0\]/);
  says({ effort: { searches: 1 } }, /effort needs/);
  says({ facts: [fact('fax', '1', 'q')] }, /facts\[0\]\.field "fax"/);
  says({ facts: [fact('services', 'parking', 'q')] }, /facts\[0\]\.value for services must be one of air\/nitrox/);
  says({ facts: [fact('agencies', 'PADI', 'q')] }, /facts\[0\]\.value for agencies must be one of padi/);
  says({ facts: [fact('phone', 'call me', 'q')] }, /facts\[0\]\.value for phone/);
  says({ facts: [fact('email', 'at blue', 'q')] }, /facts\[0\]\.value for email/);
  says({ facts: [fact('website', 'blue.example', 'q')] }, /facts\[0\]\.value for website/);
  says({ facts: [fact('address', 'x'.repeat(256), 'q')] }, /at most 255/);
  says({ facts: [fact('about', 'Two\nlines', 'q')] }, /facts\[0\]\.value for about/);
  says({ facts: [fact('phone', '091 555 0123', 'w '.repeat(26))] }, /longer than 25 words/);
  says({ facts: [fact('phone', '091 555 0123', '')] }, /facts\[0\]\.quote/);
  says({ facts: [fact('phone', '091 555 0123', 'q', 'ftp://blue.example')] }, /facts\[0\]\.url/);
  says({ facts: [fact('phone', '091 555 0123', 'q', HOME, { person: 'no' })] }, /facts\[0\]\.person/);
  assert.deepEqual(validateCentreDraft([], entry), ['the draft is not a JSON object']);
});

test('a centre nobody searched for is not a centre that was not found, and a page nobody read finds none', () => {
  const effort = (searches, pages_read) => ({ effort: { searches, pages_read, pages_unreadable: 0 } });
  assert.match(errorsOf({ found: false, ...effort(0, 1) }).join('\n'), /release\.mjs/);
  assert.deepEqual(errorsOf({ found: false, ...effort(1, 0) }), []);
  assert.match(errorsOf({ found: true, ...effort(1, 0) }).join('\n'), /pages_read is 0/);
  const facts = [fact('services', 'courses', 'q')];
  assert.match(errorsOf({ found: false, facts, ...effort(1, 1) }).join('\n'), /found is false/);
});

// ---- signs ----------------------------------------------------------------------------------

test('a sign of activity needs a date its quote gives; nothing says that a centre is open', async () => {
  const sign = (extra) => ({ kind: 'activity', date: '2026-06', quote: 'Trip to Vis, 15 June 2026', url: HOME, ...extra });
  assert.deepEqual(errorsOf({ signs: [sign()] }), []);
  assert.deepEqual(errorsOf({ signs: [sign({ date: '2027-01-08', quote: 'Freitag 08.01.27' })] }), []);
  assert.match(errorsOf({ signs: [sign({ date: '2025' })] }).join('\n'), /signs\[0\]\.date 2025 is not in its quote/);
  assert.match(errorsOf({ signs: [sign({ date: 'June' })] }).join('\n'), /signs\[0\]\.date/);
  assert.match(errorsOf({ signs: [sign({ kind: 'open' })] }).join('\n'), /signs\[0\]\.kind must be one of activity\/closed\/dead_website/);
  assert.match(errorsOf({ signs: [{ kind: 'closed', url: HOME }] }).join('\n'), /signs\[0\]\.quote/);
  const checked = await check(draftWith({ signs: [sign(), sign({ quote: 'Trip to Vis, 16 June 2026' })] }), { [HOME]: 'News: Trip to Vis, 15 June 2026' });
  assert.deepEqual(checked.signs.map((s) => s.evidence_check), ['found', 'not_found']);
});

test('a dead website is one that does not answer, not one that refuses us, or a page that says so', async () => {
  const dead = (url, quote) => ({ kind: 'dead_website', url, ...(quote ? { quote } : {}) });
  const map = { 'https://a.example/': { unreadable: 'network' }, 'https://b.example/': { unreadable: 'robots' }, 'https://c.example/': 'This domain is for sale', 'https://d.example/': 'Blue Dive' };
  const checked = await check(draftWith({ signs: [...Object.keys(map).slice(0, 2).map((url) => dead(url)), dead('https://c.example/', 'This domain is for sale'), dead('https://d.example/'), dead('https://e.example/')] }), map);
  assert.deepEqual(checked.signs.map((s) => [s.evidence_check, s.reason ?? null]), [['found', 'network'], ['not_found', 'robots'], ['found', null], ['not_found', null], ['found', 'http-404']]);
});

// ---- the sites it names ---------------------------------------------------------------------

test('a site\'s name is in its quote and its depth a figure of its own quote', () => {
  const good = site('Three Caves', 'Three Caves (18 m)', { max_depth_m: 18, depth_quote: 'Three Caves (18 m)', types: ['cave', 'wall'], where: 'north of the island' });
  assert.deepEqual(errorsOf({ sites: [good] }), []);
  assert.deepEqual(errorsOf({ sites: [{ ...good, max_depth_m: 30.5, depth_quote: 'down to 100 ft' }] }), []);
  const says = (extra, pattern) => assert.match(errorsOf({ sites: [{ ...good, ...extra }] }).join('\n'), pattern);
  says({ name: 'Tree Caves' }, /sites\[0\]\.name "Tree Caves" is not in its quote/);
  says({ max_depth_m: 20 }, /sites\[0\]\.max_depth_m 20 is not a figure of depth_quote/);
  says({ depth_quote: null }, /sites\[0\]\.depth_quote/);
  says({ max_depth_m: null }, /sites\[0\]\.depth_quote is given without a depth/);
  says({ types: ['cavern'] }, /sites\[0\]\.types/);
  says({ goes_there: undefined }, /sites\[0\]\.goes_there/);
  says({ abroad: 'no' }, /sites\[0\]\.abroad/);
  says({ where: '' }, /sites\[0\]\.where/);
  assert.match(errorsOf({ sites: [good, { ...good, name: 'The three caves', quote: 'The three caves' }] }).join('\n'), /sites\[1\]\.name .* named twice/);
  assert.deepEqual(errorsOf({ sites: [site('Aquarium I', 'Aquarium I'), site('Aquarium II', 'Aquarium II')] }), []);
});

test('printed coordinates are read from their quote and have to match it', () => {
  const at = (lat, lon, quote) => errorsOf({ sites: [site('The Wall', 'The Wall', { coordinates: { lat, lon, quote } })] }).join('\n');
  assert.equal(at(16.3275, -86.579, 'GPS: 16°19’39.0″N 86°34’44.5″W'), '');
  assert.equal(at(16.30474, -86.5977, 'GPS: 16.3047352, -86.5976975'), '');
  assert.match(at(16.4, -86.5977, 'GPS: 16.3047352, -86.5976975'), /sites\[0\]\.coordinates are not the ones/);
  assert.match(at(16.3, -86.6, 'near the lighthouse'), /sites\[0\]\.coordinates are not the ones/);
  assert.match(at('16', -86.6, 'x'), /sites\[0\]\.coordinates/);
});

test('a site is published like a fact, and a depth or a position whose quote is not there is taken off it', async () => {
  const wall = { max_depth_m: 40, depth_quote: 'The Wall drops to 40 m' };
  const checked = await check(draftWith({
    sites: [
      site('The Wall', 'our favourite, The Wall', wall),
      site('Lost Anchor', 'Lost Anchor', { coordinates: { lat: 45.2, lon: 13.5, quote: '45.200, 13.500' }, max_depth_m: 12, depth_quote: 'Lost Anchor, 12 m' }),
      site('Black Cave', 'Black Cave'),
      site('Old Pier', 'Old Pier', { url: 'https://dir.example/x' }),
    ],
  }), { [SITES]: 'We dive our favourite, The Wall. The Wall drops to 40 m.\nLost Anchor', 'https://dir.example/x': 'Old Pier' });
  assert.deepEqual(checked.sites.map((s) => [s.name, s.published, s.unpublished_because, s.max_depth_m, s.coordinates]), [
    ['The Wall', true, null, 40, null],
    ['Lost Anchor', true, null, null, null],
    ['Black Cave', false, 'not_found', null, null],
    ['Old Pier', false, 'directory', null, null],
  ]);
  assert.equal(checked.sites[1].depth_quote, null);
  assert.deepEqual(checked.unpublished, ['sites[1].max_depth_m: not_found', 'sites[1].coordinates: not_found', 'sites[2]: not_found', 'sites[3]: directory']);
});

test('a site is published only as its page spells it', async () => {
  const checked = await check(draftWith({
    sites: [site('Šišan Wall', 'Our best dive: Sisan Wall'), site('sisan wall', 'Our best dive: Sisan Wall', { url: `${HOME}b` }), site('MUSAN', 'MUSAN')],
  }), { [SITES]: 'Our best dive: Sisan Wall\nMUSAN', [`${HOME}b`]: 'Our best dive: Sisan Wall' });
  assert.deepEqual(checked.sites.map((s) => s.unpublished_because), ['value_not_in_quote', null, null]);
});

test('what we say about a centre is not its own sentence', async () => {
  const page = 'We have been diving the clear waters of the Kvarner bay since the spring of 1993.';
  const checked = await check(draftWith({
    facts: [fact('about', 'Diving the clear waters of the Kvarner bay since 1993.', 'We have been diving the clear waters'), fact('about', 'Open since 1993.', 'since the spring of 1993')],
  }), { [HOME]: page });
  assert.deepEqual(checked.errors, ['facts[0].value for about repeats its page, "diving the clear waters of the kvarner bay": say it in your own words']);
});

// ---- the script -----------------------------------------------------------------------------

const SCRIPT = fileURLToPath(new URL('./centre-check.mjs', import.meta.url));

function repoWith(draft, map) {
  const repo = mkdtempSync(path.join(tmpdir(), 'centre-check-'));
  const work = path.join(repo, 'work', 'centres');
  const cache = path.join(repo, '.cache', 'pages');
  mkdirSync(work, { recursive: true });
  mkdirSync(cache, { recursive: true });
  writeFileSync(path.join(repo, 'centre-queue.jsonl'), JSON.stringify(entry) + '\n');
  if (draft !== undefined) writeFileSync(path.join(work, 'osm_node_42.draft.json'), typeof draft === 'string' ? draft : JSON.stringify(draft));
  writeFileSync(path.join(work, 'osm_node_42.claim.json'), '{}');
  writeFileSync(path.join(work, 'osm_node_42.reads.jsonl'), '{"url":"https://blue.example/gone","reason":"http-404"}\n');
  for (const [url, text] of Object.entries(map)) {
    const page = { url, finalUrl: url, title: 'T', readAt: '2026-12-30', kind: 'html', text };
    writeFileSync(path.join(cache, `${createHash('sha1').update(url).digest('hex')}.json`), JSON.stringify({ cachedAt: Date.now(), page, links: [] }));
  }
  const run = (...args) => {
    const r = spawnSync(process.execPath, [SCRIPT, ...args, '--repo', repo], { encoding: 'utf8' });
    return { ...r, line: r.stdout.trim() === '' ? null : JSON.parse(r.stdout) };
  };
  return { repo, work, run };
}

const goodDraft = draftWith({
  facts: [fact('services', 'courses', 'We teach beginners'), fact('phone', '091 555 0123', 'Call us: 091 555 0124')],
  sites: [site('The Wall', 'The Wall')],
  signs: [{ kind: 'activity', date: '2026-06', quote: '15 June 2026', url: HOME }],
});
const goodPages = { [HOME]: 'We teach beginners. 15 June 2026', [SITES]: 'The Wall' };

test('--dry says what would be filed and files nothing; without it the result is filed and the work files go', () => {
  const { repo, work, run } = repoWith(goodDraft, goodPages);
  const dry = run('osm:node/42', '--dry');
  assert.equal(dry.status, 0, dry.stderr);
  assert.equal(dry.line.filed, false);
  assert.deepEqual(dry.line.unpublished, ['facts[1]: not_found']);
  assert.equal(existsSync(path.join(repo, 'centres')), false);
  assert.equal(readdirSync(work).length, 3);

  const filed = run('osm:node/42');
  assert.equal(filed.status, 0, filed.stdout);
  assert.deepEqual(filed.line, {
    key: 'osm:node/42', filed: true, found: true, kind: 'dive_centre', facts: 2, quotes_found: 1, published: 1, sites: 1,
    differs: 0, signs: ['activity'], unpublished: ['facts[1]: not_found'], dropped_personal: 0, pages_unreadable: 0, uncommitted: null,
  });
  const result = JSON.parse(readFileSync(path.join(repo, 'centres', 'osm_node_42.json'), 'utf8'));
  assert.deepEqual(centreSchemaErrors(result), []);
  assert.deepEqual(result.osm, { id: 'node/42', name: 'Blue Dive', lat: 45.1, lon: 13.6, tags: entry.tags });
  assert.equal(result.research_version, 1);
  assert.deepEqual(result.effort, { searches: 0, pages_read: 2, pages_unreadable: 0, unreadable: [{ url: 'https://blue.example/gone', reason: 'http-404' }] });
  assert.deepEqual(readdirSync(work), []);
});

test('a draft that does not pass, one that is missing and an unknown centre file nothing, each in one JSON line', () => {
  const broken = repoWith({ ...goodDraft, kind: 'hotel' }, goodPages);
  const bad = broken.run('osm:node/42');
  assert.equal(bad.status, 1);
  assert.match(bad.line.errors[0], /kind must be one of/);
  assert.equal(readdirSync(broken.work).length, 3, 'the draft stays to be mended');
  assert.match(repoWith(undefined, {}).run('osm:node/42').line.errors[0], /file not found/);
  assert.match(repoWith('{"key"', {}).run('osm:node/42').line.errors[0], /cannot read/);
  assert.match(broken.run('osm:node/7').line.errors[0], /not in the queue/);
  assert.equal(existsSync(path.join(broken.repo, 'centres')), false);
  for (const args of [[], ['../../x'], ['osm:node/42/../1']]) assert.equal(broken.run(...args).status, 2);
});

test('the schema refuses a result with a key of its own or an open sign', async () => {
  const checked = await check(draftWith({}), {});
  const result = centreResult(checked, { researchedAt: '2026-12-30T10:00:00Z', unreadable: [] });
  assert.deepEqual(centreSchemaErrors(result), []);
  assert.notDeepEqual(centreSchemaErrors({ ...result, open: true }), []);
  assert.notDeepEqual(centreSchemaErrors({ ...result, signs: [{ kind: 'open', date: null, quote: 'x', url: HOME, evidence_check: 'found' }] }), []);
});
