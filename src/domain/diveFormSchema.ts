import { z } from 'zod';
import {
  displayValueFor,
  diveFieldQuantity,
  storedValueFor,
  tankFieldQuantity,
  type Quantity,
  type UnitSystem,
} from '../format/units';
import { t } from '../i18n';
import {
  blankBackGas,
  cylinderName,
  isBackGas,
  namedCylinder,
  withBackGas,
  withoutAssumedSize,
} from './cylinders';
import { isCalendarDate } from './datetime';
import {
  CONFIGURATION_VALUES,
  ENTRY_VALUES,
  SALINITY_VALUES,
  SIZE_BASIS_VALUES,
  SUIT_VALUES,
  TANK_MATERIAL_VALUES,
  TANK_ROLE_VALUES,
  VISIBILITY_VALUES,
  WATER_BODY_VALUES,
  WEATHER_VALUES,
  WEIGHTS_FEEL_VALUES,
  type Dive,
  type DiveSite,
  type DiveStatus,
  type DiveFeature,
  type Tank,
} from './types';
import { wordsOf } from './words';

/**
 * A comma read as the decimal point it is on this form.
 *
 * **This is deliberately not a locale-aware parser, and must not become one.**
 * A locale parser has to decide whether `1,234` is one thousand two hundred
 * and thirty-four or one point two three four, and it decides it from a
 * locale tag that has nothing to do with which key the diver actually
 * pressed. Here the question does not arise: no value this form takes needs a
 * thousands separator, and no keyboard it offers can even produce one.
 * `decimal-pad` and `number-pad` (`FormField.tsx`) have no grouping key at
 * all, so a comma reaching this function came from the decimal key on a
 * Czech, German or French device and can only have meant a decimal point.
 *
 * The magnitudes back that up rather than carrying it. Every figure this form
 * takes is under a thousand in the SI unit DESIGN.md §6 stores — depth,
 * duration, visibility, temperatures, pressures, cylinder size, count, gas
 * percentages, weights, rating and the 0-3 scales, with latitude and longitude
 * bounded by ±180 — **with one exception since §3's unit setting landed: a
 * cylinder pressure typed in psi is in the thousands** (a 232 bar cylinder is
 * 3365 psi). That does not weaken the rule, because the keyboard argument
 * above never depended on the size of the number; it is recorded here because
 * this docblock used to claim "far below 1000" of every field without
 * exception, and that sentence is no longer true.
 *
 * Applied to every comma, not just the first, purely so the failure is
 * consistent: `'1,2,3'` names no number either way and comes back `NaN`,
 * which the transform below maps to `null`.
 */
function normaliseDecimalSeparator(value: string): string {
  return value.replace(/,/g, '.');
}

/**
 * The coercion contract (DESIGN.md §10, derived.ts's COERCION CONTRACT block).
 *
 * An empty numeric field must reach the domain as null — never 0. `derived.ts`
 * treats 0 as *contradictory* data for sizeL and voids the whole
 * dive's gas figure, where absent data merely skips that cylinder. A bare
 * `z.coerce.number()` would do exactly the wrong thing, because
 * `Number('') === 0`.
 *
 * This is the one helper every optional numeric field in this schema goes
 * through — depths, duration, temperatures, visibility, weights, suit
 * thickness, pressures, cylinder size, gas percentages — so the rule exists
 * in exactly one
 * place. It also has to accept an already-numeric input, not just a string:
 * carry-over prefill (`carryOverFrom`, M1d task 3) hands the form a real
 * number as a default value, and react-hook-form only turns it into a string
 * once the diver's `TextInput` re-renders it — so this schema is what both
 * `DiveFormValues` (the parsed output type) and the raw, pre-parse form state
 * are built from.
 *
 * `.default(null)`, not `.optional()`: Zod only treats a key as safe to omit
 * from the input when the field schema is itself declared optional/defaulted
 * — a union that merely accepts `undefined` as one of its members is not
 * enough, so a form object that never mentions `maxDepthM` at all would
 * otherwise fail with "expected nonoptional, received undefined" before this
 * transform ever ran. `.optional()` alone would fix that parse failure but
 * make a genuinely absent field disappear from the output object entirely
 * (an absent key, not a key holding `null`), which breaks the one contract
 * this whole file exists for. `.default(null)` is the one spelling that
 * makes an absent key and a present-but-empty one produce the identical
 * `null` this file's callers can rely on.
 *
 * **A comma is a decimal point here** (`normaliseDecimalSeparator` below), and
 * that is the second half of the same contract: the contract promised "never
 * `0`", and honoured it by mapping `Number('18,4')`'s `NaN` to `null` — which
 * is the correct reading of "this is not a number" and the wrong reading of
 * what the diver did. Every numeric field on this form uses the `decimal-pad`
 * keyboard, and on a Czech, German or French device that keypad's separator
 * key types `,`. Ponor ships `cs` and its first diver is Czech, so `18,4` in
 * Max depth is the ordinary spelling, not an edge case — and it silently
 * saved nothing on entry, while on the edit path it emitted
 * `patch.maxDepthM = null` and **cleared a depth that was already there**.
 */
const optionalNumber = z
  .union([z.string(), z.number(), z.null(), z.undefined()])
  .transform(toFormNumber)
  .default(null);

/**
 * **The whole of the rule above, as a function anything can call** — `optionalNumber`'s
 * transform is this and nothing else.
 *
 * It was inlined in that transform until M1h, when a second reader appeared: the form's
 * numeric *scales* (`rating`, `waves`, `current`, `surge`) became chip rows, and a chip row
 * has to answer two questions about its raw field value before any save happens — which chip
 * is selected, and whether the value is one of the offered levels at all
 * (`outOfScaleNote` below). Both are the same reading of the same value that Zod does at the
 * write boundary, and a second copy of it is the drift §4.1 exists to stop: the copy that
 * forgot `normaliseDecimalSeparator` would light up no chip for a `2` a Czech keypad had
 * written as `2,0`, on a form whose save handled it perfectly.
 *
 * So the contract is stated once. Empty, blank and unparseable all mean **absent** — `null`,
 * never `0`, which is the promise `optionalNumber`'s own docblock above is about — and a
 * comma is a decimal point.
 *
 * `unknown` in, because react-hook-form's raw field value is whatever was last written there:
 * a string from a text field, a number from the dive that seeded the form, `null` from a
 * blank one.
 */
export function toFormNumber(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  const trimmed = String(raw).trim();
  if (trimmed === '') return null;
  const parsed = Number(normaliseDecimalSeparator(trimmed));
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * The coercion contract read from the other end: what a stored or seeded value looks like in
 * a field the diver types into. Always a string, because `FormField`'s `value` is one —
 * that component's own docblock states why ("this component never has to hold or format a
 * `number | null` itself") and leaves the bridge to whoever wires it up.
 *
 * **Here, because more than one screen wires it up.** The dive form's `Controller` render props
 * and the other editors both bridge a nullable form value to that string, and a
 * second copy is free to disagree — `String(null)` is the text `"null"`, which is what a
 * field would then show a diver in place of an empty box. It sits beside `optionalNumber`
 * and `optionalText` above deliberately: those two turn `''` back into `null` at the write
 * boundary, so this is the same rule's other direction and the pair has to stay honest.
 *
 * `unknown` rather than a narrower type: react-hook-form's `field.value` is typed by path
 * and raw `TankFormInput` fields may already be strings — both arrive here, and neither
 * needs a cast to do so.
 */
export function toInputString(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value);
}

/*
 * `wholeNumber` — everything `optionalNumber` did, then rounded — lived here until M1h, and
 * it existed for exactly one field: the cylinder `count`, where a fractional value was
 * *contradictory* in `derived.ts`'s sense and voided the whole dive's gas figure. §10
 * replaced `count` with `configuration`, a tap on a closed list that no keypad can produce a
 * fraction of, so the helper had no callers left and is gone rather than kept for the next
 * numeric field that might want it — an unused coercion is one more rule a reader has to
 * decide whether to apply.
 */

/**
 * Free text (title, notes, names, ids). Blank or whitespace-only becomes
 * null, matching the numeric rule's "empty means absent, not a value" —
 * everything else passes through untouched, including its own surrounding
 * whitespace, since this is text a diver is actively typing, not a number
 * this file has any business reformatting. `.default(null)` for the same
 * reason as `optionalNumber` above: a key this form never mentions must
 * still parse, and must still come out as `null`, not a missing key.
 */
const optionalText = z
  .union([z.string(), z.null(), z.undefined()])
  .transform((raw) => {
    if (raw === null || raw === undefined) return null;
    return raw.trim() === '' ? null : raw;
  })
  .default(null);

/**
 * What a diver reads next to a fixed-choice field holding a value this client has never
 * heard of.
 *
 * **It is a note, not a refusal** (DESIGN.md §10, settled after M1d): "a value outside the
 * expected range is saved and can be flagged; it is not refused", and §1 binds the form as
 * hard as it binds the database. Such a value used to be rejected, which
 * `handleSubmit` turns into a refusal to call `onValid` for the WHOLE form — so a diver who
 * opened a dive to fix a typo in its notes found a Save button that did nothing, over a
 * value they never entered and cannot see. A row written by a newer client, arriving through
 * M2 sync and then through carry-over, is the live source.
 *
 * It says three things: where the value came from, that it is kept, and what to do about
 * it. "Kept" is the half that makes the note honest rather than alarming — nothing is
 * dropped and nothing is silently rewritten.
 *
 * A second constant, `UNKNOWN_BOOLEAN_NOTE`, said the same for a yes/no field. M1h replaced
 * `hood`/`gloves`/`boots` — the only three booleans a dive ever had — with a token set, so it
 * went with them rather than waiting for a boolean field that may never exist.
 */
export function unknownOptionMessage(): string {
  return t('form.unknownOption');
}

/**
 * The note for one fixed-choice field's current value, or `undefined` when there is nothing
 * to say — which is every value this form's own chips can produce, plus "nothing picked".
 *
 * A plain function rather than a Zod issue, and that is the whole point: Zod has one verdict
 * per value and it is accept-or-reject, while §10 asks for a third answer — accepted, kept,
 * and flagged. The schema does the accepting; this does the flagging; `DiveFormScreen`'s
 * `FieldNote` shows it in the same place a blocking message would have appeared.
 */
export function unknownOptionNote<T extends string | number>(options: readonly T[], value: unknown): string | undefined {
  if (value === null || value === undefined || value === '') return undefined;
  return (options as readonly unknown[]).includes(value) ? undefined : unknownOptionMessage();
}

/**
 * What a diver reads next to a **numeric scale** — `rating`, `waves`, `current`, `surge` —
 * holding a number none of its chips offers.
 *
 * **A sibling of `unknownOptionMessage` above, not a second copy of it**, and §4.1's rule for
 * deliberate near-duplicates is to say here which question each answers. That one is for a
 * closed *vocabulary* (`entry`, `suit`, a cylinder material): those values were never
 * typeable, so a value outside the list can only have been written by another client, and the
 * note is free to say so. **These four fields are the only ones in the app where the diver
 * could have typed the bad value themselves** — until M1h they were `decimal-pad` text boxes
 * with a `0-3` placeholder and nothing stopping a `9` — so reusing that sentence here would
 * blame a future version of Ponor for the owner's own keypad, on his own dive, in his own
 * logbook.
 *
 * So this one **attributes nothing**. It states what is stored, that no chip matches it, and
 * that it is kept. Where the number came from is exactly what the app does not know, and a
 * note that guesses is worse than a note that does not: a diver who reads "this came from a
 * newer version" and knows it did not now distrusts every other thing the screen tells them.
 *
 * **It shows the value**, which is the half that makes this worth building at all. Before
 * M1h these fields were text boxes, so a stored `9` was simply *visible* — the diver could
 * read it and retype it. Chips cannot show a 9: no chip matches, so the row renders as though
 * nothing were recorded, and the value is invisible while remaining perfectly saved. Flagging
 * it without quoting it would replace one invisibility with another, so the number itself is
 * in the sentence.
 *
 * §1 binds both halves: the value is **not refused** (nothing here reaches Zod's verdict, and
 * `optionalNumber` accepts any finite number) and it is **not silently rewritten** (nothing
 * clamps the stored value; `filledDotCount` clamps only how many dots are drawn). Tapping any
 * chip replaces it, which is the diver's own decision and the only thing that changes it.
 *
 * This is what DESIGN.md §10 recorded as **still owed** — "`rating`, `waves`, `current` and
 * `surge` are bare `optionalNumber` … nothing is *refused* — §1 holds — but nothing is
 * flagged either" — open since M1d and closed here.
 */
export function outOfScaleNote(options: readonly number[], value: unknown): string | undefined {
  // `toFormNumber` above, not a reading of its own: a `'2'` typed before these fields became
  // chips, and a `2,0` from a Czech keypad, are both the level-2 chip and neither is out of
  // scale. It is also what makes "nothing recorded" quiet here — it reads blank, empty and
  // unparseable alike as `null`, so an untouched field says nothing. A local `Number(...)`
  // would get that last case wrong in a way worth naming, because it is the bug this line
  // avoids rather than a hypothetical: `Number('')` is `0`, not `NaN`, so a field holding
  // whitespace would coerce to a perfectly finite zero — which `rating`'s 1–5 does not
  // contain — and an untouched Rating row would have announced "0 is not one of these
  // options" over a value the diver never entered.
  const parsed = toFormNumber(value);
  if (parsed === null) return undefined;
  if (options.includes(parsed)) return undefined;
  return t('form.outOfScale', { value: parsed });
}

/**
 * Which of the two notes a fixed-choice field's vocabulary gets — **and the one place that
 * decides**, rather than each of the form's eleven chip rows naming its own.
 *
 * The dispatch is on what the vocabulary *is*, which is the same thing the two notes differ
 * about: a **numeric** vocabulary is an ordered scale whose out-of-range values the diver
 * could once have typed (`outOfScaleNote` — states the value, attributes nothing), and a
 * **string** vocabulary is a closed list nobody could ever type into, so a foreign member can
 * only have been written by another client (`unknownOptionMessage` — free to say so).
 *
 * Asking the options rather than asking the call site is deliberate. The alternative is a
 * prop on `ControlledOptionField` naming the note, which is eleven independent chances to
 * pick the wrong one — the same per-call-site hazard `DiveFormScreen.test.tsx`'s write sweep
 * exists for, where a chip row wired to the wrong `name` saves the wrong column. Here the
 * vocabulary already knows the answer and cannot be handed the wrong one.
 */
export function optionNote<T extends string | number>(options: readonly T[], value: unknown): string | undefined {
  const numeric = options.length > 0 && options.every((option) => typeof option === 'number');
  return numeric ? outOfScaleNote(options as readonly number[], value) : unknownOptionNote(options, value);
}

/**
 * The **list** fields — #63's `features` (a set of words) and #58's `gear` (the ids of the
 * diver's own items).
 *
 * `[]` is the value for "nothing recorded", never `null`: §6 makes this column NOT NULL for
 * the reason it makes `tanks` NOT NULL, and an empty array already says it. So anything that
 * is not an array at all — `null`, `undefined`, a string, an object from a malformed sync
 * payload — becomes `[]` rather than being refused. That is the same degradation
 * `schema.ts`'s `jsonArray` decoder applies one layer down, and for the same reason: a
 * value this client cannot read must cost the field, never the save (§1) and never the
 * screen.
 *
 * **Members are NOT checked, deliberately** — not against a vocabulary, and for `gear` not even
 * for being strings. A `z.enum` inside the array would reject a token written by a newer
 * client, and a rejected field makes `handleSubmit` decline to call `onValid` for the WHOLE
 * form — §10's "kept, not refused" exists because that shipped once as a Save button that did
 * nothing. So an unrecognised member survives the round trip, a number or a blank in `gear`
 * included: readers skip what they cannot resolve and writers keep every member (#65's rule,
 * `domain/gear.ts`). The cast is the one `db/dives.ts`'s `toDive` already makes, for the same
 * "the type is a label on what this client can produce" reason.
 *
 * The array is **copied**, not passed through, so nothing downstream can mutate the value a
 * caller still holds — and so a `Object.is` comparison in `toDivePatch` can never
 * accidentally succeed by aliasing rather than by the sets actually matching. `sameTokenSet`
 * below is what compares them honestly.
 */
function tokenSet<T extends string>() {
  return z
    .unknown()
    .transform((raw) => (Array.isArray(raw) ? ([...raw] as T[]) : []))
    .default([]);
}

/**
 * A picker-backed field restricted to a fixed option set (entry, salinity,
 * water body, suit, cylinder material). `''` is accepted alongside
 * null/undefined as "nothing picked" — some native picker controls report an
 * empty string rather than either of those — and all three collapse to null
 * so a never-touched picker looks the same as a numeric field left blank.
 *
 * **A value outside the list is kept, not refused** (§1, §10 — see `unknownOptionMessage`
 * above). It is still never something a diver could type: these are taps on a fixed list.
 * But rejecting one made `handleSubmit` refuse to call `onValid` for the whole form, so an
 * `entry` written by a newer client — delivered by M2 sync, and carried into a fresh dive by
 * carry-over — turned Save into a dead button on a dive the diver had opened to change
 * something else entirely. It passes through exactly as it arrived, and
 * `unknownOptionNote` flags it beside the chips.
 *
 * `values` is still read, and still matters: it is what makes a KNOWN value parse as the
 * union's own enum member rather than as a bare string, and it is what
 * `unknownOptionNote` compares against. The cast on the way out is the one `db/dives.ts`'s
 * `toDive` already makes for the same reason — the domain type says what this client can
 * produce, not what the network delivers.
 *
 * **Every caller passes one of `domain/types.ts`'s own `*_VALUES` arrays**, never a
 * literal list written out here. Those arrays are what the matching union types are
 * derived FROM, so a member added to `Entry` reaches this schema and the form's chips
 * by construction. Same rule `TankFormFieldsMatchTank` and `StatusFormValuesMatchDive` below
 * enforce for the two shapes that genuinely do have to exist twice.
 */
function optionalPicked<T extends string>(values: readonly T[]) {
  const literal = values as [T, ...T[]];
  return z
    .union([z.enum(literal), z.literal(''), z.null(), z.undefined(), z.unknown()])
    .transform((raw) => (raw === null || raw === undefined || raw === '' ? null : (raw as T)))
    .default(null);
}

/**
 * Logged or planned (DESIGN.md §2.4) — the two-state control the form carries in its
 * header row, and deliberately **not** part of §2.2's core strip (date, site, centre,
 * max depth, duration): a dive's status is not one of its measurements.
 *
 * A field of this schema rather than a piece of screen state, and that is the whole
 * mechanism: `toDivePatch` below diffs it exactly as it diffs every other field, so the
 * patch names `status` precisely when the value the diver is looking at differs from the
 * one the dive is stored with, and never otherwise. Editing a planned dive's site name
 * therefore leaves it planned, while flipping the control to Logged *is* completing it —
 * one control doing both jobs, with no second rule anywhere else deciding what an edit
 * means. (There was one, keyed on the stored status inside `DiveFormScreen`, and it
 * silently logged any planned dive whose typo a diver came back to fix.)
 *
 * `'logged'` is the default and the only default: §2.4 plans are the exception, so a form
 * that never mentions status is logging a dive. null and undefined collapse to it for the
 * same "an absent key and a present-but-empty one must mean the same thing" reason
 * `optionalNumber` above gives — except that the shared meaning here is `'logged'` rather
 * than `null`, because `status` is one of the three columns DESIGN.md §6 makes
 * non-nullable. A value outside the two is still refused, exactly as `optionalPicked`
 * refuses one and for the same reason: these are taps on a two-state control, never
 * something a diver could type, so rejecting one catches a real bug upstream.
 */
const optionalStatus = z
  .union([z.enum(['logged', 'planned']), z.null(), z.undefined()])
  .transform((raw): DiveStatus => raw ?? 'logged')
  .default('logged');

/**
 * One cylinder's form fields. Every numeric field goes through the same
 * absent-vs-typed rule as the rest of the form — see `optionalNumber` above —
 * so a blank size reaches `derived.ts` as null (that cylinder is
 * skipped) rather than 0 (the whole dive's gas figure would be voided).
 */
const tankFormSchema = z.object({
  role: optionalPicked(TANK_ROLE_VALUES),
  material: optionalPicked(TANK_MATERIAL_VALUES),
  // The rig, and the field the cylinder COUNT is derived from (`cylinderCount`,
  // domain/types.ts). It is `optionalPicked` and not a number for the reason §10 gives:
  // nobody types a count any more, because the configuration says it.
  configuration: optionalPicked(CONFIGURATION_VALUES),
  sizeL: optionalNumber,
  workingBar: optionalNumber,
  o2Pct: optionalNumber,
  hePct: optionalNumber,
  startBar: optionalNumber,
  endBar: optionalNumber,
  sizeBasis: optionalPicked(SIZE_BASIS_VALUES),
});

/**
 * Every key one cylinder has, read off `tankFormSchema` itself rather than typed out a
 * second time — the same "no hand-maintained second list" rule `carryOver.ts`'s
 * `FRESH_FIELDS` follows, and what keeps `toDivePatch` below comparing a cylinder field
 * that is added later without anyone remembering to come here. The cast is safe because
 * `TankFormFieldsMatchTank` (just below) already proves the two shapes are the same.
 *
 * **Exported so a caller that needs the typed key list can build `tanks.<n>.<field>` paths
 * from it** — the same "no hand-maintained second list" rule. Typed as `(keyof Tank)[]` and
 * not `string[]`, which is what makes those paths a `FieldPath` without a cast.
 */
export const TANK_FIELDS = Object.keys(tankFormSchema.shape).filter(
  (key) => key !== 'role' && key !== 'sizeBasis',
) as Exclude<keyof Tank, 'role' | 'sizeBasis'>[];

/**
 * The two keys that describe a cylinder rather than measure it. Kept out of `TANK_FIELDS` so
 * the unit conversion and "does this record anything" loops never see them, but `sameTanks`
 * compares them: a changed role is a changed dive.
 */
export const TANK_META_FIELDS = ['role', 'sizeBasis'] as const;

/**
 * Type-level proof that a parsed cylinder has exactly `Tank`'s shape — same
 * reasoning as `Mutual` in `db/dives.ts`: if a field is ever added to `Tank`
 * and this schema is not updated to match, that is a compile error here
 * rather than a field the diver silently has no way to fill in.
 */
type Assert<T extends true> = T;
export type TankFormFieldsMatchTank = Assert<
  (z.infer<typeof tankFormSchema> extends Tank ? true : false) extends true
    ? (Tank extends z.infer<typeof tankFormSchema> ? true : false)
    : false
>;

/**
 * The same proof for the status control's two states: `optionalStatus` above spells them
 * out as a Zod enum, which is the one shape `z.enum` accepts, so this is what keeps that
 * literal list and `DiveStatus` from drifting. A third status added to the domain without
 * being added here would be a compile error rather than a value the form silently has no
 * way to hold — and, worse, one `toDivePatch` would report as a change on every save.
 */
export type StatusFormValuesMatchDive = Assert<
  (z.infer<typeof optionalStatus> extends DiveStatus ? true : false) extends true
    ? (DiveStatus extends z.infer<typeof optionalStatus> ? true : false)
    : false
>;

/**
 * The dive-entry form (DESIGN.md §2.2), over the form's **string** values —
 * `optionalNumber`'s input side also accepts a bare `number` so that
 * carry-over defaults (already-typed values) and diver-typed `TextInput`
 * strings can flow through the same fields. `DiveFormValues` below is this
 * schema's *output* type: every field a real, already-coerced value or null,
 * exactly like `Dive` itself.
 *
 * `date` is the only required field (§2.2) and the only one whose format is
 * enforced here: `isCalendarDate` is the single owner of what a valid date
 * string is (`domain/datetime.ts`), so this schema does not re-implement that
 * check, only calls it. Every other field accepts anything that survives
 * `optionalNumber`/`optionalText` — including a negative depth or an
 * out-of-range rating — because §1 never lets validation refuse a save; the
 * one thing this app insists on is that a dive have a real date.
 *
 * `timeIn` is deliberately just `optionalText`, not format-checked against
 * `isTimeOfDay` here: `storedTimeOfDay` (the write boundary in `db/dives.ts`)
 * already owns canonicalising a leniently-spelled time and passing through
 * one it cannot parse, exactly as the diver typed it, per §1 — checking it a
 * second time here would either duplicate that ownership or (if it rejected)
 * block a save over a field that was never the one required one.
 */
export const diveFormSchema = z.object({
  // The header-row control (§2.4), not a core-strip field — see `optionalStatus` above.
  status: optionalStatus,

  // Core strip (§2.2) — always visible.
  // `error` as a callback rather than a `message` string, and that is the whole of what
  // translation changed here: a string is evaluated when this schema object is built, which is
  // module load — before any diver has chosen a language and for ever afterwards. Zod calls
  // this when it raises the issue, so the sentence is in the language the form is being read
  // in. (M3h; the same reason six `const`s became functions in M3g.)
  date: z.string().refine(isCalendarDate, { error: () => t('form.dateInvalid') }),
  siteId: optionalText,
  siteName: optionalText,
  centerId: optionalText,
  centerName: optionalText,
  maxDepthM: optionalNumber,
  durationMin: optionalNumber,

  // Times & depth.
  timeIn: optionalText,
  avgDepthM: optionalNumber,

  // Conditions.
  waterTempC: optionalNumber,
  airTempC: optionalNumber,
  // The judgement and the number, deliberately both (§10) — see `Dive.visibility`
  // (domain/types.ts) for why unifying them deletes the half that carries the meaning.
  visibility: optionalPicked(VISIBILITY_VALUES),
  visibilityM: optionalNumber,
  waves: optionalNumber,
  current: optionalNumber,
  surge: optionalNumber,
  weather: optionalPicked(WEATHER_VALUES),
  entry: optionalPicked(ENTRY_VALUES),
  salinity: optionalPicked(SALINITY_VALUES),
  waterBody: optionalPicked(WATER_BODY_VALUES),

  // Gas & cylinders. Defaults to [] rather than null: `tanks` is the one
  // Dive field that is never nullable (DESIGN.md §6) — an empty array
  // already means "no cylinders recorded".
  tanks: z.array(tankFormSchema).default([]),

  // Equipment. The suit stays its own field (#58, the owner's call): the suit and its thickness
  // are what divers compare across dives, and a suit *item* in `gear` says which suit.
  // Thickness is a number rather than a token so a 5 mm suit is sayable. `gear` is the ids of
  // the diver's own items, kept whole (`tokenSet`).
  suit: optionalPicked(SUIT_VALUES),
  suitThicknessMm: optionalNumber,
  gear: tokenSet<string>(),
  weightsKg: optionalNumber,
  weightsFeel: optionalPicked(WEIGHTS_FEEL_VALUES),

  // People.
  buddy: optionalText,
  guide: optionalText,

  // On this dive (#63): what the dive included, and the course it was part of.
  features: tokenSet<DiveFeature>(),
  course: optionalText,

  // Notes & rating.
  title: optionalText,
  notes: optionalText,
  rating: optionalNumber,
});

export type DiveFormValues = z.infer<typeof diveFormSchema>;

/**
 * The form's own **input** shape — every numeric/text field as the raw string (or
 * already-typed value) a `TextInput`/carry-over default can hold, before
 * `zodResolver(diveFormSchema)` coerces it — as opposed to `DiveFormValues` above, this
 * schema's *output* type of real numbers and nulls. The docblock on the schema itself
 * draws exactly this line: "this schema... over the form's **string** values." Derived
 * with `z.input<>` rather than hand-typed, so it cannot drift from the schema the moment
 * a field is added.
 *
 * It lived in `DiveFormScreen.tsx` until `toDisplayUnits` below needed to name it too;
 * declaring a schema's input type beside its output type is where it belonged anyway.
 */
export type DiveFormInput = z.input<typeof diveFormSchema>;

/** One cylinder as the form holds it, before coercion — see `DiveFormInput`. */
export type TankFormInput = NonNullable<DiveFormInput['tanks']>[number];

/**
 * Type-level proof that every field this form has is also a field a `Dive` has, so the two
 * functions below may look a form field's name up in `format/units.ts`'s exhaustive
 * `Dive`-keyed quantity map — and so `DiveFormScreen`'s `diveToFormValues` may copy a
 * dive's values across by name. A field added to the schema above that `Dive` does not
 * carry is a compile error here rather than a field that silently converts as nothing (or
 * silently seeds as `undefined`).
 *
 * Declared here rather than at either call site because this is where both types are
 * defined; it used to live in `DiveFormScreen.tsx` alone, guarding only one of the two
 * casts that rest on it.
 */
export type FormFieldsExistOnDive = Assert<keyof DiveFormValues extends keyof Dive ? true : false>;

/**
 * One form figure back in the SI the database stores, or the value unchanged when the field
 * measures nothing §3 gives a pair for (`durationMin`, `rating`, a gas percentage...) or is not a
 * number at all (a site name, a status, a boolean).
 *
 * `stored` is the value the dive being edited already holds for this field, and it is what
 * lets an untouched field come back bit-for-bit — see `storedValueFor` (format/units.ts)
 * for why converting `81 ft` straight back to metres on every save would quietly
 * re-quantise a dive's stored depth. `undefined` for a dive that does not exist yet.
 */
function storedFieldValue(
  quantity: Quantity | null,
  value: unknown,
  stored: unknown,
  units: UnitSystem,
): unknown {
  if (quantity === null || typeof value !== 'number') return value;
  return storedValueFor(quantity, value, typeof stored === 'number' ? stored : null, units);
}

/**
 * One cylinder's figures back in SI, paired against the cylinder that currently sits at the
 * same index of the stored dive (`undefined` when there is none).
 *
 * Index-wise, because that is already how `sameTanks` below compares the two arrays: the
 * form binds `tanks.0.*` and the array is positional, so cylinder 1 is cylinder 1. A
 * carried-over working pressure the diver never touched therefore stays exactly the number
 * the previous dive recorded, rather than making every second dive of a trip differ from
 * the first by a fraction of a bar.
 */
function toStoredTank(tank: Tank, stored: Tank | undefined, units: UnitSystem): Tank {
  const next = { ...tank } as Record<string, unknown>;
  // A named cylinder's own working pressure (AL80's 207 bar) reaches the form as a rounded
  // imperial figure, so with no stored figure that reads the same, the spec's is the one kept.
  const key = cylinderName(tank);
  const named = key === null ? null : namedCylinder(key).workingBar;
  for (const field of TANK_FIELDS) {
    const quantity = tankFieldQuantity(field);
    const kept = storedFieldValue(quantity, tank[field], stored?.[field], units);
    next[field] =
      field === 'workingBar' && named !== null && kept !== stored?.[field]
        ? storedFieldValue(quantity, tank[field], named, units)
        : kept;
  }
  return next as unknown as Tank;
}

/**
 * The form's cylinders as the database stores them: parsed through this file's own coercion
 * contract, then converted to SI.
 *
 * **This is the trap this task exists inside, and it is why there is no second conversion.**
 * The form holds what the diver reads — a working pressure of `3365` in a field labelled
 * `psi` — while §6 stores SI and nothing else. `toNewDiveInput` below records the same rule
 * for a whole dive ("`units` is what the diver typed in, and this is where it stops being
 * true of the data"), and a cylinder silently stored in psi would be that
 * failure, converting a psi number a second time on the way in.
 *
 * `units` is required rather than defaulted, for exactly the reason `toNewDiveInput`'s own
 * docblock gives: a defaulted `'metric'` "would let a call site that forgot it write feet
 * into a metres column with nothing failing anywhere".
 *
 * Takes the form's RAW cylinders (`DiveFormInput['tanks']` — strings, as typed) rather than
 * parsed ones, because the only thing a screen can read out of react-hook-form mid-form is
 * the raw values; `toNewDiveInput` gets its parsed by `handleSubmit`, and a caller outside a submit has no such parse. Parsing here is `diveFormSchema`'s own `tanks` field, not a second schema,
 * so `optionalNumber`'s "empty means null, never 0" contract holds identically. A value that
 * is not an array at all cannot be parsed into cylinders and comes back `[]` — which is what
 * the column already means by "no cylinders recorded", and which the form's own
 * empty-cylinder refusal then catches before anything is written.
 *
 * **`stored` is the cylinders these are being saved OVER, and omitting it is a real
 * instruction rather than a default nobody thought about.** A creation has nothing stored to
 * preserve a figure against, so that caller passes none and every recorded figure simply
 * converts, exactly as `toNewDiveInput` does. An edit passes the stored cylinders, and an
 * imperial diver who merely opened the form gets their stored figure back byte-for-byte
 * instead of the 232.00858… that 3365 psi converts to. DESIGN.md §10 is explicit that this is not a nicety — "a display
 * rounding may never rewrite stored data", because the rewrite also advances `updated_at`,
 * and under §7's whole-row last-write-wins the device that changed nothing then beats the
 * device that changed something.
 *
 * Paired **index-wise**, which is the pairing `toDivePatch` and `sameTanks` already use for
 * these arrays: the form binds `tanks.0.*` and the array is positional, so cylinder 1 is
 * cylinder 1. A stored array shorter than the form's simply leaves the extra cylinders with
 * nothing to preserve against, which is the creation case again.
 */
export function toStoredTanks(
  tanks: DiveFormInput['tanks'],
  units: UnitSystem,
  stored?: readonly Tank[],
): Tank[] {
  const parsed = diveFormSchema.shape.tanks.safeParse(tanks);
  return (parsed.success ? parsed.data : []).map((tank, index) => toStoredTank(tank, stored?.[index], units));
}

/**
 * One stored cylinder as the figures a diver working in `units` expects to find in the
 * fields — `toStoredTank`'s mirror, and the cylinder half of `toDisplayUnits` below.
 *
 * Extracted so that anything putting a stored cylinder into the form converts through the
 * same code the form's own seeding does. The database holds SI, the form holds the diver's
 * own numbers, and the conversion between them is one rule: an imperial diver must see
 * `3365` in a field labelled `psi`, not `232`.
 */
export function toDisplayTank(tank: Tank, units: UnitSystem): TankFormInput {
  const converted = { ...tank } as Record<string, unknown>;
  for (const field of TANK_FIELDS) {
    converted[field] = displayFieldValue(tankFieldQuantity(field), converted[field], units);
  }
  return converted as TankFormInput;
}

/**
 * The form's SEED values, converted the other way: a dive's stored SI figures as the
 * numbers a diver working in `units` expects to find in the fields — `24.7` in a metres
 * form, `81` in a feet one.
 *
 * The counterpart of `toNewDiveInput`/`toDivePatch` below, and the reason the form can be
 * said to work in the diver's own units at all: everything between this call and those two
 * — what the box shows, what carry-over marks, what react-hook-form calls dirty, what Zod
 * coerces — sees only the diver's own numbers, and SI exists on either side of it. That is
 * still "converted at display" (§6): the value in the database never leaves SI, and the
 * only thing this changes is what a text field is seeded with.
 *
 * Takes and returns `DiveFormInput` — the seed, not the parsed output — because that is
 * what `blankFormValues()`/`carryOverFrom` produce and what `useForm`'s `values` option
 * takes. Non-numeric fields (a site name, the date, a boolean, a status) pass through
 * untouched, as do the numeric fields §3 gives no pair: `storedFieldValue` and
 * `displayFieldValue` share exactly that rule, one per direction.
 */
export function toDisplayUnits(values: DiveFormInput, units: UnitSystem): DiveFormInput {
  const next = { ...values } as Record<string, unknown>;
  for (const key of Object.keys(diveFormSchema.shape) as (keyof DiveFormValues)[]) {
    if (key === 'tanks') continue;
    next[key] = displayFieldValue(diveFieldQuantity(key), next[key], units);
  }
  // `toDisplayTank` above, not a private loop here: any other caller converts the
  // same direction for the same reason, and two copies of "which cylinder field is a
  // pressure" is precisely the drift §4.1 exists to stop. The cast is the same one that loop
  // already made — a raw `TankFormInput` may hold strings, which `displayFieldValue` passes
  // through untouched.
  next.tanks = values.tanks?.map((tank) => toDisplayTank(tank as unknown as Tank, units));
  return next as DiveFormInput;
}

/** `storedFieldValue`'s mirror — see `toDisplayUnits`. */
function displayFieldValue(quantity: Quantity | null, value: unknown, units: UnitSystem): unknown {
  if (quantity === null || typeof value !== 'number') return value;
  return displayValueFor(quantity, value, units);
}

/**
 * The single place form values become a domain object, for `createDive`
 * (`db/dives.ts`). Deliberately typed from `Dive` alone rather than
 * importing `db/dives.ts`'s `NewDiveInput`: `domain/` is the lower layer and
 * `db/` already depends on it, so a `db` import here would run that
 * dependency backwards. The shape below is structurally the same thing
 * `NewDiveInput` names (every field but the four the database owns:
 * `id`/`createdAt`/`updatedAt`/`deletedAt` — this schema has no field for
 * any of them, so they can never appear in the result), which is what makes
 * a call like `createDive(db, toNewDiveInput(values))` typecheck at the call
 * site without this file needing to know that type exists.
 *
 * Fields the diver left empty are omitted here rather than carried through
 * as explicit nulls, so a freshly logged dive that is mostly blank does not
 * turn into a wall of `field: null` — and so this stays compatible with
 * `db/dives.ts`'s wider "a carried undefined means don't touch, null means
 * clear this field" contract, even though creation has nothing yet to not
 * touch. `date` and `tanks` are set unconditionally rather than passing
 * through the same null-check as everything else: `date` is required and
 * `tanks` needs the SI conversion below, which the loop cannot do for an
 * array of cylinders. `gear` and `features` are never `null` either, but
 * they need no conversion and no special case — the loop copies them every time,
 * which is exactly right, because `[]` is a real recorded value meaning "none"
 * and not an absent one.
 *
 * `status` needs no such exemption and gets none: it is never `null` either
 * (§2.4's control always holds one of its two states), so the loop below copies
 * it every time and a created dive states plainly which one it is, rather than
 * leaning on `createDive`'s own `?? 'logged'` fallback to fill the gap.
 *
 * **`units` is what the diver typed in, and this is where it stops being true of the
 * data.** A `DiveFormValues` holds the figures the diver actually read and typed —
 * `81` in a field labelled `ft` — while §6 stores SI and nothing else, so every
 * unit-bearing field is converted here on its way out. Passed rather than looked up, for
 * the same reason `format/display.ts`'s formatters take it: one place decides, and this
 * stays a pure function. And required rather than defaulted, deliberately: a defaulted
 * `'metric'` would let a call site that forgot it write feet into a metres column with
 * nothing failing anywhere — the silent-wrong-number failure this codebase keeps paying
 * for. Which field converts into what is `format/units.ts`'s exhaustive map, never a list
 * kept here.
 */
export function toNewDiveInput(
  values: DiveFormValues,
  units: UnitSystem,
): Partial<Dive> & Pick<Dive, 'date'> {
  const { date, tanks, ...rest } = values;
  // No stored cylinder to preserve against — nothing is stored yet — so every recorded
  // figure simply converts.
  const input: Partial<Dive> & Pick<Dive, 'date'> = {
    date,
    tanks: finalizeTanks(tanks).map((tank) => toStoredTank(tank, undefined, units)),
  };
  for (const [key, value] of Object.entries(rest) as [keyof typeof rest, (typeof rest)[keyof typeof rest]][]) {
    // **`!== null`, never a falsy test**, and this line is worth reading twice because the
    // shorter spellings are one keystroke away and both are wrong: `if (value)` and
    // `if (value !== null && value !== 0)` drop every recorded **zero**, which is a reading
    // here and not an absence. `optionalNumber`'s own contract is "empty means null, never
    // zero" precisely so that a zero arriving here is one the diver actually entered; a
    // falsy check throws that away again at the far end of the same path.
    //
    // It was always live for `weightsKg: 0` (a dive done with no weight at all) and
    // `airTempC: 0`. **M1h put it under a thumb**: §0.6's chip rows made *Flat* water and
    // *no* current level 0 of `CONDITION_SCALE_VALUES`, so the first chip of Waves, Current
    // and Surge is now a falsy value a diver taps on purpose — and a dropped 0 would save
    // that reading as "not recorded" while the chip sat lit until the screen was left.
    // Which is the silent-wrong-value failure this codebase keeps paying for, arriving from
    // the direction nothing was watching.
    //
    // Defended in `diveFormSchema.test.ts` ("keeps a recorded zero...", and every level of
    // every scale) and again at the screen, where the write sweep taps `values[1]` by
    // design and so is blind to level 0 by construction — its level-0 sibling exists for
    // exactly this line.
    if (value !== null) {
      (input as Record<string, unknown>)[key] = storedFieldValue(
        diveFieldQuantity(key),
        value,
        undefined,
        units,
      );
    }
  }
  return input;
}

/**
 * **What the dive being logged tells a brand-new catalogue row about the place it happened
 * at** — the facts half of §2.3's *"creating a new site asks only for a name"*, and the one
 * decision behind M2o's *add to the catalogue* offer that is not visible on screen.
 *
 * §2.3's sentence is about what a diver is **asked**, not about what is **stored**, and the
 * two must not be confused: the form is already holding facts that belong to the place, and a
 * row created with a name and nothing else would make §2.1's *"picking a site prefills entry,
 * salinity and water body from the site's own defaults"* dead for every site this app ever
 * creates. So three things are seeded, and everything else is deliberately not.
 *
 * ── What is seeded, and why each one is a fact about the place ────────────────────────────
 *
 * · **`entry`, `salinity` and `waterBody`.** §2.1 calls these three the **site defaults** and
 *   §2.2 spends a paragraph on why they are not conditions: *"Entry, salinity and water body
 *   sat in Conditions and are not conditions — §2.1 gives all three away by prefilling them
 *   from the site's own defaults. They are properties of the place."* Seeding them is that
 *   classification taken at its word, and it is what closes the loop: the next diver to pick
 *   this site gets the defaults prefilled, which is the mechanism §2.1 describes and which
 *   nothing has ever been able to feed. **A site's entry is a set** (#31) — every way in it
 *   offers — and a dive's is the one way it used, so the dive's entry seeds the set as its one
 *   member, and a dive with none seeds the empty set.
 *
 * ── What is not, and this is the harder half ──────────────────────────────────────────────
 *
 * · **`maxDepthM` — the site's own depth (§6), not this dive's.** They are different facts
 *   with one name: a 12 m dive on a 40 m wall would publish *"this site is 12 m deep"* to
 *   everybody, and no single dive can establish how deep a site is. It is the clearest case
 *   of the brief's own warning — *"seeding everything puts one dive's conditions into a
 *   community record"* — and the column stays null until someone who knows the site fills it.
 *
 * · **`country`** is not a form value at all: §2.3 says it is *inferred*, and
 *   `platform/geocode.ts` owns that, from the row's own pin and from nothing else.
 *
 * · **A position.** Until #39 the dive's own GPS point was seeded here, as the first pin a
 *   community record could get. A dive carries no position since then — its place is its site
 *   (the owner's call, 2026-11-16) — so a new site's position is set on its own page: *Use
 *   current position*, or the map once #30 brings *Choose on map*.
 *
 * · **Everything else on the dive** — depths, temperatures, visibility, waves, the gas, the
 *   suit, the buddy. All of it is what one day was like or what one diver wore.
 *
 * **No compile-time tie to `DiveSite`'s column list, deliberately.** §4.1 asks for one where
 * two lists must agree; here they must *not* — this is a decision about which subset a dive
 * can speak for, and a new column on `dive_sites` should default to **not** being seeded from
 * a dive. The types are still tied: every field but the name is `Pick`ed off `DiveSite`, so a
 * column that changes type breaks the build here rather than writing the wrong thing.
 *
 * Typed from `DiveSite` alone rather than importing `db/catalogue.ts`'s `NewDiveSiteInput`,
 * for the reason `toNewDiveInput` above records at length: `domain/` is the lower layer, and a
 * `db` import here would run the dependency backwards. The shape is structurally what that
 * type names, so `createDiveSite(db, { ...siteFactsFrom(name, values), country })` typechecks
 * at the call site.
 *
 * `name` is passed rather than read out of `values.siteName`: the row is named by whoever makes
 * it, never by a second reading of the form. The dive form reads this for the *New dive site*
 * page's prefill (`diveContext`), where the page names the row from what the diver typed into
 * the picker's search.
 *
 * Reads the raw `DiveFormInput` through the schema's **own** `pick`, so every value arrives
 * coerced by the same `optionalNumber`/`optionalPicked` the save path uses — never a second
 * transcription of those rules, and never the whole schema, whose `date` refinement is the one
 * thing on this form that can fail and has nothing to do with a site.
 */
export type NewSiteFacts = Pick<DiveSite, 'entry' | 'salinity' | 'waterBody'> & {
  name: string;
};

const siteFactsSchema = diveFormSchema.pick({
  entry: true,
  salinity: true,
  waterBody: true,
});

export function siteFactsFrom(name: string, values: DiveFormInput): NewSiteFacts {
  const { entry, salinity, waterBody } = siteFactsSchema.parse(values);
  return {
    name,
    entry: entry === null ? [] : [entry],
    salinity,
    waterBody,
  };
}

/**
 * Whether a cylinder records anything at all.
 *
 * `[]` and `[{ every field null }]` are the same claim — "no cylinders recorded"
 * (DESIGN.md §6) — and the form shows exactly one cylinder whether or not the dive it is
 * editing has one, so an untouched cylinder group must not read as an edit in either
 * direction: not "the diver added a blank cylinder" for a dive stored with `[]`, and not
 * "the diver removed one" for a dive stored with a blank one (which is what `createDive`
 * writes today for a form whose Gas & cylinders group was never opened). `toDivePatch`
 * therefore normalises BOTH sides with this before comparing them.
 *
 * **Exported** because "does this cylinder record anything" is a question callers outside
 * this file ask (the form's "does this group hold a value" check), and the question is
 * "does this record anything" rather than "did the diver type anything": a block holding
 * nothing but a gauge reading is a full-looking form and an empty cylinder.
 */
export function isRecordedTank(tank: Tank): boolean {
  // Air is the default, so `o2Pct: 21` alone records nothing; neither does a role.
  return TANK_FIELDS.some((field) =>
    field === 'o2Pct' ? tank.o2Pct !== null && tank.o2Pct !== 21 : tank[field] !== null,
  );
}

/**
 * The form's cylinders as they are saved: an assumption with no pressure beside it — on any side
 * of the back gas, which is assumed as one — is dropped
 * (nothing was measured, so there is nothing to compute from), then a cylinder that records
 * nothing is dropped. The defaults alone record nothing — except that a back gas on air is kept
 * beside another cylinder that is (R13): it is what the diver breathed, and without it a deco
 * would read as the dive's only gas. A back gas with no gas at all is still dropped.
 */
export function finalizeTanks(tanks: readonly Tank[]): Tank[] {
  // Decided once for the whole back gas: a sidemount pair shares one size, so a gauge read on
  // either side keeps the assumption on both (review of #89).
  const measured = (tank: Tank) => tank.startBar !== null || tank.endBar !== null;
  const backMeasured = tanks.some((tank, index) => isBackGas(tank, index) && measured(tank));
  const stripped = tanks.map((tank, index) => {
    if (tank.sizeBasis !== 'assumed') return tank;
    const kept = isBackGas(tank, index) ? backMeasured : measured(tank);
    return kept ? tank : withoutAssumedSize(tank);
  });
  const recorded = stripped.map(isRecordedTank);
  if (!recorded.includes(true)) return [];
  return stripped.filter(
    (tank, index) => recorded[index] || (isBackGas(tank, index) && tank.o2Pct === 21),
  );
}

/** Field-by-field equality over `TANK_FIELDS` — never `JSON.stringify`, which would also
 * compare key ORDER and so report a stored blob and a freshly parsed cylinder as different
 * purely because the two were built in different orders.
 *
 * **Exported** for any repository that must not advance `updated_at` on a save that changed
 * no cylinder (DESIGN.md §7's whole-row last-write-wins): "changed no cylinder" is this
 * comparison, and a second copy would be free to reach for `JSON.stringify` again, which is
 * the exact failure this function's name is a warning about. */
export function sameTanks(before: readonly Tank[], after: readonly Tank[]): boolean {
  if (before.length !== after.length) return false;
  return before.every((tank, index) => {
    const other = after[index];
    return (
      other !== undefined &&
      TANK_FIELDS.every((field) => Object.is(tank[field], other[field])) &&
      TANK_META_FIELDS.every((field) => Object.is(tank[field], other[field]))
    );
  });
}

/**
 * Whether two lists — a dive's `gear` or its `features` — hold the same members:
 * `sameTanks`'s sibling, and needed for the identical reason: `toDivePatch` below compares
 * every other field with `Object.is`, and **`Object.is` on two arrays is false however equal
 * their contents are.** Without this, opening any dive and pressing Save would name the list
 * in the patch, write it, and advance `updated_at` — and §7's whole-row last-write-wins is
 * keyed on that column, so the device that changed nothing would beat the device that changed
 * something.
 *
 * **Compared as SETS, not as sequences.** Diving with a regulator and a torch is the same fact
 * whichever order it was written down in, so a stored `[torch, regulator]` — from another
 * device, a hand-edited row, or another client — must not read as an edit merely because this
 * build writes another order. Set comparison also makes a repeated member a non-difference,
 * which is right for the same reason: `[a, a]` records that `a` was taken and nothing else,
 * exactly as `[a]` does. Comparing sizes of the two `Set`s rather than the two arrays is what
 * makes that hold — array lengths would call `[a, a]` and `[a, b]` the same size and then find
 * every member of the first present in the second. Members are compared as they are, so one no
 * reader resolves (a number, an unknown id) is part of the list like any other.
 */
export function sameTokenSet(before: readonly string[], after: readonly string[]): boolean {
  const first = new Set<string>(before);
  const second = new Set<string>(after);
  if (first.size !== second.size) return false;
  for (const token of first) {
    if (!second.has(token)) return false;
  }
  return true;
}

/**
 * A course belongs to a training dive (#63): without `training` among the features it is
 * `null`, so turning Training off clears the course instead of leaving a stale one behind. A
 * member is the word it holds (`wordsOf`): a synced ` training` is Training. Applied where the
 * form is saved, on both the create and the edit path.
 *
 * **An edit passes the `stored` dive, and clears only a course the form turned Training off
 * over** (#63's review). Without Training the course row is not drawn, so the course stays what
 * was stored: one another client saved without Training survives a save that changed the rating,
 * and one typed while Training was on and then hidden is not saved.
 */
export function withCourseOnlyForTraining<
  T extends { features: readonly string[]; course: string | null },
>(values: T, stored?: { features: readonly string[]; course: string | null }): T {
  if (wordsOf(values.features).includes('training')) return values;
  if (stored !== undefined && !wordsOf(stored.features).includes('training')) return { ...values, course: stored.course };
  return { ...values, course: null };
}

/**
 * The **changed** half of a dive-entry form, for `updateDive` (`db/dives.ts`) — the
 * editing counterpart of `toNewDiveInput` above, and typed from `Dive` alone for the same
 * layering reason that function's own docblock gives: `domain/` is the lower layer, so the
 * shape returned here is structurally what `db/dives.ts` calls `DivePatch` without this
 * file having to know that type exists.
 *
 * The repository's contract is the entire point of the diff: **a field the patch does not
 * mention is left untouched; a field it carries as `null` is cleared.** Those are two
 * different instructions, and only a comparison against the stored dive can tell them
 * apart. Sending every field instead would overwrite whatever a field the diver never
 * opened happens to hold — and would do it while advancing `updated_at`, so under §7's
 * whole-row last-write-wins the device that changed nothing beats the device that changed
 * something. Sending nothing for an emptied field is the opposite failure: the diver
 * deletes a value, the app says "saved", and the old value is still there.
 *
 * **`status` goes through that same diff, and through nothing else.** It is a form field
 * now (`optionalStatus` above), so completing a planned dive (§2.4) is simply the case
 * where the control the diver was looking at says `logged` and the stored dive says
 * `planned` — a change like any other, named in the patch for the same reason a changed
 * depth is. It is emphatically NOT inferred from the stored status: a caller that added
 * `patch.status = 'logged'` whenever the dive was planned would complete a dive whose
 * site name the diver only came back to correct, which is the bug this replaced.
 *
 * **`units` converts each figure back to SI *before* it is compared, and the order is the
 * whole point.** The form holds what the diver read — `81 ft` over a dive stored as
 * 24.6 m — and 81 ft converts to 24.6888 m, so a naive diff would report every
 * unit-bearing field on every imperial dive as changed, on a save that only corrected a
 * buddy's name. `storedValueFor` (format/units.ts) closes that by asking the question that
 * actually matters — does the stored value still *read* as the figure in the box? — and
 * handing back the stored value itself when it does. `Object.is` then sees no change and
 * the patch stays empty, which is exactly right: the diver changed nothing, so nothing is
 * written, `updated_at` does not move, and M2's whole-row last-write-wins has nothing to
 * carry to their other devices.
 */
export function toDivePatch(
  original: Dive,
  values: DiveFormValues,
  units: UnitSystem,
): Partial<Omit<Dive, 'id' | 'createdAt' | 'updatedAt' | 'deletedAt' | 'manualOrder'>> {
  const patch: Record<string, unknown> = {};
  const { tanks, gear, features, ...rest } = values;
  const before = original as unknown as Record<string, unknown>;

  for (const key of Object.keys(rest) as (keyof typeof rest)[]) {
    const next = storedFieldValue(diveFieldQuantity(key), rest[key], before[key], units);
    // `Object.is`, not `===`: identical semantics for every value this schema can produce
    // (strings, finite numbers, booleans, null) and no `NaN !== NaN` surprise if one ever
    // slips through, which would otherwise report an unchanged field as changed on every
    // single save.
    if (!Object.is(next, before[key])) patch[key] = next;
  }

  // Converted against the cylinder sitting at the same index of the stored array as the form
  // was seeded with it — the back gas put first when the dive holds none (`withBackGas`, #44), so
  // a stored deco-only dive's deco still pairs with itself — and not against the filtered one
  // below: `isRecordedTank` can drop a blank cylinder from either side and shift the pairing, and
  // the value being preserved belongs to a position in the stored dive, not to a position in a
  // filtered view of it.
  const seeded = withBackGas(original.tanks, blankBackGas('edit'));
  const nextTanks = finalizeTanks(
    tanks.map((tank, index) => toStoredTank(tank, seeded[index], units)),
  );
  // Finalized like the form side, so a stored assumption with no pressure (another device,
  // an older build) is not read as a change on an untouched edit.
  const currentTanks = finalizeTanks(original.tanks);
  if (!sameTanks(currentTanks, nextTanks)) patch.tanks = nextTanks;

  // Lifted out of the loop above for the same reason `tanks` is: an array field compared
  // with `Object.is` reports a change on every save for ever. `sameTokenSet`'s own docblock
  // has the §7 last-write-wins cost of getting that wrong. The whole list goes when it changed,
  // members no reader resolves included — writers keep every member (#58, #65).
  if (!sameTokenSet(original.gear, gear)) patch.gear = gear;
  // The features set is compared the same way, for the same reason (#63).
  if (!sameTokenSet(original.features, features)) patch.features = features;

  return patch;
}
