/**
 * **A username's rules** (#147, DESIGN.md §5): what the phone checks before it asks the server, which
 * checks them again (`username_problem`, file 15) and alone knows whether one is taken.
 */

/** The field stops here, as file 2's check does. */
export const USERNAME_MAX = 20;
const USERNAME_MIN = 3;

/** What is wrong with a username, in the words the page says; `taken` is the server's alone. */
export type UsernameProblem = 'short' | 'invalid' | 'dots';

/**
 * **What the field keeps as a diver types**: small letters, accents off (`Aleš` is `ales`), so nobody is
 * told off for either. Anything else stays as typed, for `usernameProblem` to name.
 */
export function typeUsername(typed: string): string {
  return typed.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

/** `null` when the server would take the shape: a–z, 0–9, `.` and `_`, 3 to 20, no `.`/`_` first, last or twice. */
export function usernameProblem(value: string): UsernameProblem | null {
  if (!/^[a-z0-9._]*$/.test(value) || value.length > USERNAME_MAX) return 'invalid';
  if (value.length < USERNAME_MIN) return 'short';
  if (!/^[a-z0-9]+([._][a-z0-9]+)*$/.test(value)) return 'dots';
  return null;
}
