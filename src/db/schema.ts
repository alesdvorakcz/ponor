import { sql } from 'drizzle-orm';
import { customType, integer, real, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import {
  ACTIVE_CATALOGUE_STATUS,
  type Agency,
  type CatalogueStatus,
  type DiveFeature,
  type Entry,
  type ResearchVerdict,
  type Salinity,
  type Service,
  type SiteNotice,
  type SiteType,
  type Suit,
  type SuitableFor,
  type Tank,
  type Visibility,
  type WaterBody,
  type Weather,
  type WeightsFeel,
} from '../domain/types';

/**
 * Any JSON **array** column, stored as text: `tanks`, a dive's `gear` and `features`, and the
 * catalogue's sets.
 *
 * A custom type rather than `text(..., { mode: 'json' })` for one reason —
 * `mode: 'json'` decodes with a bare `JSON.parse`, and that runs inside
 * Drizzle's row mapper, before any repository code sees the value. A single
 * unparseable blob therefore threw out of `listDives` and took the entire dive
 * list down with it, not just its own row (executed: a truncated
 * `[{"sizeL":12` made both `getDive` and `listDives` throw a SyntaxError while
 * the other rows were perfectly healthy).
 *
 * Reachability is low today — every such column is NOT NULL with a `'[]'`
 * default and every write goes through `JSON.stringify` — and it stops being
 * low the moment M2's `pull_changes` starts writing these columns from a
 * network payload. Degrading one bad row to `[]` here fixes every read path at
 * once, including `RETURNING`, because there is no read path that does not go
 * through this decoder.
 *
 * **Generalised over the element type rather than copied per column** (M1h). It was
 * `tanksJson`, and M1h's second list column needed exactly the same protection for exactly the
 * same reason — so a second decoder would be §4.1's defining defect installed deliberately, and
 * the copy that got it wrong would be the one nobody tested, because "one corrupt row must
 * not take the list down" is not a thing a screen shows. The element type is a *label*
 * either way: `JSON.parse` cannot check it, which is why `db/dives.ts`'s `toDive` re-checks
 * `Array.isArray` on top of this rather than trusting `$type<>`.
 *
 * Emits `text`, exactly as `mode: 'json'` did.
 */
const jsonArray = <T>() =>
  customType<{ data: T[]; driverData: string }>({
    dataType() {
      return 'text';
    },
    toDriver(value: T[]): string {
      return JSON.stringify(value);
    },
    fromDriver(value: string): T[] {
      try {
        const parsed: unknown = JSON.parse(value);
        return Array.isArray(parsed) ? (parsed as T[]) : [];
      } catch {
        // Valid-JSON-of-the-wrong-shape and unparseable-garbage now degrade the
        // same way, which is the point: one corrupt row loses its cylinders,
        // and the logbook still opens.
        return [];
      }
    },
  });

/**
 * `jsonArray`'s twin for a JSON **object** (#55's `place_versions.fields` and `.waiting`): stored as
 * `text`, and anything that is not a JSON object — unparseable, an array, a scalar, `null` — reads
 * as `{}`, so one corrupt row is a version with nothing in it and the logbook still opens.
 */
const jsonObject = <T extends object>() =>
  customType<{ data: T; driverData: string }>({
    dataType() {
      return 'text';
    },
    toDriver(value: T): string {
      return JSON.stringify(value);
    },
    fromDriver(value: string): T {
      try {
        const parsed: unknown = JSON.parse(value);
        return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? (parsed as T) : ({} as T);
      } catch {
        return {} as T;
      }
    },
  });

const ownFieldsJson = jsonObject<Record<string, unknown>>();
const waitingJson = jsonObject<Record<string, string>>();
const tanksJson = jsonArray<Tank>();
/** #58: the ids of the diver's own gear items, unchecked (`Dive.gear`). */
const gearJson = jsonArray<string>();
const featuresJson = jsonArray<DiveFeature>();
/** Issue #31's catalogue sets (§6), behind the same decoder: a pull writes them from other divers' clients. */
const siteTypesJson = jsonArray<SiteType>();
/** A site's ways in — a set since #31's second round, where a dive's `entry` stays one value (§6). */
const siteEntryJson = jsonArray<Entry>();
const altNamesJson = jsonArray<string>();
const servicesJson = jsonArray<Service>();
const agenciesJson = jsonArray<Agency>();
const countriesJson = jsonArray<string>();
/** #267: a site's pictures as the server sent them, unchecked (`DiveSite.pictures`, read by domain/sitePictures.ts). */
const picturesJson = jsonArray<unknown>();
/** #196: the ids of the sites a centre goes to, unchecked (`DiveCenter.siteIds`). */
const siteIdsJson = jsonArray<string>();

/**
 * One sample: `[seconds from dive start, depth m, °C or null, bar or null]`.
 *
 * A tuple rather than an object, and that is the encoding decision: ~12 bytes a point against
 * ~45 for `{t, d, temp, p}`, which is the difference between 2.7 KB and 10 KB for a 222-point
 * dive, on a row that syncs. Temperature and pressure are nullable because a dive logged
 * without a tank transmitter has no pressure at all (import spec §4.2).
 */
export type DiveSample = readonly [number, number, number | null, number | null];

const seriesJson = jsonArray<DiveSample>();

/**
 * The name of the flag below, for the checks that have to say "this column never leaves the
 * device" without spelling it a second time.
 */
export const DIRTY_COLUMN = 'dirty';

/**
 * **"Rows flagged dirty go up" (DESIGN.md §7.1)** — this is that flag, on every table §7
 * pushes, and it is the one column here that is local by design rather than by accident.
 *
 * *An explicit flag rather than a derived one.* The tempting alternative is
 * `updated_at > last_pushed_at`, and it is wrong for a reason §7.3 already states about a
 * different value: those two timestamps come from different clocks — one the phone's, one
 * the server's — and divers change time zones constantly. A device whose clock is a minute
 * behind the server's would compare a freshly-written row as *already pushed* and never send
 * it again. Nothing raises; the row simply stays on the phone. §7 asks for a flag, and a flag
 * is what this is.
 *
 * *One builder for all four tables, and no `.default()`.* Drizzle makes a column with a
 * default OPTIONAL in an insert, so `.default(...)` here would let a new write path forget
 * the flag and still compile — which is a row that never syncs and never raises. Without one,
 * `dives.$inferInsert` requires it and `db/dives.ts`'s `createDive` does not build without
 * saying what it means. The SQL side carries `default 1` all the same (see the 0001
 * migration): SQLite cannot add a NOT NULL column to an existing table without one, and 1 is
 * the fail-safe direction — a row wrongly dirty costs one redundant push, a row wrongly clean
 * is a diver's data that never leaves the phone.
 *
 * `mode: 'boolean'` is not cosmetic either: it gives the column Drizzle's `SQLiteBoolean`
 * type rather than `SQLiteInteger`, which is what keeps it out of the INTEGER rounding pass
 * (`integerColumns`, db/integers.ts) — whose docblock predicted this column.
 */
const dirtyFlag = () => integer(DIRTY_COLUMN, { mode: 'boolean' }).notNull();

/**
 * One row per dive. SI units throughout (DESIGN.md §6): metres, bar, °C, kg, litres.
 *
 * Everything is nullable except id, date and the timestamps — a diver who
 * surfaces knowing only that they dived today must still be able to save.
 *
 * There is deliberately no dive_number column: numbers are computed from
 * chronology plus the dives_before offset (§2.5), so backfilling renumbers for
 * free with no sync churn. Do not add one.
 */
export const dives = sqliteTable('dives', {
  id: text('id').primaryKey(),
  // **`status` is a column and no longer a field** (#40): planned dives are gone, so nothing
  // reads it and `domain/types.ts` has no `status` on a `Dive`. The column stays because older
  // builds still send and read it. The repository writes `'logged'` on every insert and update,
  // and the push carries the stored value (`pendingDives`, db/dives.ts) — since #91 the server
  // keeps a key a push leaves out — so a legacy `'planned'` row stops being a plan on its next
  // edit, here, on the server and on every device.
  status: text('status').notNull().default('logged'),

  // Every one of these `$type<>` labels names a domain type rather than spelling the
  // union out again. `suit` always did; `entry`, `salinity` and `water_body`
  // each carried their own copy, which made `domain/types.ts` the fourth place a closed
  // vocabulary was written down. `Mutual` (db/dives.ts) did catch a divergence, but as a
  // wall of Drizzle overload text about an insert, pointing nowhere near the list that had
  // gone stale — and a compile error nobody can read is one step from a compile error
  // somebody loosens. There is one list per vocabulary now, in domain/types.ts.
  date: text('date').notNull(),
  timeIn: text('time_in'),
  /**
   * Hand-set order within a single date, used only when times are missing (§2.5).
   * A tie-break, not a position: it is compared between dives sharing a date and
   * never read on its own.
   */
  manualOrder: integer('manual_order'),
  durationMin: integer('duration_min'),
  title: text('title'),
  notes: text('notes'),
  rating: integer('rating'),

  siteId: text('site_id'),
  siteName: text('site_name'),
  centerId: text('center_id'),
  centerName: text('center_name'),
  entry: text('entry').$type<Entry>(),
  salinity: text('salinity').$type<Salinity>(),
  waterBody: text('water_body').$type<WaterBody>(),
  // **No position of its own** (issue #39, the owner's call of 2026-11-16): a dive's place is its
  // site, and the site carries the position. `latitude`/`longitude` were here from M1a until then.

  maxDepthM: real('max_depth_m'),
  avgDepthM: real('avg_depth_m'),
  waterTempC: real('water_temp_c'),
  airTempC: real('air_temp_c'),
  /**
   * The judgement and the number, side by side and both nullable — §10 records that this is
   * deliberate rather than a duplicate to be tidied away. `weights_kg`/`weights_feel` below
   * are the same pairing.
   */
  visibility: text('visibility').$type<Visibility>(),
  visibilityM: real('visibility_m'),
  waves: integer('waves'),
  current: integer('current'),
  surge: integer('surge'),
  weather: text('weather').$type<Weather>(),

  /**
   * JSON array of Tank, first entry = main cylinder. See DESIGN.md §6.
   *
   * NOT NULL, unlike almost everything else here, because an empty array
   * already means "no cylinders recorded". A nullable column would be a
   * second encoding of the same fact and would force every reader to handle
   * both — so the default is `'[]'`, never NULL.
   */
  tanks: tanksJson('tanks').notNull().default(sql`'[]'`),

  suit: text('suit').$type<Suit>(),
  /** Millimetres in both unit systems — a 5 mm suit is 5 mm everywhere (format/units.ts). */
  suitThicknessMm: real('suit_thickness_mm'),
  /**
   * #58: the ids of the diver's own gear items this dive took (`Dive.gear`), a list held on the
   * row as `tanks` is rather than a join table (§10). It replaced M1h's accessory word column,
   * which 0013 drops.
   *
   * NOT NULL with a `'[]'` default, and through the same `jsonArray` decoder `tanks` uses,
   * for both of that column's stated reasons — an empty array already means "nothing
   * recorded", and one corrupt blob must lose its own row's gear rather than throw the whole
   * dive list down.
   */
  gear: gearJson('gear').notNull().default(sql`'[]'`),
  /** #63: what the dive was — a set, `'[]'` when unrecorded, decoded as `gear`. */
  features: featuresJson('features').notNull().default(sql`'[]'`),
  weightsKg: real('weights_kg'),
  weightsFeel: text('weights_feel').$type<WeightsFeel>(),
  buddy: text('buddy'),
  guide: text('guide'),
  /** #63: the course the dive belonged to, free text. */
  course: text('course'),

  /** Reserved so a future dive-computer import can dedupe safely (§6). */
  importSource: text('import_source'),
  importId: text('import_id'),
  /** Which computer wrote the file this dive came from — `Suunto D5`. Its siblings above say
   * WHAT read it and WHICH dive it was; this says what recorded it, and it is what the dive
   * detail's `Imported from` row names. Null for every dive imported before it existed, and
   * permanently so: dedupe skips an already-imported dive, so re-running the files cannot
   * backfill it. The row falls back to the importer's own label. */
  importDevice: text('import_device'),

  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
  /** Tombstone. Rows are never hard-deleted, so sync can propagate the deletion. */
  deletedAt: text('deleted_at'),
  dirty: dirtyFlag(),
});

/**
 * The diver's certification wallet — one row per card (DESIGN.md §3, §6).
 *
 * **Column for column the Postgres table** (`supabase/migrations/20260902090100_schema.sql`),
 * with the two differences every private synced table has: `user_id` is the server's alone
 * (§7.4 — a device holds one diver's logbook) and `dirty` is the device's alone (§7.1).
 * `src/db/schemaParity.test.ts` carries both as named exceptions and fails on any other.
 * That table has existed since M2a and `push_changes`/`pull_changes` have carried these rows
 * since M2b; this is the SQLite side they had nowhere to land in, so until M3b a diver could
 * neither enter a card nor receive one.
 *
 * **Every value column nullable** but `neverExpires`, which is §6's rule and not laxity: a diver
 * who remembers only that they are an SSI Open Water diver must be able to say that and nothing
 * else, and a card arriving from another device may legitimately carry any subset. `neverExpires`
 * (#144) is a yes or no, false when nothing was said, so it needs no null.
 *
 * **`agency` is free text, not a vocabulary** (M3b). §6 writes it `PADI·SSI·CMAS·…` and the
 * ellipsis is the whole point — BSAC, NAUI, SDI/TDI, RAID, GUE, IANTD, FFESSM, AIDA,
 * Molchanovs and a long tail besides. `domain/types.ts` owns "every closed vocabulary a form
 * offers as a fixed list" (§4.1), and putting an open list there would make that file assert
 * something untrue; §10's store-and-flag ruling would then make a diver's own correct answer
 * wear a note saying this build does not know it, which that ruling's own last clause rejects
 * for exactly the fields "the diver could have typed himself". So there is no `$type<>` here
 * and no chip row on the editor.
 *
 * **`issuedOn` and `expiresOn` are calendar dates, not timestamps** — `text` on both sides for
 * the reason §6 gives for `dives.date`, and read only through `domain/datetime.ts` (§4.1).
 *
 * **`neverExpires` is *Doesn't expire*, a value the diver sets** (#144), apart from an `expiresOn`
 * nobody entered: before #144 both were a null date. NOT NULL and false by default, so a card kept
 * from before reads *Not set*, and never true beside a date — where the two arrive together the date
 * wins, here (`db/certifications.ts`) and in `push_changes` (DESIGN.md §6).
 *
 * Card photos join with v1.1's photos (§6), so there is no path column here yet.
 */
export const certifications = sqliteTable('certifications', {
  id: text('id').primaryKey(),
  agency: text('agency'),
  course: text('course'),
  cardNumber: text('card_number'),
  issuedOn: text('issued_on'),
  expiresOn: text('expires_on'),
  neverExpires: integer('never_expires', { mode: 'boolean' }).notNull().default(false),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
  deletedAt: text('deleted_at'),
  dirty: dirtyFlag(),
});

/**
 * The diver's own gear (#58) — one row per thing they own, which a dive names by id in its
 * `gear` list.
 *
 * **`certifications`' shape, one table over**: column for column the Postgres table, with the
 * same two differences — the server's `user_id` and the device's `dirty` — which
 * `src/db/schemaParity.test.ts` carries as named exceptions. Unlike that table, both sides
 * arrive in the same change, as `dive_samples` did.
 *
 * **Every column nullable**, §6's rule. An item with neither a name nor a type may not be
 * *authored* (`gearRefusal`, domain/gear.ts), but a row from another device may carry any
 * subset, and `gearLabel` has a word for each case.
 *
 * **`type` is a word, not an enum and not a `$type<GearType>`** — §10's store-and-flag: a type
 * this build does not know is kept as it arrived and drawn and sorted as `other`
 * (`gearTypeOf`), so typing the column as the vocabulary would make it assert something a
 * pulled row need not hold.
 *
 * **`retiredAt` is a moment, not a calendar date**: the device's own `toISOString()`, like the
 * three sync stamps beside it. A retired item still resolves on every dive that holds it; it is
 * only no longer offered on the form.
 */
export const gearItems = sqliteTable('gear_items', {
  id: text('id').primaryKey(),
  name: text('name'),
  type: text('type'),
  retiredAt: text('retired_at'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
  deletedAt: text('deleted_at'),
  dirty: dirtyFlag(),
});

/**
 * A diver's own values for a public site or centre (#55), private and synced, in `gear_items`'
 * shape. **`id` IS the place's id** (one version per place per diver, so there is no key of its
 * own), and `kind` says which table that id is in. `fields` holds only what the diver changed,
 * keyed by wire name (`domain/suggestion.ts`); `waiting` is `{ wire field: suggestion id }`, the
 * server's word — the phone never adds a mark, and a save only drops those of the fields it
 * changes (a pull lays it down, a push sends it and the server ignores it). Both are JSON objects
 * behind `jsonObject`, `'{}'` when empty.
 */
export const placeVersions = sqliteTable('place_versions', {
  id: text('id').primaryKey(),
  kind: text('kind').notNull(),
  fields: ownFieldsJson('fields').notNull().default(sql`'{}'`),
  waiting: waitingJson('waiting').notNull().default(sql`'{}'`),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
  deletedAt: text('deleted_at'),
  dirty: dirtyFlag(),
});

/**
 * A dive's depth profile — **one row per dive, not one per sample** (§6, and the import spec).
 *
 * §10 settled this shape once already, for `tanks`: "a JSON array on the dive row, not a child
 * table: never queried independently; keeps sync whole-row." A profile is never queried
 * independently either — one dive's series is read to draw one dive's chart.
 *
 * **`id` IS the dive's id.** There is exactly one series per dive, so this is a 1:1 extension
 * rather than a child collection: sharing the id makes "does this dive have a profile" a
 * primary-key lookup and makes re-import a plain upsert, with no join key and no unique index.
 *
 * Not a column on `dives`, deliberately: every screen reads dives and almost none reads
 * profiles, so a `series` column would make the app's most-travelled query carry ~3 KB of
 * profile per row for a chart that is not on screen.
 */
export const diveSamples = sqliteTable('dive_samples', {
  id: text('id').primaryKey(),
  series: seriesJson('series').notNull().default(sql`'[]'`),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
  deletedAt: text('deleted_at'),
  dirty: dirtyFlag(),
});

/**
 * The device's copy of the community dive-site catalogue (DESIGN.md §5, §2.3).
 *
 * **§6 said the device kept no catalogue and §5 and §2.3 both require one** — "the compact
 * site/center catalogue syncs to every device, so autocomplete works fully offline", and
 * "typing a site or center searches your own history first, then the on-device copy of the
 * community catalogue — both instant and fully offline". `pull_changes` has returned this
 * catalogue since M2b with nowhere on the device to put it. This is that place, and §6's
 * "Local only" line needs a sentence saying so (reported, not edited, per M2d's brief).
 *
 * **Column for column the Postgres table (`supabase/migrations/20260902090100_schema.sql`),
 * with exactly one difference:** SQLite has no point type, so the server's single PostGIS
 * `location` is the `latitude`/`longitude` pair here — the rule §6 stated for a dive's own GPS
 * point until #39 dropped that, and precisely what `public.sync_site` puts on the wire in both
 * directions. `src/db/schemaParity.test.ts` carries that difference as a named exception and
 * fails on any other.
 *
 * **`merged_into` carries no foreign key**, for the reason §6 gives for `dives.site_id`: a
 * pull delivers rows in whatever order the server rendered them, so a self-reference to a
 * survivor that has not been written yet would reject the row — and a rejected community row
 * during a pull is a device that never gets the merge it was being told about. The server's
 * own copy keeps its FK, where the whole catalogue is written in one transaction.
 *
 * **`created_by` is here although the device has no `user_id` anywhere** (§7.4). Those are
 * different facts: `user_id` would repeat one value on every row of a one-diver device, where
 * `created_by` names *other* divers and is what §5's "the creator edits its facts, everyone
 * else suggests a correction" is decided by. It arrives with the pulled row and is never
 * written by this device — the server sets it from `auth.uid()` on push.
 */
export const diveSites = sqliteTable('dive_sites', {
  id: text('id').primaryKey(),
  name: text('name'),
  country: text('country'),
  /** The pair, not a point — see this table's docblock and §6. */
  latitude: real('latitude'),
  longitude: real('longitude'),
  salinity: text('salinity').$type<Salinity>(),
  waterBody: text('water_body').$type<WaterBody>(),
  /** Every way in the site offers — shore and boat both, say — where a dive's `entry` is the one
   * it used (§6). A set under its old, singular name, changed in place (§10), and `'[]'` as the
   * other sets are. */
  entry: siteEntryJson('entry').notNull().default(sql`'[]'`),
  /** The site's own depth, not a dive's — §6 names it as one of the facts a site prefills. */
  maxDepthM: real('max_depth_m'),
  /** Metres above sea level, negative below it — nullable, no data step (§6). */
  altitudeM: real('altitude_m'),
  /** Issue #31's facts (§6): every one nullable but the two sets, which are `'[]'` as `dives.features`. */
  siteTypes: siteTypesJson('site_types').notNull().default(sql`'[]'`),
  suitableFor: text('suitable_for').$type<SuitableFor>(),
  altNames: altNamesJson('alt_names').notNull().default(sql`'[]'`),
  description: text('description'),
  wreckName: text('wreck_name'),
  wreckSunkYear: integer('wreck_sunk_year'),
  /** #91's research columns (§6). The region, the verdict and the notice are the server's: a pull
   * writes them, a create never does (`SERVER_AUTHORED` in db/catalogue.ts). */
  regionId: text('region_id'),
  minDepthM: real('min_depth_m'),
  research: text('research').$type<ResearchVerdict>(),
  notice: text('notice').$type<SiteNotice>(),
  /** #93: where an imported place came from (`osm`); null for a diver's own. The import's, never this
   * device's (`SERVER_AUTHORED` in db/catalogue.ts). A word, shown as stored when unknown (§10). */
  source: text('source'),
  /** #267: the place's own pictures, `'[]'` when it has none. The server renders them; a pull writes them and a
   * create never does (`SERVER_AUTHORED` in db/catalogue.ts). */
  pictures: picturesJson('pictures').notNull().default(sql`'[]'`),
  /** #54: when an admin rejected the place and the note given, the creator's alone. The server's:
   * a pull writes them, a create never does (`SERVER_AUTHORED` in db/catalogue.ts). */
  rejectedAt: text('rejected_at'),
  rejectionNote: text('rejection_note'),
  createdBy: text('created_by'),
  status: text('status').$type<CatalogueStatus>().notNull().default(ACTIVE_CATALOGUE_STATUS),
  mergedInto: text('merged_into'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
  deletedAt: text('deleted_at'),
  dirty: dirtyFlag(),
});

/**
 * The device's copy of the community dive-centre catalogue — the same model as `diveSites`
 * above, and §5 covers "a site or center" in one sentence. See that table's docblock for the
 * point/pair difference, the missing foreign key and `created_by`.
 */
export const diveCenters = sqliteTable('dive_centers', {
  id: text('id').primaryKey(),
  name: text('name'),
  country: text('country'),
  latitude: real('latitude'),
  longitude: real('longitude'),
  website: text('website'),
  /** Issue #31's facts (§6): free text, nullable, but the two sets, which are `'[]'` as `dives.features`. */
  address: text('address'),
  phone: text('phone'),
  email: text('email'),
  openingHours: text('opening_hours'),
  services: servicesJson('services').notNull().default(sql`'[]'`),
  agencies: agenciesJson('agencies').notNull().default(sql`'[]'`),
  /** #196: the sites the centre goes to (`DiveCenter.siteIds`), `'[]'` when none is known. The server renders
   * it; a pull writes it and a create never does (`SERVER_AUTHORED` in db/catalogue.ts). */
  siteIds: siteIdsJson('site_ids').notNull().default(sql`'[]'`),
  description: text('description'),
  /** #93: as `diveSites.source`. */
  source: text('source'),
  /** #54: when an admin rejected the place and the note given, the creator's alone. The server's:
   * a pull writes them, a create never does (`SERVER_AUTHORED` in db/catalogue.ts). */
  rejectedAt: text('rejected_at'),
  rejectionNote: text('rejection_note'),
  createdBy: text('created_by'),
  status: text('status').$type<CatalogueStatus>().notNull().default(ACTIVE_CATALOGUE_STATUS),
  mergedInto: text('merged_into'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
  deletedAt: text('deleted_at'),
  dirty: dirtyFlag(),
});

/**
 * The curated list of dive regions (#91, DESIGN.md §6), column for column the Postgres table.
 *
 * **Pulled, never pushed, so it has no dirty flag.** The research import and the admin write it; a
 * phone only reads it, for the *country · region* line on a place and the region filter.
 * `db/regions.ts` applies what a pull delivers, by `updated_at`, and the sign-out wipe clears it with
 * the rest of the catalogue. Tombstoned with `deleted_at` like every synced row.
 */
export const diveRegions = sqliteTable('dive_regions', {
  id: text('id').primaryKey(),
  name: text('name'),
  /** Every country the region spans, in the codes a site's `country` holds; `'[]'` when unrecorded. */
  countries: countriesJson('countries').notNull().default(sql`'[]'`),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
  deletedAt: text('deleted_at'),
});

/**
 * The last copy of a site's researched detail this phone fetched (#91), so a page opened once
 * works offline. **Device-only, and a cache rather than a mirror**: the server's
 * `dive_site_details` has real columns, and `site_details` renders them as one JSON document,
 * which is what is kept here, unparsed. A field a newer server adds is then stored by this build
 * too and shown by the build that knows it; `db/siteDetailsCache.ts` parses at read.
 *
 * It survives sign-out: researched detail is public and belongs to no account.
 */
export const siteDetailsCache = sqliteTable('site_details_cache', {
  siteId: text('site_id').primaryKey(),
  /** The RPC's answer, as JSON text. */
  document: text('document').notNull(),
  /** When this phone fetched it, by this phone's clock — for "last updated", never for sync. */
  fetchedAt: text('fetched_at').notNull(),
});

/**
 * Suggestions waiting to go to the server (#54, strip 5): *Send suggestion* writes one row here and the
 * sync sends it after its push. **Device-only and not one of §7's synced tables** — no clock, no dirty
 * flag, no tombstone: a row is there until the server has it, then it is deleted. `fields` is JSON text
 * of the changed fields only.
 */
export const queuedSuggestions = sqliteTable('queued_suggestions', {
  /** UUIDv7 made at *Send*: the server files by it, so a resend after a lost answer files once. */
  id: text('id').primaryKey(),
  /** `site` or `center` (`PlaceKind`). */
  kind: text('kind').notNull(),
  placeId: text('place_id').notNull(),
  fields: text('fields').notNull(),
  note: text('note'),
  createdAt: text('created_at').notNull(),
});

/**
 * Reports waiting to go to the server (#57): *Send report* writes one row here and the sync sends it
 * after the suggestions. **Device-only and not one of §7's synced tables**, as `queued_suggestions` is:
 * no clock, no dirty flag, no tombstone, and a row is deleted once the server has it. One row per place
 * (`reportQueue.ts` replaces a second report for the same place).
 */
export const queuedReports = sqliteTable('queued_reports', {
  /** UUIDv7 made at *Send*: the server files by it, so a resend after a lost answer files once. */
  id: text('id').primaryKey(),
  /** `site` or `center` (`PlaceKind`). */
  kind: text('kind').notNull(),
  placeId: text('place_id').notNull(),
  /** One of `REPORT_REASONS`; a word this build does not know reads as `other`. */
  reason: text('reason').notNull(),
  note: text('note'),
  createdAt: text('created_at').notNull(),
});

/** Local-only key/value settings: units, locale, hidden field groups, dives_before. */
export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
});

/**
 * Where §7's pull watermark lives (DESIGN.md §6, "Local only": `sync_state`).
 *
 * **One row per watermark, with typed columns, not a second key/value table** (two rows since #28:
 * the account's and a guest's catalogue download's, each read by its own key; a third since #115,
 * keyed `account`, holding whose logbook the phone keeps). `settings` is key/value and
 * §4.1 says of it that "a second key/value path is the defect this table exists to name" —
 * so this is deliberately the other shape. Three reasons it is the right one here. The value
 * is not a diver's preference but protocol state, and mixing the two would put the watermark
 * in reach of anything that clears, exports or resets settings. It has one type and one
 * meaning, so `db/settings.ts`'s whole coercion apparatus — what a stored string is allowed
 * to mean — reduces here to "a non-empty string or nothing". And a misspelled key in a
 * key/value store reads as *never pulled*, which is survivable, while a misspelled key on the
 * WRITE side means a watermark that never advances and a device that re-pulls the world
 * forever; a column cannot be misspelled at runtime.
 *
 * `id` exists only to make each row addressable, and `db/syncState.ts` is the one writer that
 * knows the values — see that module for what a missing or unreadable row must
 * degrade to, which is the same question `db/settings.ts` answers for its own table.
 */
export const syncState = sqliteTable('sync_state', {
  id: text('id').primaryKey(),
  /**
   * **The server's timestamp, never this phone's** (§7.3): the watermark `pull_changes`
   * returned, stored exactly as it was received and handed back to the next pull unread.
   * Nothing here parses it, compares it to a local clock, or invents one.
   */
  lastPulledAt: text('last_pulled_at'),
  /**
   * Where an unfinished download got to (#76): the server's own words, handed back unread to fetch
   * the next page, and null when nothing is under way. `db/syncState.ts` has the rules.
   */
  position: text('position'),
  /**
   * **Whose logbook this phone keeps** (#115): the account's user id, on the row keyed `account`
   * and on no other. Written when an account claims the logbook (`cloud/claim.ts`) and gone with
   * every erase, so a phone with no id here holds a guest's logbook or none.
   */
  userId: text('user_id'),
  /**
   * That account's address as its session reported it, so the account screen can name the account
   * a kept logbook belongs to (#115). Null when the session carried none.
   */
  email: text('email'),
});
