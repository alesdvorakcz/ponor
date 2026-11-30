import { t } from '../i18n';
import { GEAR_TYPE_VALUES, type DiveStatus, type GearItem, type GearType } from './types';

/**
 * The rules about the diver's own gear (#58) that are not about storing it: what an item is
 * called, what order the list reads in, what a dive's `gear` list means, and how often an item
 * has been used. Here rather than in the repository on the same split as `certifications.ts`:
 * every one is asked by a screen.
 *
 * **Readers skip, writers keep.** A dive's `gear` is a list of ids it does not check, so a member
 * can be a number, a blank, an id this device has never seen or a deleted item's. Every reader
 * below ignores such a member; nothing here rewrites the list, so another build's data survives.
 */

/**
 * Whether a stored type is one of the twelve this build knows. The column is a plain word, so
 * another build may have written one this build has never heard of (§10's store-and-flag).
 */
export function isGearType(value: unknown): value is GearType {
  return typeof value === 'string' && (GEAR_TYPE_VALUES as readonly string[]).includes(value);
}

/** The known type of an item, else `other`: an unknown or missing type is drawn and sorted as that. */
export function gearTypeOf(item: Pick<GearItem, 'type'>): GearType {
  return isGearType(item.type) ? item.type : 'other';
}

/** The name, trimmed; else the type's word when the type is known; else a generic word. */
export function gearLabel(item: Pick<GearItem, 'name' | 'type'>): string {
  const name = item.name?.trim() ?? '';
  if (name !== '') return name;
  if (isGearType(item.type)) return t(`vocabulary.gearType.${item.type}`);
  return t('gear.untitled');
}

/** Type order, then label, then creation, then id, so two items never tie. */
export function compareGear(a: GearItem, b: GearItem): number {
  return (
    GEAR_TYPE_VALUES.indexOf(gearTypeOf(a)) - GEAR_TYPE_VALUES.indexOf(gearTypeOf(b)) ||
    gearLabel(a).localeCompare(gearLabel(b), undefined, {
      sensitivity: 'base',
    }) ||
    a.createdAt.localeCompare(b.createdAt) ||
    a.id.localeCompare(b.id)
  );
}

/** True when the editor must not author the item: no name and no type, nothing to tell it from the next. */
export function gearRefusal(fields: { name: string | null; type: string | null }): boolean {
  return (fields.name?.trim() ?? '') === '' && fields.type === null;
}

/** The members of a stored list that are strings, first occurrence only. */
function idsIn(list: unknown): string[] {
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  for (const member of list as readonly unknown[]) if (typeof member === 'string') seen.add(member);
  return [...seen];
}

/** The live items a dive's `gear` list names, once each, in `compareGear` order. */
export function resolveGear(ids: unknown, items: readonly GearItem[]): GearItem[] {
  const named = new Set(idsIn(ids));
  return items.filter((item) => item.deletedAt === null && named.has(item.id)).sort(compareGear);
}

/**
 * The items the dive form offers, in `compareGear`'s order: live and not retired. One owner for
 * both places that ask (§4.1): a new dive's seed, which carries only these, and the form's tiles.
 * A retired item is drawn only on a dive that already holds it, and never carries.
 */
export function offeredGear(items: readonly GearItem[]): GearItem[] {
  return items.filter((item) => item.deletedAt === null && item.retiredAt === null).sort(compareGear);
}

/** `offeredGear`'s ids, which a new dive's seed carries by (`carriedGear`). */
export function offeredGearIds(items: readonly GearItem[]): ReadonlySet<string> {
  return new Set(offeredGear(items).map((item) => item.id));
}

/** How often an item is used: `dives` counts logged dives, `holders` dives of any status. */
export interface GearUse {
  dives: number;
  holders: number;
}

/** Use per item id over the live dives given. A string repeated within one dive counts once. */
export function countGearUse(rows: readonly { status: DiveStatus; gear: unknown }[]): Map<string, GearUse> {
  const use = new Map<string, GearUse>();
  for (const row of rows) {
    for (const id of idsIn(row.gear)) {
      const entry = use.get(id) ?? { dives: 0, holders: 0 };
      entry.holders += 1;
      if (row.status === 'logged') entry.dives += 1;
      use.set(id, entry);
    }
  }
  return use;
}

/** What a new dive takes from the previous one: its string members that are `offered`, in order, once. */
export function carriedGear(previous: unknown, offered: ReadonlySet<string>): string[] {
  return idsIn(previous).filter((id) => offered.has(id));
}
