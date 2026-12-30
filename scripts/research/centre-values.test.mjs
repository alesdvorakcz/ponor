// Every number, address and centre here is made up.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import { AGENCIES, SERVICES, agencyIn, contradictions, emailIn, holdsName, isDepthIn, isGeneralName, isPhone, phoneIn, samePhone, serviceIn, spellsName, urlIn, urlKey, websiteIn } from './centre-values.mjs';

test('the services and the agencies are the app\'s own closed sets (DESIGN.md §6)', () => {
  const types = readFileSync(path.join(import.meta.dirname, '..', '..', 'src', 'domain', 'types.ts'), 'utf8');
  const setOf = (name) => new RegExp(`${name} = \\[([^\\]]+)\\]`).exec(types)[1].match(/'([^']+)'/g).map((word) => word.slice(1, -1));
  assert.deepEqual(SERVICES, setOf('SERVICE_VALUES'));
  assert.deepEqual(AGENCIES, setOf('AGENCY_VALUES'));
});

// No number here is anybody's.
test('a phone is published only when the page prints it as a number of its own', () => {
  const prints = (value, page) => phoneIn(value, page, 'HR');
  for (const page of [
    'Call +385 51 555 012 or write', 'Tel:+38551555012', '(+385) 51.555.012', 'Tel. (051) 555-012, daily', 'A: 051 555 012; B: 051 555 013', '051 555 012 / 051 555 013',
    '051 555 012 – 051 555 013', '051 555 012 | 9:00', 'Izmišljena 1\n051 555 012\n2026', '+385 51 555 012+385 51 555 013', '00385 51 555 012', '+385 (0)51 555 012',
    '9 boats: -051 555 012', '051 –555 012', '０５１－５５５－０１２', '051ー555ー012', '051\u00a0555\u2011012', '＋385 51 555 012',
  ]) assert.ok(prints('+385 51 555 012', page), page);
  // A digit too few, too many or another, a part, and a number that runs into the next.
  for (const page of [
    '+385 51 555 01', '+385 51 555 0123', '+385 51 555 021', '555 012', 'no number', '051 555 012 051 555 013', '051 555 01251 555 013', '051 555 012 24', 'Room 051, 555012 divers',
  ]) assert.ok(!prints('+385 51 555 012', page), page);
  for (const part of ['051 555', '051 555 012 051', '555 012 05', '555 013']) assert.ok(!prints(part, '051 555 012 / 051 555 013'), part);
});

test('a number the page writes with a slash or a spaced dash inside is none, and neither is any part of it', () => {
  const none = (page, country, ...values) => { for (const value of values) assert.ok(!phoneIn(value, page, country), `${value} in ${page}`); };
  for (const page of ['051/555-012', '051 / 555 012', '051 – 555 012', '051 - 555 012', '051\\555 012', '051／555012', '051 /\n555 012', '051-\n555 012', '051\n–555 012', '(051)/555 012']) {
    none(page, 'HR', '051 555 012', '+385 51 555 012', '555 012', '555-012', '+385 555 012');
  }
  // The longest area code there is has six digits with its 0, and what follows it is still no number; nor is the code.
  none('038203 / 555012', 'DE', '555012', '+49 555012', '038203', '+49 38203');
  none('+49 38203 / 555012', 'DE', '555012', '+49 38203');
  // One short part breaks all of them, so a second ending or a third number lends nobody its area.
  none('051 / 555012 / 555013', 'HR', '555013', '555012');
  none('051 555 012 / 013', 'HR', '051 555 012', '051 555 013');
  none('051 555 / 012', 'HR', '051 555', '051 555 012');
  assert.ok(phoneIn('051 555 012', '051 555 012 / Fax: 051 555 013', 'HR'), 'a word between them, and each stands alone');
});

test('a country\'s code may be added in place of the 0, and only the code of the centre\'s own country', () => {
  assert.ok(phoneIn('+385 51 555 012', 'Tel. 051 555 012', 'HR'));
  for (const [value, page, country] of [
    ['+44 51 555 012', 'Tel. 051 555 012', 'HR'], // another country
    ['+385 051 555 012', 'Tel. 051 555 012', 'HR'], // both the code and the 0
    ['051 555 012', 'Tel. +385 51 555 012', 'HR'], // the code left out
    ['51 555 012', 'Tel. +385 51 555 012', 'HR'],
    ['385 51 555 012', 'Tel. +385 51 555 012', 'HR'],
    ['+385 555 012', 'Tel. 555 012', 'HR'], // a number with no area cannot be dialled from abroad
    ['+385 51 555 012', 'Tel. 051 555 012', null],
    ['+36 6 51 555 012', 'Tel. 06 51 555 012', 'HU'], // Hungary dials 06 at home
    ['+36 51 555 012', 'Tel. 06 51 555 012', 'HU'],
    ['+39 51 555 012', 'Tel. 051 555 012', 'IT'], // Italy keeps its 0
    ['+39 51 555 012', 'Tel. +39 (0)51 555 012', 'IT'],
  ]) assert.ok(!phoneIn(value, page, country), `${value} for ${page} in ${country}`);
  assert.ok(phoneIn('+39 051 555 012', 'Tel. 051 555 012', 'IT'));
  assert.ok(phoneIn('+39 051 555 012', 'Tel. +39 (0)51 555 012', 'IT'));
  assert.ok(phoneIn('+44 51 555 012', 'Tel. +44 51 555 012', 'HR'), 'another country\'s number, as it is printed');
  assert.ok(phoneIn('202-555-0123', 'Call 202-555-0123', 'US'));
});

test('one value is one number of 6 to 15 digits', () => {
  for (const good of ['+385 51 555 012', '(+385) 51 555 012', '051 555-012', '(051) 555.012', '00385 51 555 012']) assert.ok(isPhone(good), good);
  for (const bad of ['051 555 012 / 051 555 013', '051/555 012', '051 555 012, 013', '051 555 012 – 013', '+385 51 555 012 +385 51 555 013', '12345', '1234567890123456', 'call 051 555 012', '']) assert.ok(!isPhone(bad), bad);
});

test('a number we hold and one a page gives are one, with the country\'s code on either side', () => {
  for (const [held, theirs, country] of [
    ['+385 51 555 012', '051 555 012', 'HR'], ['051/555-012', '+385 51 555 012', 'HR'], ['+385 51 555 099; +385 51 555 012', '051 555 012', 'HR'],
    ['+39 051 555 012', '051 555 012', 'IT'], ['+34 951 555 012', '951 555 012', 'ES'], ['+36 51 555 012', '06 51 555 012', 'HU'],
  ]) assert.ok(samePhone(held, theirs, country), `${held} = ${theirs}`);
  for (const [held, theirs, country] of [
    ['+385 51 555 012', '+385 51 555 013', 'HR'], ['+44 51 555 012', '051 555 012', 'HR'], ['+385 51 555 012', '51 555 01', 'HR'], ['+39 51 555 012', '051 555 012', 'IT'], ['+385 51 555 012', '051 555 012', null],
  ]) assert.ok(!samePhone(held, theirs, country), `${held} is not ${theirs}`);
});

test('no page makes the search for a number slow', () => {
  for (const text of ['1 '.repeat(200000), '0'.repeat(200000), '051555012 '.repeat(20000), '+'.repeat(200000), ' -'.repeat(100000), '-'.repeat(200000), ' '.repeat(200000), '('.repeat(200000), '/ '.repeat(100000), '1/'.repeat(100000), ' - 1'.repeat(50000)]) {
    const start = process.hrtime.bigint();
    phoneIn('051 555 013', text, 'HR');
    const ms = Number(process.hrtime.bigint() - start) / 1e6;
    assert.ok(ms < 1000, `${text.slice(0, 12)}: ${ms.toFixed(0)} ms`);
  }
});

test('a name is found as whole words, and right beside letters of a script that puts no spaces between words', () => {
  for (const [text, name] of [
    ['Welcome to BLUE DIVE!', 'Blue Dive'],
    ['ようこそ青い海へ', '青い海'],
    ['人気の三つの洞窟へ行きます', '三つの洞窟'],
    ['ダイビングショップBlue Diveです', 'Blue Dive'],
    ['ยินดีต้อนรับสู่Blue Diveครับ', 'Blue Dive'],
    ['블루다이브는 바다', '블루다이브'],
    ['欢迎来到蓝色潜水中心', '蓝色潜水'],
  ]) {
    assert.ok(holdsName(text, name), `${name} in ${text}`);
    assert.ok(spellsName(text, name), `${name} spelled in ${text}`);
  }
  for (const [text, name] of [['Blue Divers', 'Blue Dive'], ['TrueBlue Dive', 'Blue Dive'], ['Reef 21', 'Reef 2'], ['海青い', '青い海'], ['', 'Blue'], ['Blue', '…']]) assert.ok(!holdsName(text, name), `${name} not in ${text}`);
  assert.ok(holdsName('Sisan Wall', 'Šišan Wall'));
  assert.ok(!spellsName('Sisan Wall', 'Šišan Wall'), 'spelled is spelled');
});

test('a name of nothing but general words is no name of its own', () => {
  for (const name of ['Dive Center', 'The Dive Shop', 'Diving Centre', 'Scuba Diving School', 'Divers', 'Tauchschule', 'Tauchbasis', 'Club de Plongée', 'Centro de Buceo', 'Escola de Mergulho', 'Centro Immersioni', 'Ronilački klub', 'Duikcentrum', 'Centrum Nurkowe', 'Dalış Merkezi', 'Дайвинг центр', 'ダイビングショップ', 'ダイビングセンター', '潜水中心', '다이빙 센터', 'PADI Dive Center', 'Dive Center 2']) {
    assert.ok(isGeneralName(name), name);
  }
  for (const name of ['Blue Dive', 'Rovinj Diving Center', 'Tauchschule Müller', 'Club de Plongée de Nice', '青い海ダイビング', 'Orca', 'ร้านดำน้ำเกาะเต่า']) assert.ok(!isGeneralName(name), name);
});

test('nitrox and trimix are named in the quote; the other services rest on who read it', () => {
  for (const [service, quote] of [['nitrox', 'Nitrox fills'], ['nitrox', 'EANx up to 40 %'], ['nitrox', 'EAN32 at no charge'], ['nitrox', 'enriched air courses'], ['nitrox', 'エンリッチド・エア'], ['nitrox', 'Заправка нитрокс'], ['trimix', 'Trimix and helium'], ['trimix', 'トライミックス'], ['courses', 'We teach beginners'], ['air', 'fills']]) {
    assert.ok(serviceIn(service, quote), `${service}: ${quote}`);
  }
  for (const [service, quote] of [['trimix', 'We teach beginners'], ['nitrox', 'We fill air'], ['nitrox', 'Mediterranean dives'], ['trimix', 'Nitrox fills']]) assert.ok(!serviceIn(service, quote), `${service}: ${quote}`);
});

test('a depth is a figure with a unit of length after it', () => {
  for (const [quote, depth] of [['Three Caves (16M)', 16], ['12–40 m', 40], ['from 9 to 30 metres', 30], ['40-12 m', 40], ['100 ft', 30.5], ['30-metrowa ściana', 30], ['bis 25 Meter tief', 25], ['18m/60ft', 18], ['水深18メートル', 18], ['水深18m', 18], ['ลึก 18 เมตร', 18], ['βάθος 18 μ.', 18], ['max 18 mt', 18], ['水深18ｍ', 18], ['水深１８ｍ', 18], ['水深18㍍', 18], ['ลึก 18 ม.', 18], ['עומק 18 מ׳', 18], ["עומק 18 מ' ", 18], ['עומק 18 מטרים', 18], ['العمق 18 م', 18], ['العمق 18 متر', 18]]) {
    assert.ok(isDepthIn(quote, depth), `${depth} in ${quote}`);
  }
  for (const [quote, depth] of [['12–40 m', 12], ['from 9 to 30 metres', 9], ['30-100 ft', 9.1], ['two dives 42 euro', 42], ['42', 42], ['depth: 18', 18], ['18 min', 18], ['18 m/s', 18], ['18 mm', 18], ['18 m²', 18], ['18㎡', 18], ['18㎜', 18], ['18 มม.', 18], ['18 ملم', 18], ['100 ft', 100], ['12 divers, 40 m', 12]]) assert.ok(!isDepthIn(quote, depth), `${depth} in ${quote}`);
});

test('an agency is named in the quote, by its letters or in full', () => {
  for (const [agency, quote] of [['padi', 'a 5-Star PADI Centre'], ['sdi_tdi', 'we follow TDI in every course'], ['sdi_tdi', 'SDI Open Water'], ['gue', 'Global Underwater Explorers instructor'], ['bsac', 'British Sub-Aqua Club branch'], ['naui', 'コースはNAUIという団体です'], ['padi', 'PADI5スターダイブセンター'], ['padi', '5*PADI center'], ['other', 'an ACUC instructor']]) {
    assert.ok(agencyIn(agency, quote), `${agency}: ${quote}`);
  }
  for (const [agency, quote] of [['padi', 'we teach beginners'], ['ssi', 'Mississippi divers'], ['sdi_tdi', 'a PADI Centre'], ['raid', 'a RAIDERS wreck dive'], ['ssi', 'SSIX5 cameras']]) assert.ok(!agencyIn(agency, quote), `${agency}: ${quote}`);
});

test('an e-mail address and a website are found whole, never as a part of a longer one', () => {
  assert.ok(emailIn('Info@Blue.example', 'Write to info@blue.example.'));
  assert.ok(!emailIn('info@blue.example', 'dive.info@blue.example'));
  assert.ok(!emailIn('info@blue.example', 'info@blue.example.org'));
  // Every mark an address may hold, a hyphen above all: written into a pattern, some are not letters.
  for (const address of ['blue-dive+info@blue-dive.example', "o'dive_1@b.example", 'a.b~c!#$%&*/=?^{|}@b.example']) {
    assert.ok(emailIn(address, `Write to ${address}, please`), address);
    assert.ok(!emailIn(address, 'Write to us'), address);
  }
  const shared = ['host.example', 'pages.example/*'];
  const webIn = (value, text, pages = []) => websiteIn(value, text, pages, shared);
  assert.ok(webIn('https://www.blue.example/', 'www.blue.example'));
  assert.ok(!webIn('https://blue.example/', 'notblue.example and blue.example.org'));
  assert.ok(webIn('https://blue.example/', 'no address in the text', ['http://www.blue.example/contact']), 'the page itself is on that website');
  assert.ok(webIn('https://blue-dive.example/', 'www.blue-dive.example'));
  assert.ok(webIn('https://blue.example/', '公式サイトblue.exampleへ'));
  assert.ok(emailIn('info@blue.example', 'メールinfo@blue.exampleまで'));
  assert.ok(urlIn('https://blue-dive.example/a-b_(c)/+$', 'www.blue-dive.example/a-b_(c)/+$'));
  assert.ok(!webIn('https://pages.example/red', 'no address in the text', ['https://pages.example/blue']), 'another customer\'s page of one host');
  assert.ok(urlIn('https://blue.example/en/', 'See www.blue.example/en for more'));
  assert.ok(!urlIn('https://blue.example/en/', 'See www.blue.example/english for more'));
  assert.ok(!urlIn('https://blue.example/en/', 'See www.blue.example for more'));
});

test('urlKey keeps the host, the path and the query', () => {
  assert.equal(urlKey('http://www.Blue.example/En/#a'), 'blue.example/En');
  // A query may be all that tells two shops of a chain apart; what counts the visitors tells nothing.
  assert.equal(urlKey('https://blue.example/shop.php?id=2&utm_source=osm&fbclid=x&gclid=y'), 'blue.example/shop.php?id=2');
  assert.equal(urlKey('https://blue.example/?utm_campaign=osm'), 'blue.example');
  assert.notEqual(urlKey('https://blue.example/shop.php?id=1'), urlKey('https://blue.example/shop.php?id=2'));
  assert.ok(urlIn('https://blue.example/shop.php?id=2', 'www.blue.example/shop.php?id=2'));
  assert.equal(urlKey('https://blue.example'), 'blue.example');
});

const entry = {
  name: 'Blue Dive',
  country: 'HR',
  tags: { alt_name: 'Plava Ronilica' },
  held: { website: 'http://blue.example/', phone: '+385 51 555 021; +385 51 555 012', email: 'info@blue.example', address: 'Izmišljena 1, 51000 Rijeka', services: ['courses', 'rental'] },
};
const facts = (...pairs) => pairs.map(([field, value]) => ({ field, value }));

test('what the pages say otherwise than we hold is told, with both sides', () => {
  assert.deepEqual(contradictions(entry, facts(
    ['website', 'https://bluedive.example/'],
    ['phone', '051 555 099'],
    ['address', 'Izmišljena 5, Rijeka'],
    ['services', 'courses'], ['services', 'boat'],
    ['name', 'Blue Diving'],
  )), [
    { field: 'name', ours: 'Blue Dive', theirs: 'Blue Diving' },
    { field: 'website', ours: 'http://blue.example/', theirs: 'https://bluedive.example/' },
    { field: 'phone', ours: '+385 51 555 021; +385 51 555 012', theirs: '051 555 099' },
    { field: 'address', ours: 'Izmišljena 1, 51000 Rijeka', theirs: 'Izmišljena 5, Rijeka' },
    { field: 'services', ours: ['courses', 'rental'], theirs: ['courses', 'boat'] },
  ]);
});

test('the same value written another way, one of several, or a field we hold nothing in contradicts nothing', () => {
  assert.deepEqual(contradictions(entry, facts(
    ['website', 'https://www.blue.example'],
    ['website', 'https://www.blue.example/?utm_source=osm'],
    ['phone', '051 555 021'], ['phone', '051 555 099'], // a second number beside one we hold
    ['email', 'INFO@blue.example'],
    ['address', 'izmišljena 1  51000 RIJEKA'],
    ['opening_hours', 'daily 9-17'],
    ['services', 'rental'], // silent on courses
    ['agencies', 'padi'],
    ['name', 'Plava ronilica'],
    ['about', 'Diving since 1993.'],
  )), []);
});
