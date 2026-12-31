// A file of one JSON object a line, kept by hand and by small commands in the research repo (#236): the list
// of places from other sources and the owner's answers. A line nobody can act on stops the run with its
// number, since what it stands for would otherwise be left out without a word.
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

export const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
export const isText = (value) => typeof value === 'string' && value.trim() !== '';
export const isWebAddress = (value) => typeof value === 'string' && /^https?:\/\/[^\s/]/.test(value);
export const isLatitude = (value) => Number.isFinite(value) && Math.abs(value) <= 90;
export const isLongitude = (value) => Number.isFinite(value) && Math.abs(value) <= 180;

/**
 * The objects in `file`, none when it is not there. `problemOf(row, line)` says what is wrong with one, or null.
 * @returns {{ row: object, line: number }[]}
 */
export const readLines = (file, problemOf) => {
  if (!existsSync(file)) return [];
  const rows = [];
  for (const [i, text] of readFileSync(file, 'utf8').split('\n').entries()) {
    if (text.trim() === '') continue;
    const wrong = (what) => new Error(`${path.basename(file)}, line ${i + 1}: ${what}`);
    let row;
    try {
      row = JSON.parse(text);
    } catch (error) {
      throw wrong(`not JSON (${error.message.split('\n')[0]})`);
    }
    const problem = row === null || typeof row !== 'object' || Array.isArray(row) ? 'not an object' : problemOf(row, i + 1);
    if (problem !== null) throw wrong(problem);
    rows.push({ row, line: i + 1 });
  }
  return rows;
};

/** Adds each of `rows` as a line of its own, also where somebody left the last line without an end. */
export const appendLines = (file, rows) => {
  const held = existsSync(file) ? readFileSync(file, 'utf8') : '';
  appendFileSync(file, `${held === '' || held.endsWith('\n') ? '' : '\n'}${rows.map((row) => `${JSON.stringify(row)}\n`).join('')}`);
};
