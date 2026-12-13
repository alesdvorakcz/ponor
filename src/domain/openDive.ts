/**
 * **Which dive stands open beside the Dives list** (#143, DESIGN.md §0.6). The list is always the
 * screen's own order, newest first, and `null` is an answer: nobody has pressed a row, so the
 * newest dive is open, and the next one to arrive opens in its place.
 */
export interface ChosenDive {
  id: string;
  /** Its place in the list when it was last there: what the dive that replaces it is found by. */
  at: number;
  /**
   * Whether a diver pressed it. A window that stops being wide keeps a pressed dive on screen as a
   * page, and gives way to the list for one that only moved up after a delete.
   */
  pressed: boolean;
  /**
   * The dive whose delete put this one here, when nobody had pressed that one either: this one only
   * stands in until the list has been read without it, and then the newest is open again.
   */
  standsInFor?: string;
}

export function chooseDive(list: readonly string[], id: string): ChosenDive {
  return { id, at: Math.max(0, list.indexOf(id)), pressed: true };
}

/** The dive to show, or nothing for an empty logbook. */
export function shownDive(list: readonly string[], chosen: ChosenDive | null): string | null {
  return chosen?.id ?? list[0] ?? null;
}

/**
 * The choice against the list as it is now. **A dive that is gone, deleted here or on another
 * device, gives way to the row that moved up into its place**, or to the last one. The same object
 * comes back when nothing moved, so a render can compare.
 */
export function keepChosen(list: readonly string[], chosen: ChosenDive | null): ChosenDive | null {
  if (chosen === null) return null;
  if (chosen.standsInFor !== undefined && !list.includes(chosen.standsInFor)) return null;
  const at = list.indexOf(chosen.id);
  if (at === chosen.at) return chosen;
  if (at !== -1) return { ...chosen, at };
  const next = Math.min(chosen.at, list.length - 1);
  const id = list[next];
  return id === undefined ? null : { id, at: next, pressed: false };
}

/**
 * The choice once `gone` has been deleted, said before the list is read again: for that moment the
 * list still holds it, and its page would open on *Dive not found*.
 */
export function withoutDive(list: readonly string[], chosen: ChosenDive | null, gone: string): ChosenDive | null {
  const left = list.filter((id) => id !== gone);
  const next = keepChosen(left, chosen ?? chooseDive(list, gone));
  const opened = chosen === null || chosen.standsInFor !== undefined;
  return next !== null && opened ? { ...next, standsInFor: gone } : next;
}
