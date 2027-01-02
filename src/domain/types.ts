import type { PlaceKind } from './placePicker';

/**
 * The closed vocabularies a dive form offers as a fixed list of chips, as **values**
 * — and each one's type derived from its own list rather than written beside it.
 *
 * A union and the array of its members are the same fact, and this codebase had them
 * written out twice each: once as the type here, once as a Zod `optionalPicked([...])` in
 * `domain/diveFormSchema.ts`, and once more as an `ENTRY_OPTIONS`-style const in
 * `DiveFormScreen.tsx` — three copies, none tied to the others by anything a compiler
 * checks. Adding `'liveaboard'` to `Entry` bought a save-blocking Zod rejection for a value
 * the domain says is legal, plus a chip the diver never sees to pick it, and nothing
 * anywhere would have failed to build.
 *
 * Deriving rather than asserting is what closes it: `Entry` cannot disagree with
 * `ENTRY_VALUES` because it *is* `ENTRY_VALUES`. (`db/dives.ts`'s `Mutual` and
 * `diveFormSchema.ts`'s `TankFormFieldsMatchTank` assert the same kind of agreement where
 * two shapes genuinely have to exist separately; here only one does.)
 *
 * **The order is the order the chips appear in**, so it is part of what these declare:
 * commonest first for entry and salinity, warmest-to-coldest for suits, best-to-worst for
 * weather and visibility, and under → good → over for the weighting judgement, so its
 * neutral value is not at an end of the row where a diver's thumb lands by accident.
 * That is how a diver reads down a list, rather than alphabetically.
 *
 * **`brackish` is gone from `SALINITY_VALUES`, deliberately and by name** (M1h, §10). The
 * diver's real question is salt or fresh; the estuary case did not earn a third chip. It is
 * recorded here as well as in §10 because it is the one value in this file that was ever
 * *shipped and then removed* — a column already held it — as opposed to never built.
 *
 * **Every member is lowercase words that mean themselves (snake_case when more than one, since 2026-11-17; M1h's rule was one word), and `WEATHER_VALUES` was made to
 * obey that rather than excused from it** (M1h). It shipped from Task 1 holding `partly`,
 * which is half a phrase: a diver means *partly cloudy*, and the chip reading "Partly" beside
 * one reading "Cloudy" only makes sense because of what stands next to it. Two ways out were
 * rejected. A lookup table in `formatWeather` puts the missing word in the *formatter*, which
 * is the per-value map `capitalize`'s own docblock exists to avoid and would leave the stored
 * value still meaning nothing on its own. Storing `'partly cloudy'` — with the space — shapes
 * the vocabulary so that `capitalize` happens to work, which is the tail wagging the dog, and
 * every other member here is a single token. So the SCALE changed instead: the two cloud
 * levels are `cloudy` (some cloud, what `partly` was reaching for) and `overcast` (solid
 * grey). `semidry` is the precedent — a two-word concept compressed into one token rather
 * than spelled out with a separator.
 *
 * `as const` on each, so the arrays are readonly tuples of literals — without it every
 * member widens to `string` and the derived type says nothing at all.
 */
export const ENTRY_VALUES = ['shore', 'boat', 'other'] as const;
export const SALINITY_VALUES = ['salt', 'fresh'] as const;
export const WATER_BODY_VALUES = ['ocean', 'lake', 'river', 'quarry', 'cave', 'pool'] as const;
export const TANK_MATERIAL_VALUES = ['steel', 'alu'] as const;
export const CONFIGURATION_VALUES = ['single', 'twinset', 'sidemount'] as const;
/** What a cylinder is for on a dive. `left`/`right` are the two halves of a sidemount pair. */
export const TANK_ROLE_VALUES = ['back', 'left', 'right', 'stage', 'deco', 'bailout'] as const;
/** Where a cylinder's size came from, when it was not typed: a country's usual rental, or none given. */
export const SIZE_BASIS_VALUES = ['assumed', 'not_specified'] as const;
export const WEATHER_VALUES = ['sunny', 'cloudy', 'overcast', 'rainy', 'windy', 'foggy'] as const;
export const VISIBILITY_VALUES = ['high', 'average', 'low'] as const;
export const SUIT_VALUES = ['none', 'shorty', 'wet', 'semidry', 'dry'] as const;
export const WEIGHTS_FEEL_VALUES = ['under', 'good', 'over'] as const;
/**
 * What a piece of the diver's own gear is (#58): the twelve drawn types, in the order the picker and
 * the gear list read them. Stored as the word, with no enum and no CHECK, so a type this build does
 * not know is kept and drawn and sorted as `other` (§10's store-and-flag).
 */
export const GEAR_TYPE_VALUES = [
  'regulator',
  'bcd',
  'computer',
  'mask',
  'fins',
  'suit',
  'hood',
  'gloves',
  'boots',
  'torch',
  'camera',
  'other',
] as const;
/**
 * What a community site or centre may be in (§5, §6, #54): `active` is the ordinary state,
 * `pending` is a place shared and waiting for review, `private` one kept to its creator,
 * `merged` says an admin has folded it into the row `mergedInto` names, and `hidden` is a
 * bad entry taken out of circulation. **The only vocabulary here no form ever offers** — §5
 * gives `merged` and `hidden` to the admin in Studio — but it is declared the same way as the rest,
 * because it is still a closed list a type is derived from rather than written twice, and
 * because a device now stores it (M2d).
 */
export const CATALOGUE_STATUS_VALUES = ['active', 'merged', 'hidden', 'pending', 'private'] as const;
/**
 * The facts issue #31 gives a site and a centre (§6): what kind of site, who it suits, what a
 * centre offers and which agencies it trains with. A value of more than one word is spelled
 * in snake_case — `open_water`, `sdi_tdi`, `swim_through`, `blue_water` (owner's call,
 * 2026-11-17, §10) — which replaced M1h's one-word rule for those; every one-word value is
 * still valid.
 */
export const SITE_TYPE_VALUES = ['wreck', 'reef', 'wall', 'pinnacle', 'canyon', 'swim_through', 'muck', 'drift', 'blue_water'] as const;
export const SUITABLE_FOR_VALUES = ['open_water', 'advanced', 'experienced', 'technical'] as const;
export const SERVICE_VALUES = ['air', 'nitrox', 'trimix', 'rental', 'courses', 'boat', 'shore', 'repair'] as const;
export const AGENCY_VALUES = ['padi', 'ssi', 'cmas', 'naui', 'sdi_tdi', 'raid', 'gue', 'bsac', 'iantd', 'other'] as const;
/**
 * Research's verdict on a place (#91, §6): `verified` when sources show divers go there, `unclear`
 * when none does or the position cannot be confirmed. Null is *not researched yet*. Written by the
 * research import and the admin only.
 */
export const RESEARCH_VERDICT_VALUES = ['verified', 'unclear'] as const;
/** What research found a place to be beyond a dive site (#91, §6): a grave or memorial, or a place
 * where a source-backed ban forbids diving. Written by the research import and the admin only. */
export const SITE_NOTICE_VALUES = ['sensitive', 'prohibited'] as const;

/**
 * The 0–3 scale `waves`, `current` and `surge` are recorded on — **as chips to offer**, which
 * is a different question from what the column holds, and the difference is the whole reason
 * this constant needs a paragraph.
 *
 * **One list for three fields, because the values are one fact.** The three scales are
 * 0–3 alike; what differs is the *words* — 0 is "Flat" for waves and "None" for current and
 * surge — and words are `format/display.ts`'s (§4.1), not this file's. Three identical
 * `[0, 1, 2, 3]`s here would be three chances to widen one and forget the others.
 *
 * **`ConditionLevel` is not the storage type, and must never become it.** DESIGN.md §10 rules
 * that `Dive['waves']` stays `number | null` rather than a `0|1|2|3` literal union, and the
 * reason is live rather than theoretical: there is no DB CHECK constraint, so M2 sync can
 * deliver a `waves: 7` from a client whose scale is wider, and typing it as impossible would
 * make `db/dives.ts`'s row-to-domain cast a lie. This union is the narrower claim that a chip
 * row can honestly make — *these are the levels this build offers a thumb* — and the two
 * co-exist deliberately, exactly as §4.1's "a deliberate near-duplicate names its siblings"
 * requires. **A reader who "unifies" them by narrowing `Dive` has undone a settled decision;
 * one who widens this to `number` has offered the diver an infinite chip row.**
 *
 * The out-of-scale value that follows from keeping the column wide is not swallowed: it is
 * kept, saved and flagged in words beside the control (`outOfScaleNote`,
 * `domain/diveFormSchema.ts` — a function of the vocabulary and the value, since the sentence
 * has to quote the number; there is no constant of that name, and the earlier
 * `OUT_OF_SCALE_NOTE` written here named nothing that exists), which is the half §10 recorded
 * as still owed until M1h.
 *
 * **The order is the order the chips appear in**, ascending, because these are the one
 * vocabulary in this file with an order that is not an editorial choice: 2 is more than 1.
 * That is also what lets §0.6's marks work — the marks *encode the scale in themselves*, and
 * a mark that accumulates has to accumulate in the direction the row is read.
 */
export const CONDITION_SCALE_VALUES = [0, 1, 2, 3] as const;

export type ConditionLevel = (typeof CONDITION_SCALE_VALUES)[number];

/**
 * The scale a dive's `rating` is offered on — 1–5, its sibling above's other half, and
 * everything that paragraph says about `ConditionLevel` applies here word for word:
 * `Dive['rating']` stays `number | null` (§10), this is only what a thumb is offered, and
 * neither should be turned into the other.
 *
 * Two differences from the condition scales, both deliberate. It **starts at 1**, because
 * there is no zero-star dive — an unrated dive is `null`, "not recorded", which is a
 * different claim from "bad". And it is drawn rather than lettered (§0.6: "`●` and `○` are
 * different sizes in almost every typeface, so a rating rendered from glyphs looks broken"),
 * so unlike every other vocabulary in this file it has no `format/display.ts` labels: what a
 * diver sees is five circles, and what a screen reader hears is composed from the numbers
 * themselves ("Rating: 3 of 5").
 */
export const RATING_VALUES = [1, 2, 3, 4, 5] as const;

export type RatingLevel = (typeof RATING_VALUES)[number];

/**
 * The top of that scale — **derived from the list, never written beside it** (§4.1: "a list
 * that can be computed from another is computed").
 *
 * It is the length only because the levels are 1…n with no gaps, which is what the list above
 * declares; if that ever stopped being true this would have to read the last member instead.
 * Deriving it matters because two things count on it in two files — `RatingDots` draws this
 * many marks, and the form offers this many targets — and "5" typed in either of them is how
 * a row of five ends up over a control offering four.
 */
export const RATING_MAX = RATING_VALUES.length;

export type Entry = (typeof ENTRY_VALUES)[number];
export type Salinity = (typeof SALINITY_VALUES)[number];
export type WaterBody = (typeof WATER_BODY_VALUES)[number];
export type TankMaterial = (typeof TANK_MATERIAL_VALUES)[number];
export type Configuration = (typeof CONFIGURATION_VALUES)[number];
export type TankRole = (typeof TANK_ROLE_VALUES)[number];
export type SizeBasis = (typeof SIZE_BASIS_VALUES)[number];
/**
 * What a dive was (#63): the nine things a site can be, spread so the two lists cannot drift
 * apart, plus the two only a dive can be. A set, `[]` when unrecorded, never null (§6).
 */
export const DIVE_FEATURE_VALUES = [...SITE_TYPE_VALUES, 'night', 'training'] as const;
export type Weather = (typeof WEATHER_VALUES)[number];
export type Visibility = (typeof VISIBILITY_VALUES)[number];
export type Suit = (typeof SUIT_VALUES)[number];
export type WeightsFeel = (typeof WEIGHTS_FEEL_VALUES)[number];
export type GearType = (typeof GEAR_TYPE_VALUES)[number];
export type CatalogueStatus = (typeof CATALOGUE_STATUS_VALUES)[number];
export type SiteType = (typeof SITE_TYPE_VALUES)[number];
export type SuitableFor = (typeof SUITABLE_FOR_VALUES)[number];
export type Service = (typeof SERVICE_VALUES)[number];
export type Agency = (typeof AGENCY_VALUES)[number];
export type ResearchVerdict = (typeof RESEARCH_VERDICT_VALUES)[number];
export type SiteNotice = (typeof SITE_NOTICE_VALUES)[number];
export type DiveFeature = (typeof DIVE_FEATURE_VALUES)[number];

/**
 * The one status under which a catalogue row may be **offered to a diver** — written once,
 * here, because it decides two things that must not disagree: the status a site created on
 * the boat starts in, and the status `db/catalogue.ts`'s reads filter for.
 *
 * M2c's `search_sites` draws the same line on the server ("a pull delivers tombstoned,
 * merged and hidden rows because the device has to be TOLD about them; a search offers
 * something to pick"), and offering a merged duplicate re-creates the duplicate an admin
 * just merged away.
 */
export const ACTIVE_CATALOGUE_STATUS: CatalogueStatus = 'active';

/** #54: a place its creator shared and an admin has not yet checked — only its creator sees it. */
export const PENDING_CATALOGUE_STATUS: CatalogueStatus = 'pending';

/** #54: a place its creator keeps to themselves (a guest's, or one they chose not to share). */
export const PRIVATE_CATALOGUE_STATUS: CatalogueStatus = 'private';

/**
 * The one status that says **this row is another row** — §5's "an admin setting `status` to
 * `merged` with `merged_into` pointing at the survivor".
 *
 * Beside `ACTIVE_CATALOGUE_STATUS` because it decides one thing that must not be decided
 * twice: which of the five statuses `domain/merges.ts` follows. `hidden` is one it
 * is deliberately **not** followed — a hidden row is a bad entry taken out of circulation, not
 * a claim to be somewhere else, and §6 gives `merged_into` its meaning only alongside this
 * word. A hidden row that arrives carrying a stray `merged_into` (the server is not this
 * repository's) must therefore move nobody's dive.
 */
export const MERGED_CATALOGUE_STATUS: CatalogueStatus = 'merged';

/**
 * How many cylinders each rig is, and **the one place that says so** (§4.1).
 *
 * A `Record` keyed by `Configuration` rather than a `switch` or a lookup written where it is
 * needed: TypeScript requires every member, so a fourth rig added to `CONFIGURATION_VALUES`
 * above is a compile error here until somebody states how many cylinders it means. That is
 * §4.1's "derive, or tie at compile time" — and this is precisely the kind of list that
 * would otherwise be written a second time inside `derived.ts`'s gas arithmetic and then
 * disagree with the chips.
 *
 * Twinset and sidemount are both two, and that is not a reason to merge them: §10 settles
 * that they are different rigs recording different facts, and only the *count* they imply
 * coincides.
 */
const CYLINDERS_PER_CONFIGURATION: Record<Configuration, number> = {
  single: 1,
  twinset: 2,
  sidemount: 2,
};

/**
 * How many cylinders a rig is, or `null` when the rig was never recorded.
 *
 * **This is the replacement for `Tank.count`, which M1h removed** (§10: "material and
 * configuration are two facts, and `count` is derived from the second"). Nobody types a
 * count any more, because the configuration says it — so the count has to be *derived*
 * from the configuration in exactly one place, and this is it. `derived.ts`'s
 * `gasUsedLitres` is the caller; it must never re-state `twinset === 2` itself.
 *
 * **`null` in means `null` out, and that is the load-bearing half.** A cylinder whose rig
 * was never recorded is one whose count is *unknown*, and `derived.ts` classifies unknown
 * as `absent` — a bucket that is deliberately distinct from a known `1`, even though the
 * gas arithmetic then falls back to one cylinder (see `gasUsedLitres`, which states why
 * count is the one field where absent does not skip the cylinder). Returning `1` here
 * instead would collapse "we do not know this rig" into "we know it is a single", and the
 * whole absent-vs-contradictory policy in that file is built on those staying apart.
 *
 * A value outside the vocabulary — an M2 sync row from a client whose `Configuration` has a
 * member this build has never heard of — is unknown for the same reason and comes back
 * `null`, not a guess. The `?? null` is what makes that true at runtime: the parameter's
 * type is a label on what this client can produce, not a guarantee about what the network
 * delivers, exactly as `db/dives.ts`'s `toDive` already assumes for every other field.
 */
export function cylinderCount(configuration: Configuration | null): number | null {
  if (configuration === null) return null;
  return CYLINDERS_PER_CONFIGURATION[configuration] ?? null;
}

/**
 * One cylinder. Stored as an entry in the dive row's `tanks` JSON array, first
 * entry = the main cylinder. Every field is nullable: a diver may know the size
 * and pressures but not the working pressure, or nothing but the gas mix.
 */
export interface Tank {
  /** What the cylinder is for; null when never said. A token this build does not know is kept. */
  role: TankRole | null;
  material: TankMaterial | null;
  /**
   * The rig: one cylinder, a twinset, or sidemount. **This replaced `count`** (§10) — a
   * cylinder is steel or alu and a rig is single, twinset or sidemount, which are two facts
   * that were bundled into one; and nobody types a count any more, because the
   * configuration says it. `cylinderCount` above is the one place that converts.
   */
  configuration: Configuration | null;
  /** Water capacity in litres. */
  sizeL: number | null;
  workingBar: number | null;
  /** 21 is air. */
  o2Pct: number | null;
  hePct: number | null;
  startBar: number | null;
  endBar: number | null;
  /** Set when `sizeL` was filled in by the app rather than typed (see `domain/cylinders.ts`). */
  sizeBasis: SizeBasis | null;
}

/**
 * A dive as the app sees it. Mirrors the `dives` table; SI units throughout.
 * Everything is nullable except id and date — see DESIGN.md §6.
 *
 * `tanks`, `gear` and `features` are the further exceptions, and deliberately so:
 * an empty array already means "nothing recorded", so a nullable field would
 * add a second way to say the same thing and force every reader to handle
 * both. §6 states that rule for `tanks`; the other two are the same shape of
 * value and inherit it word for word.
 *
 * Note what is absent: no dive number, no used pressure, no RMV, no MOD, no
 * time out, no surface interval. Those six are computed from this data, never
 * stored — the same six DESIGN.md §6 lists under "Computed in the app".
 */
export interface Dive {
  id: string;
  /** ISO date, `YYYY-MM-DD`. Local calendar date of the dive, not a timestamp. */
  date: string;
  /** Local wall-clock `HH:MM`, or null when unknown. */
  timeIn: string | null;
  /**
   * Hand-assigned order for same-day dives with no recorded time, set by the
   * diver. A tie-break within one date only — never read on its own. See
   * DESIGN.md §2.5 and `diveNumber.ts`.
   */
  manualOrder: number | null;
  durationMin: number | null;
  title: string | null;
  notes: string | null;
  rating: number | null;

  siteId: string | null;
  siteName: string | null;
  centerId: string | null;
  centerName: string | null;
  entry: Entry | null;
  salinity: Salinity | null;
  waterBody: WaterBody | null;
  // No position of its own since #39: a dive's place is its site, which carries the position.

  maxDepthM: number | null;
  avgDepthM: number | null;
  waterTempC: number | null;
  airTempC: number | null;
  /**
   * The visibility a diver actually judges — high, average or low — and the primary of the
   * two (§10). `visibilityM` beside it is the optional refinement for divers who estimate a
   * distance.
   *
   * **These are two encodings of one subject and that is intended.** §4.1's instinct is to
   * unify look-alikes, and a later reader who unifies these deletes the half that carries
   * the meaning: nobody measures visibility, so the scale is the fact and the metres are the
   * embellishment. The same pairing exists one cluster down for `weightsKg`/`weightsFeel`,
   * where it is sharper still — `6 kg` means nothing on its own, and "6 kg, and I was over"
   * is what a diver uses to dial in the next dive.
   */
  visibility: Visibility | null;
  visibilityM: number | null;
  waves: number | null;
  current: number | null;
  surge: number | null;
  weather: Weather | null;

  tanks: Tank[];

  suit: Suit | null;
  /**
   * Millimetres, and a **number rather than a token** (§10): a list offering 3 mm and 7 mm
   * makes a 5 mm suit unsayable, and a diver forced to pick the nearest wrong value is the
   * failure §1 exists to prevent.
   */
  suitThicknessMm: number | null;
  /**
   * The diver's own gear this dive took (#58): the ids of their `GearItem`s, a JSON list held on
   * the row the way `tanks` is (§10: data that belongs to one dive, never queried on its own, so
   * no join table). It replaced M1h's accessory words (hood, gloves, boots, torch, camera), whose
   * values were dropped rather than converted (the owner's call).
   *
   * Never null, for the reason `tanks` is never null: an empty array already means "no gear
   * recorded".
   *
   * **Members are not checked, and that is the rule every reader and writer follows** (#65): a
   * member may be a number, a blank, an id this device has never seen or a deleted item's.
   * Readers resolve the list against the live items and skip the rest (`resolveGear`,
   * domain/gear.ts); writers keep every member, so another device's data survives a save here.
   * `string[]` is the label on what this client writes, not a guarantee about what it reads.
   */
  gear: string[];
  /** What this dive was (#63) — never null, `[]` when unrecorded, as `gear`. */
  features: DiveFeature[];
  weightsKg: number | null;
  /** Under, good or over — see `visibility` above for why a judgement sits beside a number. */
  weightsFeel: WeightsFeel | null;
  buddy: string | null;
  guide: string | null;
  /** The course this dive belonged to (#63), free text. */
  course: string | null;

  importSource: string | null;
  importId: string | null;
  importDevice: string | null;

  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  /**
   * Whether this row is still waiting to go up (§7.1: "rows flagged dirty go up"). Storage
   * bookkeeping, like the three timestamps above it, and it is on the domain type for the
   * same reason they are: `db/dives.ts`'s `Mutual` asserts that the row and this interface
   * describe the same shape, and an exception carved out of that assertion for one column is
   * a hole in the check that has already caught real drift.
   *
   * **Nothing may set it as a field.** It is in `db/dives.ts`'s `IMMUTABLE_FIELDS`, so a
   * patch naming it does not compile and a cast past that is stripped — the flag moves only
   * as a consequence of a write, never as the subject of one.
   *
   * §7's push payload must not carry it: `push_changes` raises on a key the server has no
   * column for, deliberately (`sync_reject_unknown_keys`). That failure is loud, which is the
   * right direction, and it is M2e's to avoid.
   */
  dirty: boolean;
}

/**
 * One card in the diver's certification wallet (DESIGN.md §3, §6). Mirrors the
 * `certifications` table, which mirrors the Postgres one.
 *
 * **Every field nullable but the yes-or-no `neverExpires` (#144), which is false when nothing was
 * said** — unlike a dive, which keeps its `date`. §6 says so, and the reason
 * is what a wallet is for: a diver transcribing a plastic card may have the agency and the
 * course and no number, or a number and no dates, and there is no one field the others are
 * meaningless without. What a card may not be is *entirely* empty, and that is a rule about a
 * save rather than about the shape — `domain/certifications.ts` owns it.
 *
 * **`agency` and `course` are free text.** §6's `PADI·SSI·CMAS·…` names three of dozens, and
 * a course name is a marketing string that changes with each agency's syllabus; there is no
 * closed list here for this file to own (see `certifications` in db/schema.ts for the whole
 * argument, including why §10's store-and-flag ruling argues *against* a vocabulary here
 * rather than for one).
 *
 * **`issuedOn` and `expiresOn` are `YYYY-MM-DD` calendar dates**, never timestamps — the
 * strings `domain/datetime.ts` owns (§4.1). Most cards never expire; §6 names the two kinds
 * that do, "(O₂, first aid)". A null `expiresOn` is no date entered, nothing more: a card that does
 * not expire says so in `neverExpires` (#144).
 */
export interface Certification {
  id: string;
  agency: string | null;
  course: string | null;
  cardNumber: string | null;
  issuedOn: string | null;
  expiresOn: string | null;
  /** *Doesn't expire* (#144): a value the diver set, never true beside an `expiresOn`. */
  neverExpires: boolean;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  /** Waiting to go up (§7.1) — see `Dive['dirty']` for what it is and what may move it. */
  dirty: boolean;
}

/**
 * One piece of the diver's own gear (#58). Every field a diver fills in is nullable, as a
 * certification's are: the editor refuses an item with neither a name nor a type, the store does not.
 * `type` is a plain string because another build may have written a word this one does not know.
 */
export interface GearItem {
  id: string;
  name: string | null;
  type: string | null;
  /** When the diver stopped using it: still counted and shown on dives that hold it, no longer offered. */
  retiredAt: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  /** Waiting to go up (§7.1) — see `Dive['dirty']`. */
  dirty: boolean;
}

/**
 * A diver's own values for one public site or centre (#55): only the fields they changed, by the
 * server's wire names (`domain/suggestion.ts`; the position is `latitude` + `longitude`), and
 * `waiting`, `{ wire field: suggestion id }`, the server's word on which of them wait for
 * approval. The row's `dirty`/stamps stay in `db/`.
 */
export interface OwnVersion {
  readonly id: string;
  readonly kind: PlaceKind;
  readonly fields: Readonly<Record<string, unknown>>;
  readonly waiting: Readonly<Record<string, string>>;
}

/**
 * A community dive site as the device holds it — the on-device copy §2.3's offline
 * autocomplete reads and §5 promises syncs to every device.
 *
 * Mirrors the `dive_sites` table, which mirrors the Postgres one with a single documented
 * difference: the server's PostGIS `location` is this pair of nullable coordinates (§6) — the shape
 * a dive's own GPS point had until #39 took it off the dive. Everything is nullable except the id,
 * the status and the two stamps — **including `name`**, because the server's column is, and §1's "a
 * save is never blocked" reaches the catalogue through `push_changes` in one transaction.
 *
 * `status` and `mergedInto` are the admin's (§5), never this device's: `push_changes`
 * refuses both from a client, so a locally created site is `active` and stays that way until
 * a pull says otherwise.
 */
export interface DiveSite {
  id: string;
  name: string | null;
  country: string | null;
  latitude: number | null;
  longitude: number | null;
  salinity: Salinity | null;
  waterBody: WaterBody | null;
  /** Every way in the site offers (§6) — a set, `[]` when unrecorded, where a dive's `entry` is the
   * one way it used. */
  entry: Entry[];
  /** The site's own depth (§6), not any one dive's. */
  maxDepthM: number | null;
  /** How high the site lies above sea level, in metres (§6) — negative below it. Not a depth. */
  altitudeM: number | null;
  /** Issue #31's facts (§6): token sets are `[]` when unrecorded, never null, as a dive's `features`. */
  siteTypes: SiteType[];
  suitableFor: SuitableFor | null;
  /** Other names the place goes by — *Stone Gate* for *Kamena vrata*. */
  altNames: string[];
  /** Public, multi-line — everyone can read it. */
  description: string | null;
  wreckName: string | null;
  wreckSunkYear: number | null;
  /** The place's dive region from the curated list (#91) — a `DiveRegion`'s id. Research's and the
   * admin's, never this device's: `push_changes` leaves it alone. */
  regionId: string | null;
  /** The shallowest depth of the site, pairing with `maxDepthM` (#91). A fact a diver types too. */
  minDepthM: number | null;
  /** Research's verdict (#91); null is not researched yet. The import's and the admin's. */
  research: ResearchVerdict | null;
  /** Sensitive or prohibited (#91); the sentence behind it is in the site's researched detail. */
  notice: SiteNotice | null;
  /** Where an imported place came from (#93): `osm`, or null for a diver's own. The import's, never this device's. */
  source: string | null;
  /**
   * The place's own pictures (#267) in the order to show them, `[]` when it has none. The server's, never
   * this device's, and unchecked: `sitePicture` (domain/sitePictures.ts) is the one reader.
   */
  pictures: unknown[];
  /** #54: when an admin turned the place down, and the words they gave. They reach only the creator,
   * since approval clears both. This device never writes either (`SERVER_AUTHORED`); the time goes
   * back up with the row as the rejection this phone has seen, which a share of a rejected place
   * needs (DESIGN.md §10). */
  rejectedAt: string | null;
  rejectionNote: string | null;
  /** The diver who contributed it — null once they delete their account (§5). */
  createdBy: string | null;
  status: CatalogueStatus;
  mergedInto: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  /** Waiting to go up (§7.1) — see `Dive['dirty']`. True only for a site this device created. */
  dirty: boolean;
}

/**
 * One dive region from the curated list every phone pulls (#91, §6): *Bali*, *Red Sea*. `name` is
 * English, as researched text is; `countries` are the codes a site's `country` holds, every one the
 * region spans. No phone writes a region, so there is no dirty flag here.
 */
export interface DiveRegion {
  id: string;
  name: string | null;
  countries: string[];
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

/**
 * A community dive centre as the device holds it — `DiveSite`'s sibling in every respect
 * (§5 covers "a site or center" in one sentence), differing only in the facts a centre has:
 * a `website` and #31's address, contacts, services and agencies instead of the salinity/water
 * body/entry/depth a site prefills a dive with.
 */
export interface DiveCenter {
  id: string;
  name: string | null;
  country: string | null;
  latitude: number | null;
  longitude: number | null;
  website: string | null;
  /** Issue #31's facts (§6): one free-text line each, and two token sets that are `[]` when unrecorded. */
  address: string | null;
  phone: string | null;
  email: string | null;
  openingHours: string | null;
  services: Service[];
  agencies: Agency[];
  /**
   * The ids of the sites the centre goes to (#196), from its own website or an admin's word — never null,
   * `[]` when none is known, in no order a reader should show. The server's, never this device's.
   * **Whoever reads it skips an id this device does not hold, and a site that is hidden, merged or
   * deleted**: the list keeps those, so that hiding one site does not change every centre that goes there.
   */
  siteIds: string[];
  /** Public, multi-line — everyone can read it. */
  description: string | null;
  /** Where an imported place came from (#93): `osm`, or null for a diver's own. The import's, never this device's. */
  source: string | null;
  /** #54: as the site's `rejectedAt`. */
  rejectedAt: string | null;
  rejectionNote: string | null;
  createdBy: string | null;
  status: CatalogueStatus;
  mergedInto: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  dirty: boolean;
}
