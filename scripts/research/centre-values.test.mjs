// Every number, address and centre here is made up.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import { AGENCIES, SERVICES, agencyIn, contradictions, emailIn, phoneIn, samePhone, urlIn, urlKey, websiteIn } from './centre-values.mjs';

test('the services and the agencies are the app\'s own closed sets (DESIGN.md §6)', () => {
  const types = readFileSync(path.join(import.meta.dirname, '..', '..', 'src', 'domain', 'types.ts'), 'utf8');
  const setOf = (name) => new RegExp(`${name} = \\[([^\\]]+)\\]`).exec(types)[1].match(/'([^']+)'/g).map((word) => word.slice(1, -1));
  assert.deepEqual(SERVICES, setOf('SERVICE_VALUES'));
  assert.deepEqual(AGENCIES, setOf('AGENCY_VALUES'));
});

test('one phone number is one however it is written, with its country code or without', () => {
  for (const [a, b] of [
    ['+49 365 5550139', '0365 55 501 39'],
    ['+49 (0)365 55501-39', '0049 365 5550139'],
    ['+39 0586 555137', '0586 555137'],
    ['+385 51 123 456', '051/123-456'],
    ['+1 664 555 0123', '1-664-555-0123'],
  ]) assert.ok(samePhone(a, b), `${a} = ${b}`);
  for (const [a, b] of [['+49 365 5550139', '+49 365 5550138'], ['+49 365 5550139', '+43 365 5550139'], ['0365 5550139', '0171 5550139'], ['12345', '12345 6']]) {
    assert.ok(!samePhone(a, b), `${a} is not ${b}`);
  }
});

test('a phone is found in a text by its digits, also beside another number', () => {
  assert.ok(phoneIn('+49 171 5550135', 'WhatsApp: 0171 – 55 501 35'));
  assert.ok(phoneIn('06 90 55 01 23', '05 90 55 77 78 06 90 55 01 23'));
  assert.ok(phoneIn('+30 693 255 0186', 'κινητό 6932.55.01.86'));
  assert.ok(!phoneIn('+49 171 5550135', 'WhatsApp: 0171 – 55 501 36'));
  assert.ok(!phoneIn('+49 171 5550135', 'no number'));
  assert.ok(!phoneIn('0171 5550135', 'Room 0171, 5550135 divers'), 'two figures of a sentence are no number');
});

test('a phone is the whole number the page prints, not a part of it and not another country\'s', () => {
  const page = 'Call +49 123 4567890 or write';
  assert.ok(phoneIn('+49 123 4567890', page));
  assert.ok(phoneIn('0049 (0)123 456 78 90', page));
  for (const wrong of ['+49 123 456789', '123 4567', '+34 123 4567890', '+49 23 4567890', '4567890', '+49 123 45678901', '0123 4567890']) assert.ok(!phoneIn(wrong, page), wrong);
  // With no code on the page a value may add one, a leading 0 aside; it still has to be the whole number.
  for (const right of ['+49 123 4567890', '0123 4567890', '123 4567890']) assert.ok(phoneIn(right, 'Tel. 0123/4567890'), right);
  for (const wrong of ['+49 123 456789', '+49 4567890', '4567890']) assert.ok(!phoneIn(wrong, 'Tel. 0123/4567890'), wrong);
  assert.ok(phoneIn('+1 664 555 0123', '1-664-555-0123'));
  assert.ok(phoneIn('+357 97 555 479', 'Tel: (+357) 97555479 (WhatsApp)'));
  assert.ok(phoneIn('+34 621 555 940', '+ 34 621 555 940'));
  assert.ok(phoneIn('+39 0586 555137', '0586 555137'));
  // The code is on the page, so a value without it is not what the page says.
  assert.ok(!phoneIn('0586 555137', '+39 0586 555137'));
});

test('two numbers a page runs together are each found whole, and a part of either is not', () => {
  const line = '23 555 680 99 555 230';
  const glued = '23 555 68099 555 230'; // two elements of a page with nothing between them
  for (const page of [line, glued, `Phone${glued}Email`, '+357 23 555 680 +357 99 555 230', '+357 23 555 680+357 99 555 230', '23 555 680 / 99 555 230']) {
    const code = page.includes('+') ? '+357 ' : '';
    for (const right of [`${code}23 555 680`, `${code}99 555 230`, '+357 99 555 230']) assert.ok(phoneIn(right, page), `${right} in ${page}`);
    for (const wrong of [`${code}23 555 68`, `${code}23 555 6809`, `${code}9 555 230`, `${code}555 680`, '68099 555 230', '555 680 99 555']) assert.ok(!phoneIn(wrong, page), `${wrong} in ${page}`);
  }
  assert.ok(phoneIn('+357 23 555 680', '+357 23 555 68099 555 230'), 'the first of two that share a code');
  assert.ok(!phoneIn('+34 23 555 680', '+357 23 555 68099 555 230'));
  // One long number is not two: its parts are no numbers.
  assert.ok(!phoneIn('58 06 51', '+590 690 58 06 51'));
  assert.ok(!phoneIn('123456', '123456789012'));
  // A page's own line ends a number, and so does a time or a plain word.
  assert.ok(phoneIn('051 555 456', 'Obala 1\n051 555 456\n2026'));
  assert.ok(phoneIn('051 555 456', '051 555 456 8:00-17:00'));
  assert.ok(phoneIn('051 555 456', 'Obala 1 051 555 456'), 'a trunk 0 starts a number');
  assert.ok(phoneIn('051 555 456', '051 555 456 24h'));
});

test('no page makes the search for a number slow', () => {
  for (const text of ['1 '.repeat(200000), '0'.repeat(200000), '051555456 '.repeat(20000), `${'051555456'.repeat(40)} `.repeat(500), '+'.repeat(200000)]) {
    const start = process.hrtime.bigint();
    phoneIn('051 555 4567', text);
    const ms = Number(process.hrtime.bigint() - start) / 1e6;
    assert.ok(ms < 1000, `${text.slice(0, 12)}: ${ms.toFixed(0)} ms`);
  }
});

test('an agency is named in the quote, by its letters or in full', () => {
  for (const [agency, quote] of [['padi', 'a 5-Star PADI Centre'], ['sdi_tdi', 'courses through TDI and the NSS-CDS'], ['sdi_tdi', 'SDI Open Water'], ['gue', 'Global Underwater Explorers instructor'], ['bsac', 'British Sub-Aqua Club branch'], ['naui', 'コースはNAUIという団体です'], ['other', 'an ACUC instructor']]) {
    assert.ok(agencyIn(agency, quote), `${agency}: ${quote}`);
  }
  for (const [agency, quote] of [['padi', 'we teach beginners'], ['ssi', 'Mississippi divers'], ['sdi_tdi', 'a PADI Centre'], ['raid', 'a RAIDERS wreck dive']]) assert.ok(!agencyIn(agency, quote), `${agency}: ${quote}`);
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
  assert.ok(urlIn('https://blue-dive.example/a-b_(c)/+$', 'www.blue-dive.example/a-b_(c)/+$'));
  assert.ok(!webIn('https://pages.example/red', 'no address in the text', ['https://pages.example/blue']), 'another customer\'s page of one host');
  assert.ok(urlIn('https://blue.example/en/', 'See www.blue.example/en for more'));
  assert.ok(!urlIn('https://blue.example/en/', 'See www.blue.example/english for more'));
  assert.ok(!urlIn('https://blue.example/en/', 'See www.blue.example for more'));
});

test('urlKey keeps the host and the path', () => {
  assert.equal(urlKey('http://www.Blue.example/En/?x=1#a'), 'blue.example/En');
  assert.equal(urlKey('https://blue.example'), 'blue.example');
});

const entry = {
  name: 'Blue Dive',
  tags: { alt_name: 'Plava Ronilica' },
  held: { website: 'http://blue.example/', phone: '+385 51 123 456; +385 91 555 0123', email: 'info@blue.example', address: 'Obala 1, 51000 Rijeka', services: ['courses', 'rental'] },
};
const facts = (...pairs) => pairs.map(([field, value]) => ({ field, value }));

test('what the pages say otherwise than we hold is told, with both sides', () => {
  assert.deepEqual(contradictions(entry, facts(
    ['website', 'https://bluedive.example/'],
    ['phone', '091 555 9999'],
    ['address', 'Korzo 5, Rijeka'],
    ['services', 'courses'], ['services', 'boat'],
    ['name', 'Blue Diving'],
  )), [
    { field: 'name', ours: 'Blue Dive', theirs: 'Blue Diving' },
    { field: 'website', ours: 'http://blue.example/', theirs: 'https://bluedive.example/' },
    { field: 'phone', ours: '+385 51 123 456; +385 91 555 0123', theirs: '091 555 9999' },
    { field: 'address', ours: 'Obala 1, 51000 Rijeka', theirs: 'Korzo 5, Rijeka' },
    { field: 'services', ours: ['courses', 'rental'], theirs: ['courses', 'boat'] },
  ]);
});

test('the same value written another way, one of several, or a field we hold nothing in contradicts nothing', () => {
  assert.deepEqual(contradictions(entry, facts(
    ['website', 'https://www.blue.example'],
    ['phone', '051 123 456'], ['phone', '091 555 9999'], // a second number beside one we hold
    ['email', 'INFO@blue.example'],
    ['address', 'obala 1  51000 RIJEKA'],
    ['opening_hours', 'daily 9-17'],
    ['services', 'rental'], // silent on courses
    ['agencies', 'padi'],
    ['name', 'Plava ronilica'],
    ['about', 'Diving since 1993.'],
  )), []);
});
