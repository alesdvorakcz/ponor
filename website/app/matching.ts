/**
 * **What a typed text finds** (#181): one rule for the results page, which the Worker makes, and for what
 * the search field offers, which the browser does. It is the server's own (`website_search`, file 16):
 * the text anywhere in a name or in another name, both folded, and names that begin with it first.
 */
import { foldForMatching } from '@app/domain/search';

/** The server reads no more of a text than this. */
const LONGEST = 100;

/** A text that can be asked with: whole characters, since half an emoji is in no address, and not too many. */
export const askable = (typed: string): string =>
  [...typed.replaceAll('\u0000', '').replace(/\p{Surrogate}/gu, '').trim()].slice(0, LONGEST).join('').trim();

export interface Named<T> {
  one: T;
  name: string;
  others: readonly string[];
}

export interface Match<T> {
  one: T;
  /** The other name it was found by; null when its own holds the text. */
  other: string | null;
}

function matching<T>(all: readonly Named<T>[], typed: string, fold: (text: string) => string): Match<T>[] {
  const needle = fold(typed);
  if (needle === '') return [];
  const found = all.flatMap(({ one, name, others }): (Match<T> & { begins: boolean })[] => {
    if (name.includes(needle)) return [{ one, other: null, begins: name.startsWith(needle) }];
    const other = others.find((called) => fold(called).includes(needle));
    return other === undefined ? [] : [{ one, other, begins: false }];
  });
  return [...found.filter(({ begins }) => begins), ...found.filter(({ begins }) => !begins)].map(({ one, other }) => ({ one, other }));
}

/** Sites with their names folded, once for as many texts as are typed. */
export const foldedSites = <T>(all: readonly T[], nameOf: (one: T) => string | null, othersOf: (one: T) => readonly string[]): Named<T>[] =>
  all.map((one) => ({ one, name: foldForMatching(nameOf(one) ?? ''), others: othersOf(one) }));

export const sitesNamed = <T>(all: readonly Named<T>[], typed: string): Match<T>[] => matching(all, typed, foldForMatching);

/** *St. Vincent & Grenadines* is written as it is said, and an apostrophe is typed any way or none. */
const foldArea = (name: string): string =>
  foldForMatching(name)
    .replaceAll('&', 'and')
    .replace(/\bst\.? /g, 'saint ')
    .replace(/['’ʼ]/g, '');

/** Regions or countries by name, or by what people call them. */
export const areasNamed = <T>(all: readonly T[], nameOf: (one: T) => string, othersOf: (one: T) => readonly string[], typed: string): Match<T>[] =>
  matching(all.map((one) => ({ one, name: foldArea(nameOf(one)), others: othersOf(one) })), typed, foldArea);
