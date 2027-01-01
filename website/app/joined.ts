/** How words are put side by side. In a file of its own, without a word of the app: the browser does it too. */

/** The app's own sign between the facts of a line (`METADATA_SEPARATOR`; `joined.test.ts` holds it to that). */
export const SEPARATOR = ' · ';

export const lower = (word: string): string => word.slice(0, 1).toLowerCase() + word.slice(1);
/** *Drift, reef, wall*: the first with its capital. */
export const listed = (words: readonly string[]): string => words.map((word, at) => (at === 0 ? word : lower(word))).join(', ');
export const orNull = (line: string): string | null => (line === '' ? null : line);
/** *1 region, 29 dive sites and 16 dive centres*. */
export const counted = (parts: readonly (string | null)[], and: string): string => {
  const said = parts.filter((part) => part !== null);
  return joined([said.slice(0, -1).join(', '), said.at(-1) ?? null], and);
};
export const joined = (parts: readonly (string | null)[], by: string): string => parts.filter((part) => part !== null && part !== '').join(by);
