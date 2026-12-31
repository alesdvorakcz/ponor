#!/usr/bin/env node
// Makes the list of places from other sources (others.mjs) from the two pilot files in the research repo:
//
//   node scripts/catalogue/build-others.mjs [--repo DIR] [--write]
//
// Without --write it says what it would add. It adds places the list does not hold and changes none. It
// writes into the private research repo, so a session runs it with --write only when the owner says so.
import { appendFileSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { repoPaths, researchRepo } from '../research/paths.mjs';
import { readQueue } from '../research/state.mjs';
import { buildOthers, readOthers, writeableOthers } from './others.mjs';

const argv = process.argv.slice(2);
try {
  const repo = researchRepo({ argv, env: process.env, cwd: process.cwd() });
  const { others } = repoPaths(repo);
  const pilot = (name) => JSON.parse(readFileSync(path.join(repo, 'pilots', name), 'utf8'));
  const rows = buildOthers(
    { submersion: pilot('submersion-2026-12-30.json'), positions: pilot('positions-2026-12-30.json'), queue: readQueue(repo) },
    '2026-12-30',
  );
  const added = writeableOthers(readOthers(others), rows);
  const counts = Object.entries(Object.groupBy(added, ({ source }) => source)).map(([source, list]) => `${list.length} ${source}`);
  console.log(`${added.length} places to add to ${path.basename(others)}${counts.length > 0 ? `: ${counts.join(', ')}` : ''}`);
  if (argv.includes('--write') && added.length > 0) {
    appendFileSync(others, added.map((row) => `${JSON.stringify(row)}\n`).join(''));
    console.log('Written. Commit it in the research repo.');
  } else if (added.length > 0) console.log('Nothing was written. Run again with --write to add them.');
} catch (error) {
  console.error(`${error.message}. Nothing was written.`);
  process.exitCode = 1;
}
