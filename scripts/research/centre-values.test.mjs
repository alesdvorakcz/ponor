// Every number, address and centre here is made up.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import { AGENCIES, SERVICES, contradictions, emailIn, phoneIn, samePhone, urlKey, websiteIn } from './centre-values.mjs';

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

test('an e-mail address and a website are found whole, never as a part of a longer one', () => {
  assert.ok(emailIn('Info@Blue.example', 'Write to info@blue.example.'));
  assert.ok(!emailIn('info@blue.example', 'dive.info@blue.example'));
  assert.ok(!emailIn('info@blue.example', 'info@blue.example.org'));
  assert.ok(websiteIn('https://www.blue.example/', 'www.blue.example', []));
  assert.ok(!websiteIn('https://blue.example/', 'notblue.example and blue.example.org', []));
  assert.ok(websiteIn('https://blue.example/', 'no address in the text', ['http://www.blue.example/contact']), 'the page itself is on that website');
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
