import { type TranslationKey } from '../i18n';
import { type PlaceKind } from './placePicker';
import { type PlaceState } from './placeState';

/** Who a new or edited place is for: *Everyone* sends it to review, *Only me* keeps it private. */
export type SharingChoice = 'everyone' | 'onlyMe';

/**
 * The line under *Who sees it* (#54) — one function so the New and Edit forms say the same thing
 * and a table can pin every row. `suspended` (#57) outranks everything: the server keeps what a
 * suspended diver shares to themselves, so no other line is true, and it says why in ink. Next,
 * `needsPosition` outranks the rest: a shared place without a
 * position is of no use to anyone, and the line says why Save is quiet. `ink` is the one line
 * that is not muted.
 *
 * Edit reads the place's current state: a place in review says so (and that Only me takes it out),
 * and a place we did not add never offers the trusted line, because a declined place always goes
 * back to review.
 */
export function sharingLine(input: {
  kind: PlaceKind;
  mode: 'new' | 'edit';
  state: PlaceState | null;
  choice: SharingChoice;
  trusted: boolean;
  hasPosition: boolean;
  suspended: boolean;
}): { key: TranslationKey; ink: boolean } {
  const { kind, mode, state, choice, trusted, hasPosition, suspended } = input;
  const line = (name: 'everyone' | 'trusted' | 'onlyMe' | 'onlyMeShort' | 'inReview' | 'leaveReview') =>
    ({ key: `newPlace.sharing.${kind}.${name}`, ink: false }) as const;

  if (suspended) return { key: 'newPlace.sharing.suspended', ink: true };
  if (choice === 'everyone' && !hasPosition) return { key: 'newPlace.sharing.needsPosition', ink: true };
  if (mode === 'edit') {
    if (state === 'inReview') return line(choice === 'everyone' ? 'inReview' : 'leaveReview');
    if (state === 'notAdded') return line(choice === 'everyone' ? 'everyone' : 'onlyMeShort');
  }
  if (choice === 'onlyMe') return line('onlyMe');
  return line(trusted ? 'trusted' : 'everyone');
}

/**
 * The line under *Who sees your changes* on the Suggest page (#55, strip 1) — `sharingLine`'s sibling,
 * since the page asks nothing of a place's state, a trusted diver or a position: *Everyone* sends only
 * what changed, *Only me* sends nothing, and the place keeps its own noun. A suspended diver (#57)
 * sends nothing either way, and the line says why, in ink.
 */
export function suggestLine(kind: PlaceKind, choice: SharingChoice, suspended: boolean): { key: TranslationKey; ink: boolean } {
  if (suspended) return { key: 'suggest.sharing.suspended', ink: true };
  return { key: `suggest.sharing.${kind}.${choice}`, ink: false };
}

/**
 * Whether Save is open. The name is always needed; *Everyone* also needs a position. A guest has
 * no choice (`null`) and shares nothing, so the name alone is enough.
 */
export function canSave(input: { name: string; choice: SharingChoice | null; hasPosition: boolean }): boolean {
  if (input.name.trim() === '') return false;
  return input.choice !== 'everyone' || input.hasPosition;
}
