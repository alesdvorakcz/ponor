// Run with `node --test 'scripts/catalogue/*.test.mjs'`. What the owner is asked about dive centres (#236). Every
// centre here is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { noAnswers } from './answers.mjs';
import { centreQuestions, report } from './centre-questions.mjs';
import { centreFact, centreResult, deadWebsite } from './testing.mjs';

const SITE = 'https://kelp.example/';
const closed = { kind: 'closed', date: '2025', quote: 'We closed for good', url: SITE, evidence_check: 'found', reason: null };
const website = centreFact('website', SITE);
const asked = (result, answers = noAnswers()) => centreQuestions([centreResult(result)], answers).map(({ leaveOut, website: url }) => [leaveOut, url]);
const answered = (map, row) => ({ ...noAnswers(), [map]: new Map([['osm:node/5', { key: 'osm:node/5', at: '2027-01-02T10:00:00.000Z', ...row }]]) });

test('a centre is asked about when it closed or does not dive, and when only its name or a dead one speaks for a website', () => {
  assert.deepEqual(asked({}), []);
  assert.deepEqual(asked({ signs: [closed] }), [[true, null]]);
  assert.deepEqual(asked({ signs: [{ ...closed, evidence_check: 'not_found' }] }), []);
  assert.deepEqual(asked({ kind: 'not_diving' }), [[true, null]]);
  assert.deepEqual(asked({ website_proof: 'name', facts: [website] }), [[false, SITE]]);
  assert.deepEqual(asked({ website_proof: 'contact', facts: [website] }), []);
  assert.deepEqual(asked({ website_proof: 'contact', facts: [website], signs: [deadWebsite('https://old.example/')] }), [[false, SITE]]);
  assert.deepEqual(asked({ website_proof: 'held', signs: [deadWebsite('https://old.example/')] }), [], 'a dead one with no other');
  assert.deepEqual(asked({ website_proof: 'name', facts: [website], signs: [closed] }), [[true, SITE]], 'one question a centre');
});

test('what is answered is asked no more, unless a later pass says it again or has another website', () => {
  const both = { website_proof: 'name', facts: [website], signs: [closed] };
  assert.deepEqual(asked(both, answered('leaveOut', { answer: 'no' })), [[false, SITE]]);
  for (const url of ['http://kelp.example', 'https://www.kelp.example/en/']) assert.deepEqual(asked(both, answered('website', { answer: 'no', url })), [[true, null]]);
  assert.deepEqual(asked(both, answered('website', { answer: 'no', url: 'https://other.example/' })), [[true, SITE]]);
  assert.deepEqual(asked(both, answered('leaveOut', { answer: 'yes' })), [], 'one that is left out needs no website');
  const later = { ...both, researched_at: '2027-03-01T12:00:00.000Z' };
  assert.deepEqual(asked(later, answered('leaveOut', { answer: 'no' })), [[true, SITE]]);
  assert.deepEqual(asked(later, answered('leaveOut', { answer: 'yes' })), []);
});

test('the report counts the questions and gives a command for each answer', () => {
  const odd = centreFact('website', "https://kelp.example/?a=$(id)'");
  const text = report([centreResult({ website_proof: 'name', facts: [odd], signs: [closed] })], noAnswers());
  assert.match(text, /^1 centre to ask about: 1 closed or not diving, 1 website\n/);
  assert.match(text, /answer\.mjs leave_out osm:node\/5 yes\s+or no/);
  assert.ok(text.includes(`answer.mjs website osm:node/5 yes --url 'https://kelp.example/?a=$(id)'\\'''`), text);
  assert.equal(report([centreResult()], noAnswers()), 'No centre to ask about.');
});

test('the command reads the research repo it is given, and stops where there is none', () => {
  const script = fileURLToPath(new URL('./centre-questions.mjs', import.meta.url));
  const env = { ...process.env };
  delete env.PONOR_RESEARCH_DIR;
  const repo = mkdtempSync(path.join(tmpdir(), 'questions-'));
  mkdirSync(path.join(repo, 'centres'));
  writeFileSync(path.join(repo, 'centres', 'a.json'), JSON.stringify(centreResult({ kind: 'not_diving' })));
  assert.match(spawnSync(process.execPath, [script, `--repo=${repo}`], { encoding: 'utf8', env }).stdout, /^1 centre to ask about/);
  const missing = spawnSync(process.execPath, [script, '--repo', path.join(repo, 'none')], { encoding: 'utf8', env });
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /research repo is not there/);
});
