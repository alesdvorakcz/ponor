import { type TranslationKey } from '../i18n';
import { type PlaceKind } from './placePicker';
import { type PlaceState } from './placeState';

/** Who a new or edited place is for: *Everyone* sends it to review, *Only me* keeps it private. */
export type SharingChoice = 'everyone' | 'onlyMe';

/**
 * The line under *Who sees it* (#54) — one function so the New and Edit forms say the same thing
 * and a table can pin every row. `suspended` (#57) outranks everything: the server keeps what a
 * suspended diver shares to themselves, so no other line is true, and it says why in ink — the one
 * line that is not muted (`ink`).
 *
 * The line never speaks of a position (#162). It had a row of its own for *Everyone* with none, in
 * ink, saying why Save was quiet; a diver who had not scrolled to the chips never read it. Save now
 * asks instead (`asksForPosition`), so *Everyone* says what *Everyone* means, position or not.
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
  suspended: boolean;
}): { key: TranslationKey; ink: boolean } {
  const { kind, mode, state, choice, trusted, suspended } = input;
  const line = (name: 'everyone' | 'trusted' | 'onlyMe' | 'onlyMeShort' | 'inReview' | 'leaveReview') =>
    ({ key: `newPlace.sharing.${kind}.${name}`, ink: false }) as const;

  if (suspended) return { key: 'newPlace.sharing.suspended', ink: true };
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
 * Whether Save is open: as soon as there is a name, for everyone (#162). It used to stay quiet for
 * *Everyone* until the page held a position (#54); the owner's call on #162 was to open it and ask
 * on the press instead (`asksForPosition`), so a press never does nothing.
 */
export function canSave(name: string): boolean {
  return name.trim() !== '';
}

/**
 * Whether a press of Save asks first (#162): exactly when the chips say *Everyone* and the page holds
 * no position — a shared place nobody can find on a map is of use to no one, and the server keeps one
 * without a position private anyway. Asked, nothing is written and no near-match check runs; the
 * sheet offers *Set position* (the map page) or *Save for me only* (the same save, as *Only me*).
 *
 * This replaced #54's quiet Save and its ink line under the chips (the owner's call). A guest has no
 * chips (`null`) and a suspended diver's are forced to *Only me* (#57), so neither is ever asked; the
 * Suggest page has no such rule and never calls this.
 */
export function asksForPosition(sharing: SharingChoice | null, hasPosition: boolean): boolean {
  return sharing === 'everyone' && !hasPosition;
}
