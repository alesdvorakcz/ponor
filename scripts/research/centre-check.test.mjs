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
  held: { website: 'https://blue.example/', phone: '+385 51 555 021' },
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
      fact('phone', '+385 51 555 012', 'Call us: 051 555 012'),
      fact('phone', '+385 51 555 013', 'Call us: 051 555 012'),
      fact('email', 'info@blue.example', 'Write to us at any time'),
      fact('email', 'sales@blue.example', 'Write to us at any time'),
      fact('address', 'Izmišljena 1, 51000 Rijeka', 'You find us at Izmišljena 1, 51000 Rijeka'),
      fact('address', 'Izmišljena 2, Rijeka', 'You find us at Izmišljena 1, 51000 Rijeka'),
      fact('services', 'courses', 'We teach beginners'),
      fact('services', 'boat', 'We have two boats'),
    ],
  }), { [HOME]: 'Blue Dive\nCall us: 051 555 012\nWrite to us at any time: info@blue.example\nYou find us at Izmišljena 1, 51000 Rijeka\nWe teach beginners' });
  assert.deepEqual(why(checked), [null, 'value_not_in_quote', null, 'value_not_in_quote', null, 'value_not_in_quote', null, 'not_found']);
  assert.deepEqual(checked.facts[0], {
    field: 'phone',
    value: '+385 51 555 012',
    quote: 'Call us: 051 555 012',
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

test('ownership follows the redirect of the website itself and of no other page', async () => {
  const quote = 'We dive by boat';
  const moved = 'https://bluedive.example/';
  const stranger = 'https://stranger.example/';
  const at = async (map, ...urls) => why(await check(draftWith({ facts: urls.map((url) => fact('services', 'boat', quote, url)) }), map));
  // The held website leads elsewhere, also when no fact cites its home page.
  assert.deepEqual(await at({ [HOME]: { text: 'Moved', finalUrl: moved }, [`${moved}boat`]: quote }, `${moved}boat`), [null]);
  // A page of it that leads to somebody else makes neither that page nor the other's website the centre's.
  assert.deepEqual(await at({ [HOME]: 'Blue Dive', [`${HOME}go/partner`]: { text: quote, finalUrl: stranger }, [`${stranger}boat`]: quote }, `${HOME}go/partner`, `${stranger}boat`), ['not_own_page', 'not_own_page']);
  // Nor does a website that leads to a social network, a directory or a blocked page publish what stands there.
  assert.deepEqual(await at({ [HOME]: { text: quote, finalUrl: 'https://social.example/bluedive' } }, HOME), ['not_own_page']);
  assert.deepEqual(await at({ [HOME]: { text: quote, finalUrl: 'https://dir.example/bluedive' } }, HOME), ['directory']);
  assert.deepEqual(await at({ [HOME]: { text: quote, finalUrl: 'https://blocked.example/bluedive' } }, HOME), ['blocked_source']);
  // A website found by search may lead on too, once the page it leads to names the centre.
  const facts = [fact('website', moved, 'Welcome to Blue Dive', moved), fact('services', 'boat', quote, 'https://newer.example/boat')];
  assert.deepEqual(why(await check(draftWith({ facts }), { [moved]: { text: 'Welcome to Blue Dive', finalUrl: 'https://newer.example/' }, 'https://newer.example/boat': quote }, { ...entry, held: {} })), [null, null]);
});

test('a name of general words alone proves no website: a phone, an e-mail or a street address we hold has to stand there', async () => {
  const web = 'https://red.example/';
  const facts = [fact('website', web, 'Red Sea Dive Center', web), fact('phone', '051 555 012', 'Call 051 555 012', web), fact('name', 'Red Sea Dive Center', 'Red Sea Dive Center', web)];
  const text = 'Red Sea Dive Center\nCall 051 555 012';
  const general = { ...entry, name: 'Dive Center', held: {}, tags: { name: 'Dive Center' } };
  const said = (e, page = text) => check(draftWith({ facts }), { [web]: page }, e);
  const none = await said(general);
  assert.deepEqual(why(none), ['general_name', 'general_name', 'general_name']);
  assert.deepEqual(none.unpublished, ['facts[0]: general_name', 'facts[1]: general_name', 'facts[2]: general_name']);
  const none3 = ['general_name', 'general_name', 'general_name'];
  // Every centre of the town has the town on its page, a house number is in every price list, and a street
  // of that name is in every town.
  const at3 = (tags, page) => said({ ...general, held: { address: 'whatever we made of the tags' }, tags: { ...general.tags, ...tags } }, `${text}\n${page}`);
  assert.deepEqual(why(await at3({ 'addr:city': 'Rijeka' }, 'in Rijeka')), none3);
  assert.deepEqual(why(await at3({ 'addr:city': 'Rijeka', 'addr:postcode': '51000' }, '51000 Rijeka')), none3);
  assert.deepEqual(why(await at3({ 'addr:housenumber': '8' }, 'Open 8 to 17')), none3);
  assert.deepEqual(why(await at3({ 'addr:street': 'Izmišljena' }, 'Izmišljena')), none3);
  assert.deepEqual(why(await at3({ 'addr:street': 'Izmišljena', 'addr:housenumber': '8', 'addr:city': 'Rijeka' }, 'Izmišljena 8, Split')), none3);
  assert.deepEqual(why(await at3({ 'addr:street': 'Izmišljena', 'addr:housenumber': '8', 'addr:city': 'Rijeka' }, 'Izmišljena 8, 51000 Rijeka')), [null, null, null]);
  // An address in one line does not say which part of it is a street.
  assert.deepEqual(why(await at3({ 'addr:full': '51000 Rijeka, Croatia' }, '51000 Rijeka, Croatia')), none3);
  assert.deepEqual(why(await said({ ...general, held: { phone: '+385 51 555 012' } })), [null, null, null]);
  assert.deepEqual(why(await said({ ...general, held: { email: 'info@red.example' } }, `${text}\ninfo@red.example`)), [null, null, null]);
  // Another of its names may be its own, and the website we hold needs no proof.
  assert.deepEqual(why(await said({ ...general, tags: { ...general.tags, alt_name: 'Red Sea Dive Center' } })), [null, null, null]);
  assert.deepEqual(why(await said({ ...general, held: { website: web } })), [null, null, null]);
});

test('a name inside a Japanese or a Thai sentence is found, for the centre and for its sites', async () => {
  const web = 'https://aoi.example/';
  const japan = { ...entry, name: '青い海', country: 'JP', held: {}, tags: { name: '青い海' } };
  const draft = draftWith({
    facts: [fact('website', web, 'ダイビングショップ青い海へようこそ', web), fact('address', '架空県架空市1-2-3', '住所：架空県架空市1-2-3', web)],
    sites: [site('三つの洞窟', '人気の三つの洞窟へ行きます', { url: web })],
  });
  assert.deepEqual(validateCentreDraft(draft, japan), []);
  const checked = await check(draft, { [web]: 'ダイビングショップ青い海へようこそ\n住所：架空県架空市1-2-3\n人気の三つの洞窟へ行きます' }, japan);
  assert.deepEqual([why(checked), checked.sites[0].published], [[null, null], true]);
});

test('a phone may add only the code of the centre\'s country', async () => {
  const checked = await check(draftWith({ facts: ['+385 51 555 012', '+44 51 555 012'].map((value) => fact('phone', value, 'Call 051 555 012')) }), { [HOME]: 'Call 051 555 012' });
  assert.deepEqual(why(checked), [null, 'value_not_in_quote']);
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

test('opening hours and an address keep the page\'s own marks: a comma for a dash says something else', async () => {
  const quote = 'Mo–Fr 9:00–17:00, Izmišljena 1–3, Rijeka';
  const of = async (field, value) => why(await check(draftWith({ facts: [fact(field, value, quote)] }), { [HOME]: `Hours:\n${quote}` }))[0];
  for (const good of ['Mo–Fr 9:00–17:00', 'Mo-Fr 9:00-17:00']) assert.equal(await of('opening_hours', good), null, good);
  for (const bad of ['Mo, Fr 9:00, 17:00', 'Mo Fr 9 00 17 00', 'Mo-Fr 9.00-17.00']) assert.equal(await of('opening_hours', bad), 'value_not_in_quote', bad);
  assert.equal(await of('address', 'Izmišljena 1-3, Rijeka'), null);
  // Nor is a value cut in the middle of its figures.
  for (const cut of ['Mo–Fr 9:00', 'Mo–Fr 9', 'Fr 9:00–17', '00–17:00']) assert.equal(await of('opening_hours', cut), 'value_not_in_quote', cut);
  assert.equal(await of('address', 'Izmišljena 1'), 'value_not_in_quote');
  assert.equal(await of('address', 'Izmišljena 1–3'), null, 'a street without its town is no cut');
  assert.equal(await of('address', 'Izmišljena 1, 3, Rijeka'), 'value_not_in_quote');
});

test('the result says how we know the website: held, by a contact of ours, by its name alone, or not at all', async () => {
  const web = 'https://bluedive.example/';
  const facts = [fact('website', web, 'Welcome to Blue Dive', web), fact('services', 'courses', 'We teach beginners', web)];
  const text = 'Welcome to Blue Dive\nWe teach beginners\nCall 051 555 021';
  const proofOf = async (e, given = facts, map = { [web]: text }) => (await check(draftWith({ facts: given }), map, e)).website_proof;
  assert.equal(await proofOf({ ...entry, held: { website: web } }), 'held');
  assert.equal(await proofOf({ ...entry, held: { phone: '+385 51 555 021' } }), 'contact');
  assert.equal(await proofOf({ ...entry, held: {} }), 'name');
  assert.equal(await proofOf({ ...entry, held: { phone: '+385 51 555 099' } }), 'name');
  assert.equal(await proofOf({ ...entry, name: 'Dive Center', held: {}, tags: {} }), null);
  assert.equal(await proofOf({ ...entry, held: {} }, facts.slice(1)), null, 'no website fact, so nothing speaks for it');
  // The website we hold stands beside one that only the name speaks for: the weaker one is told.
  assert.equal(await proofOf(entry, [...facts, fact('services', 'boat', 'We dive by boat')], { [web]: text.replace('Call 051 555 021', ''), [HOME]: 'We dive by boat' }), 'name');
  assert.equal(await proofOf(entry, [], {}), 'held', 'nothing was read, and nothing is wrong with the website');
});

test('a gas has to be named in the quote, and a two-digit year has to stand in a date', async () => {
  const checked = await check(draftWith({ facts: [fact('services', 'trimix', 'We teach beginners'), fact('services', 'nitrox', 'EAN32 fills'), fact('services', 'courses', 'We teach beginners')] }), { [HOME]: 'We teach beginners. EAN32 fills' });
  assert.deepEqual(why(checked), ['value_not_in_quote', null, null]);
  const sign = (date, quote) => errorsOf({ signs: [{ kind: 'activity', date, quote, url: HOME }] });
  for (const [date, quote] of [['2027-01-23', 'Samstag 23.01.27'], ['2027-01-23', 'Sat 1/23/27'], ['2026-06', '6/26'], ['2026-06', "June '26"], ['2026', '12. 5. 26'], ['2026-06', 'June 2026'], ['2026-06-15', '15-06-26']]) assert.deepEqual(sign(date, quote), [], quote);
  for (const [date, quote] of [['2026-06', '26 divers joined us'], ['2026-06', 'at 26 m'], ['2026-06', '5/26'], ['2026-06', '26/6 at noon'], ['2026-06', 'up to 26-06'], ['2026-06', '26.6 °C'], ['2026', '3.26 km'], ['2027-01-23', '23.02.27'], ['2026-06', '120261']]) assert.match(sign(date, quote).join(), /is not in its quote/, quote);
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
    facts: [fact('phone', '+385 51 555 077', 'Ana, instructor: 051 555 077', HOME, { person: true }), fact('phone', '051 555 012', 'Call us: 051 555 012')],
  }), { [HOME]: 'Call us: 051 555 012\nAna, instructor: 051 555 077' });
  assert.equal(checked.facts.length, 1);
  assert.equal(checked.dropped_personal, 1);
  assert.ok(!JSON.stringify(centreResult(checked, { researchedAt: 'now', unreadable: [] })).includes('555 077'));
});

test('a published value that contradicts ours is told, and one that is not published is not', async () => {
  const checked = await check(draftWith({
    facts: [fact('phone', '051 555 012', 'Call us: 051 555 012'), fact('website', 'https://blue.example/hr', 'Never on the page')],
  }), { [HOME]: 'Call us: 051 555 012' });
  assert.deepEqual(checked.differs, [{ field: 'phone', ours: '+385 51 555 021', theirs: '051 555 012' }]);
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
  says({ facts: [fact('phone', '051 555 012 / 051 555 013', 'q')] }, /facts\[0\]\.value for phone must be one phone number/);
  says({ facts: [fact('email', 'at blue', 'q')] }, /facts\[0\]\.value for email/);
  says({ facts: [fact('website', 'blue.example', 'q')] }, /facts\[0\]\.value for website/);
  says({ facts: [fact('address', 'x'.repeat(256), 'q')] }, /at most 255/);
  says({ facts: [fact('about', 'Two\nlines', 'q')] }, /facts\[0\]\.value for about/);
  says({ facts: [fact('phone', '051 555 012', 'w '.repeat(26))] }, /longer than 25 words/);
  says({ facts: [fact('phone', '051 555 012', '')] }, /facts\[0\]\.quote/);
  says({ facts: [fact('phone', '051 555 012', 'q', 'ftp://blue.example')] }, /facts\[0\]\.url/);
  says({ facts: [fact('phone', '051 555 012', 'q', HOME, { person: 'no' })] }, /facts\[0\]\.person/);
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
  assert.deepEqual(errorsOf({ signs: [sign({ date: '2027-01-23', quote: 'Samstag 23.01.27' })] }), []);
  assert.match(errorsOf({ signs: [sign({ date: '2025' })] }).join('\n'), /signs\[0\]\.date 2025 is not in its quote/);
  assert.match(errorsOf({ signs: [sign({ date: 'June' })] }).join('\n'), /signs\[0\]\.date/);
  assert.match(errorsOf({ signs: [sign({ kind: 'open' })] }).join('\n'), /signs\[0\]\.kind must be one of activity\/closed\/dead_website/);
  assert.match(errorsOf({ signs: [{ kind: 'closed', url: HOME }] }).join('\n'), /signs\[0\]\.quote/);
  const checked = await check(draftWith({ signs: [sign(), sign({ quote: 'Trip to Vis, 16 June 2026' })] }), { [HOME]: 'News: Trip to Vis, 15 June 2026' });
  assert.deepEqual(checked.signs.map((s) => s.evidence_check), ['found', 'not_found']);
});

test('a dead website is one that does not answer, not one that refuses us, or a page that says so', async () => {
  const of = async (held, sign, map) => {
    const checked = await check(draftWith({ signs: [{ kind: 'dead_website', ...sign }] }), map, { ...entry, held: { website: held } });
    return [checked.signs[0].evidence_check, checked.signs[0].reason, checked.unpublished];
  };
  const gone = { 'https://a.example/': { unreadable: 'network' }, 'https://a.example/shop?id=2': { unreadable: 'http-404' }, 'https://b.example/': { unreadable: 'robots' }, 'https://c.example/': 'This domain is for sale', 'https://d.example/': 'Blue Dive' };
  assert.deepEqual(await of('a.example', { url: 'https://a.example/' }, gone), ['found', 'network', []]);
  assert.deepEqual(await of('https://b.example/', { url: 'https://b.example/' }, gone), ['not_found', 'robots', ['signs[0]: not_dead']]);
  assert.deepEqual(await of('https://c.example/', { url: 'https://c.example/', quote: 'This domain is for sale' }, gone), ['found', null, []]);
  assert.deepEqual(await of('https://d.example/', { url: 'https://d.example/' }, gone), ['not_found', null, ['signs[0]: not_dead']]);
  // The address we hold or its home page: a page of it that is gone, or somebody else's, says nothing of the website.
  assert.deepEqual(await of('https://a.example/shop?id=2', { url: 'https://a.example/shop?id=2' }, gone), ['found', 'http-404', []]);
  assert.deepEqual(await of('https://a.example/shop?id=2', { url: 'http://www.a.example' }, { 'http://www.a.example': { unreadable: 'network' } }), ['found', 'network', []]);
  for (const url of ['https://a.example/old-page', 'https://unrelated.example/']) assert.deepEqual(await of('https://a.example/', { url }, gone), ['not_found', null, ['signs[0]: not_the_held_website']], url);
});

// ---- the sites it names ---------------------------------------------------------------------

test('a site\'s name is in its quote and its depth a figure of its own quote', () => {
  const good = site('Three Caves', 'Three Caves (16 m)', { max_depth_m: 16, depth_quote: 'Three Caves (16 m)', types: ['cave', 'wall'], where: 'north of the island' });
  assert.deepEqual(errorsOf({ sites: [good] }), []);
  assert.deepEqual(errorsOf({ sites: [{ ...good, max_depth_m: 30.5, depth_quote: 'down to 100 ft' }] }), []);
  const says = (extra, pattern) => assert.match(errorsOf({ sites: [{ ...good, ...extra }] }).join('\n'), pattern);
  says({ name: 'Tree Caves' }, /sites\[0\]\.name "Tree Caves" is not in its quote/);
  says({ max_depth_m: 20 }, /sites\[0\]\.max_depth_m 20 is not a figure of depth_quote/);
  says({ depth_quote: null }, /sites\[0\]\.depth_quote/);
  says({ max_depth_m: 42, depth_quote: 'two dives 42 euro' }, /sites\[0\]\.max_depth_m 42 is no depth that depth_quote gives/);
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
  assert.equal(at(45.125, 13.55, 'GPS: 45°07’30.0″N 13°33’00.0″E'), '');
  assert.equal(at(45.12346, 13.55432, 'GPS: 45.1234567, 13.5543211'), '');
  assert.match(at(45.2, 13.55432, 'GPS: 45.1234567, 13.5543211'), /sites\[0\]\.coordinates are not the ones/);
  assert.match(at(45.1, 13.5, 'near the lighthouse'), /sites\[0\]\.coordinates are not the ones/);
  assert.match(at('45', 13.5, 'x'), /sites\[0\]\.coordinates/);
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

// The figures of some sites on one page, as the check leaves them: depths, or positions as `lat`.
async function figuresOf(page, ...sites) {
  const checked = await check(draftWith({ sites }), { [SITES]: page });
  return checked.sites.map((s) => s.max_depth_m ?? s.coordinates?.lat ?? null);
}
const deep = (name, max_depth_m, depth_quote = `${max_depth_m} m`, quote = name) => site(name, quote, { max_depth_m, depth_quote });
const at = (name, lat, quote = `${lat.toFixed(4)}, 13.7000`) => site(name, name, { coordinates: { lat, lon: 13.7, quote } });

test('a figure stands in the part of the page that starts with its site\'s name', async () => {
  const page = 'Our dive sites\nThree Caves\n12 m\nDeep Wall\n42 m\nDeep Wall North\n30 m\nLost Anchor, 25 m';
  const good = [deep('Three Caves', 12), deep('Deep Wall', 42), deep('Deep Wall North', 30), deep('Lost Anchor', 25, 'Lost Anchor, 25 m')];
  assert.deepEqual(await figuresOf(page, ...good), [12, 42, 30, 25]);
  assert.deepEqual(await figuresOf(page, deep('Three Caves', 42), good[1]), [null, 42]);
  // A longer name is its own site, not the shorter one again.
  assert.deepEqual(await figuresOf(page, deep('Deep Wall', 30), good[2]), [null, 30]);
  // Positions are read the same way.
  const placed = 'Three Caves\n45.1000, 13.7000\nDeep Wall\n45.2000, 13.7000';
  assert.deepEqual(await figuresOf(placed, at('Three Caves', 45.1), at('Deep Wall', 45.2)), [45.1, 45.2]);
  assert.deepEqual(await figuresOf(placed, at('Three Caves', 45.2), at('Deep Wall', 45.2)), [null, 45.2]);
  const checked = await check(draftWith({ sites: [at('Three Caves', 45.2), at('Deep Wall', 45.2)] }), { [SITES]: placed });
  assert.deepEqual(checked.unpublished, ['sites[0].coordinates: not_this_site']);
});

test('inside a quote a figure belongs to the last site named before it, the longest name first', async () => {
  const page = 'Three Caves 12 m\nDeep Wall 42 m\nDeep Wall North 55 m\nMeasured: 45.1000, 13.7000';
  const run = 'Three Caves 12 m Deep Wall 42 m';
  assert.deepEqual(await figuresOf(page, deep('Three Caves', 12, run), deep('Deep Wall', 42, run)), [12, 42]);
  assert.deepEqual(await figuresOf(page, deep('Three Caves', 42, run), deep('Deep Wall', 12, run)), [null, null]);
  assert.deepEqual(await figuresOf(page, deep('Deep Wall', 55, 'Deep Wall North 55 m'), deep('Deep Wall North', 55, 'Deep Wall North 55 m')), [null, 55]);
  const both = 'Three Caves 45.1000, 13.7000 Deep Wall 45.2000, 13.7000';
  assert.deepEqual(await figuresOf(both, at('Three Caves', 45.2, both), at('Deep Wall', 45.2, both)), [null, 45.2]);
  // A figure in a name is that name's and no depth.
  assert.deepEqual(await figuresOf('30 m Reef\nReaches 12 m', deep('30 m Reef', 30, '30 m Reef')), [null]);
  assert.deepEqual(await figuresOf('30 m Reef\nReaches 12 m', deep('30 m Reef', 12, 'Reaches 12 m')), [12]);
});

test('a name inside a sentence starts no part, unless it is all the page says of that site', async () => {
  // Another site is spoken of between the name and the depth, and before the heading of the next.
  const guide = ['Red Bank', 'A shoal of many dives.', 'Three Caves', 'East of the Deep Wall and part of Red Bank, the caves open in a cliff that falls to 41 m.', '• 2) Deep Wall', 'Starts near the Three Caves and ends at 38 m.'].join('\n');
  const [caves, wall] = [deep('Three Caves', 41, 'a cliff that falls to 41 m'), deep('Deep Wall', 38, 'ends at 38 m')];
  assert.deepEqual(await figuresOf(guide, caves, wall, site('Red Bank', 'Red Bank')), [41, 38, null]);
  assert.deepEqual(await figuresOf(guide, deep('Three Caves', 38, 'ends at 38 m'), wall), [null, 38]);
  // Lines that say more before the name are where that site's part starts, as the site has no other.
  const list = 'Dive site: Three Caves\n12 m\nDive site: Deep Wall\n42 m';
  const quoted = (name, depth) => deep(name, depth, `${depth} m`, `Dive site: ${name}`);
  assert.deepEqual(await figuresOf(list, quoted('Three Caves', 12), quoted('Deep Wall', 42)), [12, 42]);
  assert.deepEqual(await figuresOf(list, quoted('Three Caves', 42), quoted('Deep Wall', 42)), [null, 42]);
  const before = '12 m: Three Caves\n42 m: Deep Wall';
  assert.deepEqual(await figuresOf(before, deep('Three Caves', 12), deep('Deep Wall', 42)), [12, 42]);
  assert.deepEqual(await figuresOf(before, deep('Three Caves', 42), deep('Deep Wall', 12)), [null, null]);
});

test('a figure before every part is a site\'s only on a page about that site alone', async () => {
  const single = 'Depth from 8 m to 34 m\nBottom: rock\nLost Anchor\nAn old anchor on sand.';
  assert.deepEqual(await figuresOf(single, deep('Lost Anchor', 34, 'from 8 m to 34 m')), [34]);
  const list = 'Our reefs go down to 42 m\nThree Caves\n12 m\nDeep Wall\n30 m';
  assert.deepEqual(await figuresOf(list, deep('Three Caves', 42, 'go down to 42 m'), site('Deep Wall', 'Deep Wall')), [null, null]);
  // Also when the others are cited from another page.
  const elsewhere = site('Deep Wall', 'Deep Wall', { url: `${HOME}wall` });
  const checked = await check(draftWith({ sites: [deep('Three Caves', 42, 'go down to 42 m'), elsewhere] }), { [SITES]: list, [`${HOME}wall`]: 'Deep Wall' });
  assert.equal(checked.sites[0].max_depth_m, null);
});

test('where a figure stands right over the first name, the page may give them all so, and only one on the name\'s line counts', async () => {
  const over = '12 m\nThree Caves\n42 m\nDeep Wall';
  assert.deepEqual(await figuresOf(over, deep('Three Caves', 42), deep('Deep Wall', 12)), [null, null]);
  // A quote that runs over the lines says no more than the page does.
  assert.deepEqual(await figuresOf(over, deep('Three Caves', 42, 'Three Caves 42 m'), site('Deep Wall', 'Deep Wall')), [null, null]);
  assert.deepEqual(await figuresOf('45.1000, 13.7000\nThree Caves\n45.2000, 13.7000\nDeep Wall', at('Three Caves', 45.2), site('Deep Wall', 'Deep Wall')), [null, null]);
  const lined = '9 m\nThree Caves: 12 m\nDeep Wall: 42 m\n7 m\nLost Anchor';
  assert.deepEqual(await figuresOf(lined, deep('Three Caves', 12, 'Three Caves: 12 m'), deep('Deep Wall', 42, 'Deep Wall: 42 m'), deep('Lost Anchor', 7)), [12, 42, null]);
  // On a page about one site there is nobody else to give it to.
  assert.deepEqual(await figuresOf('34 m\nLost Anchor\nReached from 5 m', deep('Lost Anchor', 34)), [34]);
});

test('names in a row say nothing of whose the figures after them are', async () => {
  const columns = 'Three Caves\nDeep Wall\n12 m\n42 m';
  assert.deepEqual(await figuresOf(columns, deep('Three Caves', 12), deep('Deep Wall', 12)), [null, null]);
  assert.deepEqual(await figuresOf('Old Pier\nLiberty Barge\nBoth lie at 27 m.', deep('Old Pier', 27, 'Both lie at 27 m'), deep('Liberty Barge', 27, 'Both lie at 27 m')), [null, null]);
  // The list at the top of a page is such a row, and the parts below it are read as ever.
  const list = 'Three Caves\nDeep Wall\n3 Rocks\nOur sites\n1. Three Caves\n12 m\n2. Deep Wall\n42 m\n3 Rocks\n9 m';
  assert.deepEqual(await figuresOf(list, deep('Three Caves', 42), deep('Deep Wall', 42), deep('3 Rocks', 9)), [null, 42, 9]);
});

test('a printed position not on a trip abroad lies within the centre\'s reach, and is not the centre\'s own', async () => {
  const printed = (lat, lon, extra = {}) => site('The Wall', 'The Wall', { coordinates: { lat, lon, quote: `${lat.toFixed(4)}, ${lon.toFixed(4)}` }, ...extra });
  const of = async (one) => {
    const checked = await check(draftWith({ sites: [one] }), { [SITES]: `The Wall\n${one.coordinates.quote}` });
    return [checked.sites[0].coordinates !== null, checked.sites[0].published, checked.unpublished];
  };
  assert.deepEqual(await of(printed(45.2, 13.7)), [true, true, []]);
  assert.deepEqual(await of(printed(-10, 100)), [false, true, ['sites[0].coordinates: out_of_reach']]);
  assert.deepEqual(await of(printed(45.1002, 13.6001)), [false, true, ['sites[0].coordinates: centre_itself']]);
  assert.deepEqual(await of(printed(-10, 100, { abroad: true })), [true, true, []]);
});

test('a sign whose quote is not found is reported like a fact', async () => {
  const signs = [{ kind: 'closed', quote: 'We closed for good', url: HOME }, { kind: 'closed', quote: 'We closed for good', url: 'https://blue.example/gone' }, { kind: 'dead_website', url: HOME }, { kind: 'dead_website', url: 'https://blue.example/gone' }];
  const checked = await check(draftWith({ signs }), { [HOME]: 'We are here' });
  assert.deepEqual(checked.unpublished, ['signs[0]: not_found', 'signs[1]: unchecked', 'signs[2]: not_dead', 'signs[3]: not_the_held_website']);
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
  facts: [fact('services', 'courses', 'We teach beginners'), fact('phone', '051 555 012', 'Call us: 051 555 013')],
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
    key: 'osm:node/42', filed: true, found: true, kind: 'dive_centre', website_proof: 'held', facts: 2, quotes_found: 1, published: 1, sites: 1,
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
