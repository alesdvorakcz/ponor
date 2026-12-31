// Run with `node --test 'scripts/catalogue/*.test.mjs'`. Every place here is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { answerFrom, appendAnswer, readAnswers } from './answers.mjs';

const ID = '01a2c65d-0000-7000-8000-00000000000a';
const same = (over = {}) => ({ question: 'same_place', id: ID, key: 'osm:node/1', answer: 'yes', pin: 'ours', ...over });
const at = '2027-01-02T10:00:00.000Z';
const file = (...rows) => {
  const name = path.join(mkdtempSync(path.join(tmpdir(), 'answers-')), 'answers.jsonl');
  if (rows.length > 0) writeFileSync(name, rows.map((row) => (typeof row === 'string' ? row : JSON.stringify({ at, ...row }))).join('\n') + '\n');
  return name;
};

test('no file is no answers', () => {
  const answers = readAnswers(file());
  assert.deepEqual([answers.samePlace.size, answers.onePlace.size, answers.position.size, answers.leaveOut.size, answers.website.size], [0, 0, 0, 0, 0]);
});

test('each question’s answers are found by what they are about', () => {
  const answers = readAnswers(
    file(
      same(),
      { question: 'position', key: 'osm:way/2', answer: 'here', lat: 10.5, lon: -20.25, url: 'https://example.org/wreck' },
      { question: 'position', key: `site:${ID}`, answer: 'keep' },
      { question: 'leave_out', key: 'osm:node/3', answer: 'yes' },
      { question: 'website', key: 'osm:node/4', url: 'https://centre.example/', answer: 'no' },
    ),
  );
  assert.equal(answers.samePlace.get(`${ID} osm:node/1`).pin, 'ours');
  assert.deepEqual([answers.position.get('osm:way/2').lat, answers.position.get(`site:${ID}`).answer], [10.5, 'keep']);
  assert.equal(answers.leaveOut.get('osm:node/3').answer, 'yes');
  assert.equal(answers.website.get('osm:node/4').answer, 'no');
});

test('the last answer to a question counts', () => {
  const answers = readAnswers(file(same(), same({ answer: 'no', pin: undefined }), { question: 'leave_out', key: 'osm:node/3', answer: 'yes' }));
  assert.equal(answers.samePlace.size, 1);
  assert.equal(answers.samePlace.get(`${ID} osm:node/1`).answer, 'no');
});

const one = (over = {}) => ({ question: 'one_place', key: 'osm:node/1', into: 'osm:way/2', answer: 'yes', ...over });

test('one_place is one question whichever way round it is asked, and the last answer says which one stays', () => {
  const read = (...rows) => [...readAnswers(file(...rows)).onePlace.values()].map(({ key, into, answer }) => [key, into, answer]);
  assert.deepEqual(read(one()), [['osm:node/1', 'osm:way/2', 'yes']]);
  assert.deepEqual(read(one(), one({ key: 'osm:way/2', into: 'osm:node/1' })), [['osm:way/2', 'osm:node/1', 'yes']]);
  assert.deepEqual(read(one(), one({ key: 'osm:way/2', into: 'osm:node/1', answer: 'no' })), [['osm:way/2', 'osm:node/1', 'no']]);
  assert.equal(read(one(), one({ into: 'osm:node/3' })).length, 2);
});

test('a pin can be moved with nothing said of diving there', () => {
  const moved = { question: 'position', key: 'osm:node/1', answer: 'moved', lat: 10, lon: 20, url: 'https://example.org/wreck' };
  assert.equal(readAnswers(file(moved)).position.get('osm:node/1').lat, 10);
  assert.throws(() => readAnswers(file({ ...moved, url: undefined })), /line 1: url/);
});

test('an answer nobody knows the time of stops the run: of two about one place’s pin the later counts', () => {
  for (const at of [undefined, 'yesterday', 5]) assert.throws(() => readAnswers(file(same({ at }))), /at must be when it was answered/);
});

test('an answer nobody can act on stops the run, and its line is named', () => {
  const bad = (row, about) => assert.throws(() => readAnswers(file(same(), row)), about);
  bad('{"question":', /line 2: not JSON/);
  bad({ question: 'colour', key: 'osm:node/1', answer: 'blue' }, /line 2: question/);
  bad(same({ id: 'kelpstone' }), /line 2: id/);
  bad(same({ key: 'node/1' }), /line 2: key/);
  bad(same({ key: `site:${ID}` }), /line 2: key/);
  bad(same({ answer: 'maybe' }), /line 2: answer/);
  bad(same({ pin: undefined }), /line 2: pin/);
  bad(same({ pin: 'theirs' }), /line 2: pin/);
  bad({ question: 'position', key: 'osm:node/1', answer: 'here', lat: 10 }, /line 2: lon/);
  bad({ question: 'position', key: 'osm:node/1', answer: 'here', lat: 100, lon: 10 }, /line 2: lat/);
  bad({ question: 'website', key: 'osm:node/1', answer: 'yes' }, /line 2: url/);
  bad({ question: 'website', key: `site:${ID}`, answer: 'yes', url: 'https://x.example' }, /line 2: key/);
  bad(one({ key: 'node/1' }), /line 2: key/);
  bad(one({ into: undefined }), /line 2: into/);
  bad(one({ into: `site:${ID}` }), /line 2: into/);
  bad(one({ into: 'osm:node/1' }), /line 2: into/);
});

test('appendAnswer adds one line with its time, after a line that has no end too', () => {
  const name = file();
  appendAnswer(name, same(), new Date(at));
  writeFileSync(name, readFileSync(name, 'utf8').trimEnd());
  appendAnswer(name, { question: 'leave_out', key: 'osm:node/3', answer: 'yes' }, new Date(at));
  const lines = readFileSync(name, 'utf8').split('\n');
  assert.equal(lines.length, 3);
  assert.equal(lines[2], '');
  assert.equal(JSON.parse(lines[0]).at, at);
  assert.equal(readAnswers(name).leaveOut.size, 1);
});

test('appendAnswer writes nothing it could not read again', () => {
  const name = file(same());
  const before = readFileSync(name, 'utf8');
  assert.throws(() => appendAnswer(name, same({ pin: undefined }), new Date(at)), /pin/);
  assert.equal(readFileSync(name, 'utf8'), before);
});

test('answerFrom reads a command’s words', () => {
  assert.deepEqual(answerFrom(['same_place', ID, 'osm:node/1', 'yes', '--pin', 'osm', '--write']), same({ pin: 'osm' }));
  assert.deepEqual(answerFrom(['same_place', ID, 'osm:node/1', 'no']), { question: 'same_place', id: ID, key: 'osm:node/1', answer: 'no' });
  assert.deepEqual(answerFrom(['position', 'osm:node/1', 'here', '--lat', '-10.5', '--lon', '20', '--url', 'https://example.org/a']), {
    question: 'position',
    key: 'osm:node/1',
    answer: 'here',
    lat: -10.5,
    lon: 20,
    url: 'https://example.org/a',
  });
  assert.deepEqual(answerFrom(['website', 'osm:node/4', 'yes', '--url', 'https://centre.example/']), {
    question: 'website',
    key: 'osm:node/4',
    answer: 'yes',
    url: 'https://centre.example/',
  });
  assert.deepEqual(answerFrom(['one_place', 'osm:node/1', 'osm:way/2', 'yes']), one());
  assert.throws(() => answerFrom(['one_place', 'osm:node/1', 'yes']), /answer\.mjs one_place <key> <into> yes\|no/);
  assert.throws(() => answerFrom(['same_place', ID, 'yes']), /answer\.mjs same_place <id> <key> yes\|no/);
  assert.throws(() => answerFrom([]), /answer\.mjs/);
  assert.throws(() => answerFrom(['position', 'osm:node/1', 'here', '--lat', 'north', '--lon', '20', '--url', 'https://example.org/a']), /lat/);
});
