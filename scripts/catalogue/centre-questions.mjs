#!/usr/bin/env node
// What only the owner can say about the dive centres (#236): whether one that closed, or has nothing to do with
// diving, belongs in the catalogue, and whether a website is a centre's own.
//
//   node scripts/catalogue/centre-questions.mjs [--repo DIR]
//
// A website is asked about when only the name speaks for it, and when it would take the place of a dead one. The
// owner answers in conversation, and a session records it with answer.mjs; what is answered is not asked again. It
// reads the research repo and writes nothing. The output holds other people's sentences and contacts, so it
// stays out of this repo like the results do.
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { centreBlock, proofOf } from '../research/centre-review.mjs';
import { urlKey } from '../research/centre-values.mjs';
import { repoPaths } from '../research/paths.mjs';
import { givenRepo, plural, shellWord } from '../research/print.mjs';
import { readAnswers } from './answers.mjs';
import { readCentreResults } from './centres.mjs';

const has = (result, sign) => result.signs.some(({ kind, evidence_check: check }) => kind === sign && check === 'found');

/** The centres to ask about, each once: `leaveOut`, whether it belongs, and `website`, the one to ask about, or null. */
export const centreQuestions = (results, { leaveOut, website }) =>
  results
    .map((result) => {
      const [belongs, own] = [leaveOut.get(result.key), website.get(result.key)];
      const url = result.facts.find((fact) => fact.field === 'website' && fact.published)?.value ?? null;
      const isOpen = url !== null && (proofOf(result) === 'name' || has(result, 'dead_website')) && (own === undefined || urlKey(own.url) !== urlKey(url));
      // *It belongs* was said of what research had found by then.
      const isSettled = belongs?.answer === 'yes' || (belongs !== undefined && Date.parse(belongs.at) >= Date.parse(result.researched_at));
      const isOut = belongs?.answer === 'yes';
      return { result, leaveOut: (has(result, 'closed') || result.kind === 'not_diving') && !isSettled, website: isOpen && !isOut ? url : null };
    })
    .filter((one) => one.leaveOut || one.website !== null);

export const report = (results, answers) => {
  const questions = centreQuestions(results, answers);
  if (questions.length === 0) return 'No centre to ask about.';
  const [out, sites] = [questions.filter((one) => one.leaveOut).length, questions.filter((one) => one.website !== null).length];
  const blocks = questions.map(({ result, leaveOut, website }) =>
    [
      centreBlock(result),
      ...(leaveOut ? [`  does it not belong?   answer.mjs leave_out ${result.key} yes   or no`] : []),
      ...(website === null ? [] : [`  is it its website?    answer.mjs website ${result.key} yes --url ${shellWord(website)}   or no`]),
    ].join('\n'),
  );
  return [`${plural(questions.length, 'centre')} to ask about: ${out} closed or not diving, ${plural(sites, 'website')}`, ...blocks].join('\n\n');
};

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    const { repo } = givenRepo(process.argv.slice(2));
    const paths = repoPaths(repo);
    console.log(report(readCentreResults(paths.centres), readAnswers(paths.answers)));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
