import type { PlaceKind } from './placePicker';

/**
 * **What the admin area's address says** (#56): which list is open and which item is in the
 * pane, as `/admin?view=waiting|research|places|divers&item=<kind>:<id>`. It lives in the URL so
 * a reload and the morning mail's link land where they should. An item opened within a list is set with `setParams`, which replaces the entry (Back leaves the area); one opened from another view's page (a diver's page opening a place) is pushed by `goTo` as a new screen, so Back returns to the page it left, which then reads again.
 *
 * The item string names the kind of thing, then — for a place — the kind of place in the app's
 * own spelling (`site` / `center`), then the id; a review (#43) is spelled as a report is, with its place's kind. A research note carries its site too
 * (`note:<siteId>:<noteId>`), because the pane shows the site's other notes and the map. Anything
 * unreadable is the default (*Waiting*, no item), never an error: an address is typed, pasted and
 * left in old mail.
 */
export type AdminView = 'waiting' | 'research' | 'places' | 'divers';

export const ADMIN_VIEWS: readonly AdminView[] = ['waiting', 'research', 'places', 'divers'];

export type AdminItemRef =
  | { kind: 'place' | 'suggestion' | 'report' | 'review'; placeKind: PlaceKind; id: string }
  | { kind: 'note'; id: string; siteId: string }
  | { kind: 'diver'; id: string }
  | { kind: 'place-page'; placeKind: PlaceKind; id: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

/** The kinds that carry a place kind, as the item string spells them. */
const PLACE_PREFIX = { place: 'place', suggestion: 'suggestion', report: 'report', review: 'review', 'place-page': 'page' } as const;
const PREFIX_KIND = { place: 'place', suggestion: 'suggestion', report: 'report', review: 'review', page: 'place-page' } as const;

const first = (value: string | string[] | undefined): string | undefined =>
  Array.isArray(value) ? value[0] : value;

const isView = (value: string | undefined): value is AdminView =>
  value !== undefined && (ADMIN_VIEWS as readonly string[]).includes(value);

function parseItem(text: string | undefined): AdminItemRef | null {
  if (text === undefined) return null;
  const parts = text.split(':');
  const [prefix] = parts;
  if (prefix === 'diver' && parts.length === 2 && UUID.test(parts[1] ?? '')) {
    return { kind: 'diver', id: parts[1] as string };
  }
  if (prefix === 'note' && parts.length === 3 && UUID.test(parts[1] ?? '') && UUID.test(parts[2] ?? '')) {
    return { kind: 'note', siteId: parts[1] as string, id: parts[2] as string };
  }
  if (prefix !== undefined && Object.hasOwn(PREFIX_KIND, prefix) && parts.length === 3) {
    const placeKind = parts[1];
    const id = parts[2] ?? '';
    if ((placeKind === 'site' || placeKind === 'center') && UUID.test(id)) {
      return { kind: PREFIX_KIND[prefix as keyof typeof PREFIX_KIND], placeKind, id };
    }
  }
  return null;
}

export function parseAdminParams(params: { view?: string | string[]; item?: string | string[] }): {
  view: AdminView;
  item: AdminItemRef | null;
} {
  const view = first(params.view);
  return { view: isView(view) ? view : 'waiting', item: parseItem(first(params.item)) };
}

/**
 * The params for `router.setParams`. `item` is present as `undefined` when nothing is open, so
 * setting the view clears a stale item rather than leaving it in the address.
 */
export function adminParams(view: AdminView, item: AdminItemRef | null): { view: string; item?: string } {
  if (item === null) return { view, item: undefined };
  switch (item.kind) {
    case 'diver':
      return { view, item: `diver:${item.id}` };
    case 'note':
      return { view, item: `note:${item.siteId}:${item.id}` };
    default:
      return { view, item: `${PLACE_PREFIX[item.kind]}:${item.placeKind}:${item.id}` };
  }
}
