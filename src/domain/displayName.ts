/**
 * **A name's rules** (#147, DESIGN.md §5): optional, and anyone may have any. The server tidies the same
 * way and refuses the same lengths and `@` (`set_name`, file 15); the letter-or-number rule is the
 * phone's, since Postgres's character classes follow the database's locale.
 */

/** Characters, as Postgres counts them (code points); the field stops at as many UTF-16 units, so never more. */
export const NAME_MAX = 30;

/** Runs of white space, line breaks included, to one space, and none at either end. */
export function tidyName(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim();
}

/**
 * `null` when a tidied name may be saved; an empty one clears it. `invalid`: no letter or number in it,
 * an `@` (so it can pose neither as a username nor as an address), or more than thirty characters.
 */
export function nameProblem(tidied: string): 'invalid' | null {
  if (tidied === '') return null;
  if ([...tidied].length > NAME_MAX || tidied.includes('@') || !/[\p{L}\p{N}]/u.test(tidied)) return 'invalid';
  return null;
}
