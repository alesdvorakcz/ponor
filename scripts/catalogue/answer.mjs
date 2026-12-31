#!/usr/bin/env node
// Records one answer of the owner's in the research repo's `answers.jsonl` (answers.mjs says what it holds):
//
//   node scripts/catalogue/answer.mjs same_place <id> <key> yes --pin osm [--write]
//
// Without --write it says what it would add. The owner answers in conversation and a session records it.
import { repoPaths, researchRepo } from '../research/paths.mjs';
import { answerFrom, appendAnswer } from './answers.mjs';

const argv = process.argv.slice(2);
try {
  const row = answerFrom(argv);
  const { answers } = repoPaths(researchRepo({ argv, env: process.env, cwd: process.cwd() }));
  if (argv.includes('--write')) {
    appendAnswer(answers, row);
    console.log(`Written: ${JSON.stringify(row)}`);
  } else console.log(`Would add: ${JSON.stringify(row)}\nNothing was written. Run again with --write to add it.`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
