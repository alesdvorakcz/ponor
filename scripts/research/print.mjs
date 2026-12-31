// How the lists a person reads are written (review.mjs, centre-review.mjs, places.mjs).
import { existsSync } from 'node:fs';
import { parseArgs } from 'node:util';

import { researchRepo } from './paths.mjs';

/** Quotes and names come from strangers' pages: one line each, and no control character reaches the terminal. */
export const clean = (text) => String(text).replace(/[\s\p{Cc}]+/gu, ' ').trim();

/** A text as one word of a shell's, whatever is in it: an address from a stranger's page goes into a command. */
export const shellWord = (text) => `'${clean(text).replaceAll("'", String.raw`'\''`)}'`;

export const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

export const distance = (km) => (km < 0.9995 ? `${Math.round(km * 1000)} m` : `${km < 10 ? km.toFixed(1) : Math.round(km)} km`);

/** How often each value comes, the most frequent first. */
export const tally = (values) => {
  const counts = new Map();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
};

/** The counts of a list, a line per reason, with what a count is made of. */
export function countLines(counts) {
  const width = Math.max(...counts.map(({ reason }) => reason.length));
  return counts.map(({ reason, says, count, split }) => {
    const parts = split.length === 0 ? '' : ` (${split.map(([what, some]) => `${some} ${what}`).join(', ')})`;
    return `${String(count).padStart(6)}  ${reason.padEnd(width)}  ${says}${parts}`;
  });
}

/** Runs a list's script: `--only` picks some of its reasons and their order, `print(repo, only)` gives the text. */
export function runList(argv, reasons, print) {
  let options;
  try {
    options = parseArgs({ args: argv, options: { only: { type: 'string' }, repo: { type: 'string' } } }).values;
  } catch (error) {
    console.error(error.message);
    return 1;
  }
  const only = options.only?.split(',').map((id) => id.trim()) ?? reasons;
  if (only.some((id) => !reasons.includes(id))) {
    console.error(`--only takes one or more of: ${reasons.join(', ')}`);
    return 1;
  }
  const repo = researchRepo({ argv: options.repo === undefined ? [] : ['--repo', options.repo], env: process.env, cwd: process.cwd() });
  console.log(print(repo, only));
  return 0;
}

/** The research repo a list's command is given, and whether it is asked for `--all`. Throws where there is none. */
export const givenRepo = (args) => {
  const { all = false, repo: named } = parseArgs({ args, options: { all: { type: 'boolean' }, repo: { type: 'string' } } }).values;
  const repo = researchRepo({ argv: named === undefined ? [] : ['--repo', named], env: process.env, cwd: process.cwd() });
  if (!existsSync(repo)) throw new Error(`The research repo is not there (${repo}): name it with --repo or PONOR_RESEARCH_DIR`);
  return { repo, all };
};
