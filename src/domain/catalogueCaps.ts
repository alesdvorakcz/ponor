/**
 * **How long a community place's text may be** (#59, the owner's caps, 2026-12-01).
 *
 * Every phone downloads the whole catalogue (§5, measured for #76), so one client that pushes a
 * multi-megabyte description, or a thousand other names, would make every phone download, store
 * and fold it. **The server is the guarantee**: file 8 (`supabase/migrations/…_text_caps.sql`)
 * cuts each of these columns in a trigger, whoever writes the row — a push from any build, the
 * OpenStreetMap and research imports, the admin. It cuts rather than refuses, because a push call
 * is one transaction and a refused row would stop that diver's sync.
 *
 * These numbers are the same ones, for the create page: its fields stop at them, so a diver sees
 * the limit instead of losing text when the server cuts. `textCapsParity.test.ts` reads file 8 and
 * fails when the two disagree. The maps are keyed by **column name**, as the SQL is.
 *
 * - **255** for every one-line text is OpenStreetMap's own limit on a tag's value, so the import
 *   never cuts real data; only a broken or hostile client's value is.
 * - **2,000** for a description; a researched one is at most 600 (#92), a diver may write more.
 * - **40** for a vocabulary word (`salinity`, a set's token …): a word from a newer build is kept
 *   (§10's store-and-flag), and no real word is that long.
 *
 * **A cap counts characters as Postgres does: Unicode code points**, so an emoji is one. The
 * text inputs' `maxLength` counts UTF-16 units and stops earlier on emoji-heavy text, which is the
 * safe direction.
 */

export const ONE_LINE_CAP = 255;
export const DESCRIPTION_CAP = 2000;
export const ALT_NAMES_MAX = 10;
export const VOCABULARY_CAP = 40;
export const SET_ITEMS_MAX = 20;
/** #196: the sites a centre goes to. The longest list research found has 82. */
export const CENTER_SITES_MAX = 200;
/** An id as it is written: `xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx`. */
const ID_LENGTH = 36;
/** #54: the admin's note on a rejection (the creator reads it, nobody else). */
export const REJECTION_NOTE_CAP = 500;

export type CatalogueTable = 'dive_sites' | 'dive_centers';

/** Each capped text column, by table, and its cap in characters. */
export const TEXT_CAPS: Record<CatalogueTable, Readonly<Record<string, number>>> = {
  dive_sites: {
    name: ONE_LINE_CAP,
    country: VOCABULARY_CAP,
    salinity: VOCABULARY_CAP,
    water_body: VOCABULARY_CAP,
    suitable_for: VOCABULARY_CAP,
    description: DESCRIPTION_CAP,
    wreck_name: ONE_LINE_CAP,
    // #91: research's verdict and notice. No phone writes them, but the import does, and every
    // phone downloads what it writes.
    research: VOCABULARY_CAP,
    notice: VOCABULARY_CAP,
    // #93: where an imported place came from. The import writes it, and every phone downloads it.
    source: VOCABULARY_CAP,
    // #54: server-written (review functions, file 10); capped so a broken writer cannot bloat a pull.
    approved_via: VOCABULARY_CAP,
    rejection_note: REJECTION_NOTE_CAP,
  },
  dive_centers: {
    name: ONE_LINE_CAP,
    country: VOCABULARY_CAP,
    website: ONE_LINE_CAP,
    address: ONE_LINE_CAP,
    phone: ONE_LINE_CAP,
    email: ONE_LINE_CAP,
    opening_hours: ONE_LINE_CAP,
    description: DESCRIPTION_CAP,
    // #93: as dive_sites.source.
    source: VOCABULARY_CAP,
    // #54: server-written (review functions, file 10); capped so a broken writer cannot bloat a pull.
    approved_via: VOCABULARY_CAP,
    rejection_note: REJECTION_NOTE_CAP,
  },
};

/** Each capped set (a JSON array of words), by table: how many items it keeps, and each one's cap. */
export const SET_CAPS: Record<CatalogueTable, Readonly<Record<string, { items: number; each: number }>>> = {
  dive_sites: {
    alt_names: { items: ALT_NAMES_MAX, each: ONE_LINE_CAP },
    entry: { items: SET_ITEMS_MAX, each: VOCABULARY_CAP },
    site_types: { items: SET_ITEMS_MAX, each: VOCABULARY_CAP },
  },
  dive_centers: {
    services: { items: SET_ITEMS_MAX, each: VOCABULARY_CAP },
    agencies: { items: SET_ITEMS_MAX, each: VOCABULARY_CAP },
    // Server-written (file 17); capped because every phone downloads it.
    site_ids: { items: CENTER_SITES_MAX, each: ID_LENGTH },
  },
};

/**
 * The text columns of both tables that get no cap, each with its reason. The parity test refuses
 * any other text or `jsonb` column of the two tables without a cap, so a column added later is
 * capped or named here on purpose.
 */
export const UNCAPPED_TEXT_COLUMNS: Readonly<Record<string, string>> = {
  status:
    "the admin's alone (§5's merge queue): push_changes never writes it, so no client can lengthen it",
  pictures:
    '#267: a list of objects file 18 renders, five at most. No client role may write it, so nobody can lengthen it',
};

const isHighSurrogate = (unit: number) => unit >= 0xd800 && unit <= 0xdbff;
const isLowSurrogate = (unit: number) => unit >= 0xdc00 && unit <= 0xdfff;

/**
 * The first `cap` characters (code points) of `value`, with any lone surrogate replaced by U+FFFD.
 *
 * **Never cuts an emoji in half, and never passes half of one on.** A lone surrogate becomes a
 * `\uD83D` escape in the push's JSON, and Postgres' `jsonb` refuses that outright, so the push
 * would fail on every retry and the row would never leave the phone. Not trimmed: that is the
 * caller's to decide. A value within its cap and well formed comes back as the very same string.
 */
export function capText(value: string, cap: number): string {
  let out = '';
  let count = 0;
  let changed = false;
  for (let index = 0; index < value.length; index += 1) {
    if (count === cap) return out;
    const unit = value.charCodeAt(index);
    if (isHighSurrogate(unit) && index + 1 < value.length && isLowSurrogate(value.charCodeAt(index + 1))) {
      out += value.slice(index, index + 2);
      index += 1;
    } else if (isHighSurrogate(unit) || isLowSurrogate(unit)) {
      out += '�';
      changed = true;
    } else {
      out += value[index];
    }
    count += 1;
  }
  return changed ? out : value;
}
