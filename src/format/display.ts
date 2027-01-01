import type { AddedPlace } from '../domain/addedPlaces';
import type { ExpiryState } from '../domain/certifications';
import { cylinderName, isBackGas, namedCylinder } from '../domain/cylinders';
import { timeOut } from '../domain/derived';
import { isCalendarDate, localDateToCalendarDate } from '../domain/datetime';
// **A type, and `import type` is what keeps that true.** `domain/logbookStats.ts` imports
// `isDisplayableDepth` from this module — the app's one owner of "can this depth be shown" —
// so a value import back the other way would be a real runtime cycle. This specifier is erased
// at compile time, which is exactly what the two modules' split requires: the figures are
// computed there and worded here, and only the shape of the answer crosses.
import type { CountryRow, LogbookStats, RmvTrend } from '../domain/logbookStats';
// A type, on the same terms and for the same reason as `LogbookStats` above: `domain/
// mapSites.ts` imports `diveSiteLabel` from this module (a map place is called what a dive row
// calls it), so only the shape of its answer may come back the other way.
import type { MapPoint, WaterTempRange } from '../domain/mapSites';
// A value this time, and safe as one: `domain/geo.ts` imports nothing from the app but a type.
import { distanceKm } from '../domain/geo';
import { altNamesIn } from '../domain/search';
import { placeStateOf, type PlaceState, type PlaceViewer } from '../domain/placeState';
import type { Setup } from '../domain/setups';
import { wordsOf } from '../domain/words';
// Types again, and for the same reason: `domain/placePicker.ts` reaches this module through
// `logbookStats`, so only the shape of a picker row may come back.
import type { PickerGroupKey, PickerRow, PlaceKind, Provenance } from '../domain/placePicker';
import type { FoundPlace, SearchGroupKey } from '../domain/searchGroups';
import type { InlineSuggestedField, SuggestedField, SuggestionHistory } from '../domain/suggest';
// A value since #93 (`listMark`), and safe as one: `domain/sitePage.ts` imports nothing from the app
// but `domain/types.ts` and a type.
import { listMark, type CreditLine, type ListMark, type VariantFigures, type VariantRow } from '../domain/sitePage';
import type { SiteSource } from '../domain/siteDetails';
import {
  CONDITION_SCALE_VALUES,
  CONFIGURATION_VALUES,
  ENTRY_VALUES,
  AGENCY_VALUES,
  SALINITY_VALUES,
  SERVICE_VALUES,
  SITE_TYPE_VALUES,
  SUITABLE_FOR_VALUES,
  SUIT_VALUES,
  TANK_MATERIAL_VALUES,
  TANK_ROLE_VALUES,
  VISIBILITY_VALUES,
  WATER_BODY_VALUES,
  WEATHER_VALUES,
  WEIGHTS_FEEL_VALUES,
  type Certification,
  type ConditionLevel,
  type Configuration,
  type Dive,
  type DiveCenter,
  type DiveSite,
  type Entry,
  type Salinity,
  type SuitableFor,
  type Suit,
  type Tank,
  type TankMaterial,
  type TankRole,
  type Visibility,
  type WaterBody,
  type Weather,
  type WeightsFeel,
} from '../domain/types';
import { activeLanguage, t, type TranslationKey } from '../i18n';
import { COUNTRY_NAMES } from '../i18n/countryNames';
import {
  displayFigure,
  displayNumber,
  figureText,
  UNIT_SYSTEMS,
  unitLabel,
  type Quantity,
  type UnitSystem,
} from './units';

/**
 * The SI-to-diver-facing conversion boundary (DESIGN.md §6: "SI units
 * stored, converted at display"). §4.1 names this module the one owner of
 * that conversion, and the unit *setting* §3 gives Settings — m/ft,
 * bar/psi, °C/°F, kg/lb — has landed here rather than in the screens, so
 * exactly one place decides what a stored number reads as.
 *
 * **The unit system is a parameter, never a lookup.** Every formatter below
 * that has a pair takes `system` from its caller and reads nothing —
 * no context, no hook, no settings row — from inside itself. That is what
 * keeps these pure functions testable as pure functions, and it keeps the
 * decision of *which* system in one place per screen (`useUnitSystem`)
 * rather than scattered down every formatter in the file. The arithmetic,
 * the unit words and the precision of each pair live one file over in
 * `format/units.ts`; this module joins the pieces into the sentence a
 * diver reads and guards what may not be shown at all.
 *
 * A formatter with no `system` parameter has no pair, and that is a
 * decision rather than an omission: duration is minutes in both systems,
 * a suit's thickness is millimetres in both, and a cylinder's water
 * capacity is litres in both — see `format/units.ts`'s top docblock,
 * which states what each of the three is not a conversion of. **Gas used
 * and RMV were on that list until M3 and should not have been**: both are
 * free gas at surface pressure, which is exactly what a cubic foot
 * measures, so both take `system` like every other convertible figure.
 * That docblock carries the correction and its one caveat.
 *
 * **The language is not a parameter, and that is the one asymmetry with the unit system.**
 * Every word below is looked up (`t`, src/i18n) rather than spelled here; the unit system is
 * threaded because two callers on one screen may legitimately want different units, and a
 * language has exactly one answer for the whole app at any instant. See src/i18n's own
 * docblock for the argument and for what a component has to do to notice a change.
 *
 * What did NOT move is the ownership. This module is still the only place a stored value
 * becomes diver-facing text; a screen that reached for `t('vocabulary.salinity.fresh')` itself
 * would be the second owner §4.1 exists to prevent, and nothing would fail.
 *
 * Every formatter returns null for a field that was never recorded (null)
 * or cannot be a real reading (NaN, ±Infinity — e.g. a value that reached
 * the database from an older or buggy client). §1's "only the fields you
 * use" / no-form-shaming stance applies to reading as much as to writing:
 * a caller gets null so it can omit the element entirely, never a
 * placeholder like "— m" and never the literal string "NaN m".
 */

/**
 * Same finiteness guard every numeric formatter below uses. `typeof value
 * === 'number'` is what lets this double as a type predicate; the
 * behaviour that actually matters is Number.isFinite, which — unlike a
 * bare typeof check — also rejects NaN (typeof NaN === 'number' is true)
 * and ±Infinity.
 */
function isFiniteNumber(value: number | null): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/**
 * Depth split into its numeral and unit, e.g. `{ value: '32.4', unit: 'm' }`.
 *
 * M1c task 1 review, Important: `DepthValue` needs the unit styled more quietly than the
 * number, and used to get there by taking `formatDepth`'s string and splitting it on the
 * space it happened to always contain — a parse with no fallback, so a future formatDepth
 * change (this file's own top docblock names the m/ft unit setting arriving "in M1c" —
 * this exact function, this same milestone) could silently turn a missing unit into the
 * literal text "undefined" on screen. This is the structured form instead: a caller that
 * wants the two pieces separately takes them from here, never by re-parsing a formatted
 * string. `formatDepth` below is now defined in terms of this, not the other way round, so
 * there remains exactly one place — this one — that decides a depth's numeral and unit;
 * whatever formatDepth ends up being ("32.4 m", "106.3 ft", ...) is only ever this value
 * and this unit joined with a space.
 *
 * M1c closing fixes, Important #3: also refuses a negative depth, which `isFiniteNumber`
 * alone does not catch (unlike temperature, a depth cannot physically be below the
 * surface). This function used to disagree here with `depthColorOrNull` (theme/depth.ts),
 * which already rejected negative — two independently-coded answers to "can this depth be
 * shown?" that only visibly differed on this one input: a screen gating on
 * `formatDepth(...) !== null` (DiveDetailScreen.tsx, DiveRow.tsx's accessibility label)
 * said yes, while `DepthValue` — which renders from `depthColorOrNull` — said no, so a
 * negative max depth drew a dangling "Max depth" label with nothing beside it, and an
 * accessibility label naming a depth the screen never actually drew. `depthColorOrNull` now
 * defers its own finiteness/sign check to this function instead of re-deriving it, so there
 * is exactly one owner of "is this depth displayable" and a future edit here can't quietly
 * desync the two again. This matters beyond that one screen: M1d's form is what will
 * actually produce out-of-range numeric input, and negative is the third case after NaN
 * and 0.
 */
export function formatDepthParts(
  metres: number | null,
  system: UnitSystem,
): { value: string; unit: string } | null {
  if (!isDisplayableDepth(metres)) return null;
  return displayFigure('depth', metres, system);
}

/**
 * Whether a stored depth can be shown at all — finite, and not below the surface.
 *
 * Split out of `formatDepthParts` above when that function gained its `system` parameter,
 * and the split is load-bearing rather than tidying. `depthColorOrNull` (theme/depth.ts)
 * asks exactly this question and used to ask it *by calling `formatDepthParts` and checking
 * for null* — see that function's own docblock for the dangling-"Max depth"-label bug that
 * arrangement was introduced to fix. It could not keep doing so once formatting needed a
 * unit system, because the depth SCALE has no unit system: §0.1's bands are metres, colour
 * is computed from the stored value, and handing `depthColorOrNull` a `UnitSystem` would
 * say otherwise in the one place that must never believe it.
 *
 * So the predicate is what both read, and `formatDepthParts` is defined in terms of it —
 * there is still exactly one owner of "can this depth be shown", and it is still impossible
 * for the two answers to drift apart: whatever this accepts, the screen colours *and*
 * prints; whatever it refuses, neither does.
 *
 * Negative is refused as well as non-finite, and that is not the same check: unlike a
 * temperature, a depth cannot physically be above the surface. (`-0` is not negative and is
 * accepted, printing as `0.0 m` — a dive that never left the surface is a legal, if sad,
 * reading.)
 */
export function isDisplayableDepth(metres: number | null | undefined): metres is number {
  return metres !== undefined && isFiniteNumber(metres) && !(metres < 0);
}

/** Depth as one string, e.g. "32.4 m" or "106 ft" — `formatDepthParts` joined with a
 * space, never assembled any other way. */
export function formatDepth(metres: number | null, system: UnitSystem): string | null {
  const parts = formatDepthParts(metres, system);
  return parts === null ? null : `${parts.value} ${parts.unit}`;
}

/**
 * A site's altitude as one string, e.g. `313 m` or `1027 ft` — whole units, signed below sea
 * level, and `null` when nothing is recorded. Not `formatDepth`: an altitude is no depth, so it
 * refuses no negative and reads to no decimal, and it takes no band colour (§0.1).
 */
export function formatAltitude(metres: number | null, system: UnitSystem): string | null {
  if (!isFiniteNumber(metres)) return null;
  const { value, unit } = displayFigure('altitude', metres, system);
  return `${value} ${unit}`;
}

/**
 * One band of the depth scale as its label on the first-run legend, and since #4 on the Stats
 * tab's band rows — `"0–6"`, `"12–20"`, `"40+ m"` in metric; `"0–20"`, `"39–66"`, `"131+ ft"` in
 * imperial.
 *
 * **The numbers arrive in metres and are never typed here.** `theme/depth.ts` owns the
 * boundaries (`depthBandRanges`) because §0.1's bands follow the order water removes
 * colour, which is a fact about water; this function owns only how a diver reads them,
 * which is §4.1's split between the two modules exactly as it already runs for a dive's own
 * depth. Move a boundary in `tokens.js` and the legend moves; retype one here and there is a
 * second scale.
 *
 * **The figures go through `displayNumber`, not `displayFigure`.** Both convert and round to
 * §3's own precision for the pair — whole feet in imperial, per §10 — but `displayFigure`
 * then pads to the pair's decimal count, and a metric legend reading `0.0–6.0` claims a
 * resolution the boundaries do not have. A boundary is a whole number of metres by
 * construction, so the number is what belongs here and the padding is not.
 *
 * **The unit word appears once, on the deepest band, and that is a layout decision made here
 * rather than in the component** — because it is the open-ended band that has to say what
 * the numbers are, and because it is already the one label that is not a range. Six labels
 * each carrying `ft` is the version that was rejected: `98–131 ft` at mono 10.5 does not fit
 * a sixth of a phone's width, so the labels would wrap and the legend would stop reading as
 * one scale. The component therefore never joins a figure to a unit itself, which is the
 * whole reason this module exists.
 *
 * The en dash is unpadded, matching the days of one month in `dateRangeOf` (domain/trips.ts) rather than
 * `formatTimeRange` above, which pads its own. Both spellings are deliberate and this is the
 * compact one: a numeric span in a narrow slot, where `0 – 6` would read as two figures with
 * something between them rather than as one range. Named here so a later reader finds two
 * dashes and a reason rather than an inconsistency.
 */
export function formatDepthBandRange(fromM: number, toM: number | null, system: UnitSystem): string {
  const from = figureText(displayNumber('depth', fromM, system));
  if (toM === null) return `${from}+ ${unitLabel('depth', system)}`;
  return `${from}–${figureText(displayNumber('depth', toM, system))}`;
}

/**
 * A single band boundary with its unit — `"6 m"`, `"20 ft"`. `formatDepthBandRange`'s sibling,
 * and its only other caller is the sentence directly under that legend: "red fades out by 6 m,
 * blue carries past 40 m" (EmptyState.tsx), which states the two depths §0.1's own prose is
 * about.
 *
 * **Not `formatDepth`**, and the difference is the point rather than an oversight. That one
 * shows a *dive's* depth to the precision a gauge reads — `6.0 m` — because it is reporting a
 * measurement. A band boundary is not a measurement: it is a whole number by construction, and
 * `6.0 m` in a sentence explaining why the palette is what it is would claim a decimetre of
 * significance the boundary has never had. Same rounding rule as the legend beside it, for the
 * same reason: the sentence and the labels must not disagree about where a band ends.
 */
export function formatDepthBoundary(metres: number, system: UnitSystem): string {
  return `${figureText(displayNumber('depth', metres, system))} ${unitLabel('depth', system)}`;
}

/** Duration to the whole minute, e.g. "72 min" — how divers log it, never h:mm. Minutes in
 * both systems: a dive is 47 minutes long wherever it is dived, so this takes no `system`. */
export function formatDuration(minutes: number | null): string | null {
  if (!isFiniteNumber(minutes)) return null;
  return `${Math.round(minutes)} min`;
}

/**
 * **How often the dive computer took a reading, e.g. "10 s"** — the second half of the profile
 * card's caption (profile spec §3), beside `formatSampleCount` below.
 *
 * `formatDuration`'s sibling in every sense: seconds are seconds in both systems, so it takes
 * no `system` and the symbol is written here rather than in `format/units.ts`, which owns the
 * four *converted* pairs alone (§3's depth, temperature, pressure and weight).
 *
 * **Rounds to the whole second itself, rather than trust the caller already did.**
 * `medianIntervalS` (domain/profile.ts) documents that its own return value is already whole,
 * but a formatter whose correctness depends on another module's docblock staying true is one
 * docblock away from silently printing "9.87 s" — rounding here too costs nothing while that
 * promise holds, and stops mattering the day it might not. It still does not PAD: an interval
 * of "10.0 s" would claim a resolution a whole-second reading does not have, which is
 * `formatDepthBoundary`'s own argument one figure over.
 *
 * `null` for an interval that is not a positive number, which is what `medianIntervalS`
 * returns when there are no deltas to take a median of: a caption reading "0 s" would state a
 * cadence no device has, and the caller drops the half it cannot state rather than printing
 * one.
 */
export function formatSampleInterval(seconds: number | null): string | null {
  if (!isFiniteNumber(seconds) || seconds <= 0) return null;
  return `${figureText(Math.round(seconds))} s`;
}

/** Water or air temperature, e.g. "-1 °C" or "30 °F" — whole degrees in both systems, sign
 * kept for sub-zero water. */
export function formatTemperature(celsius: number | null, system: UnitSystem): string | null {
  if (!isFiniteNumber(celsius)) return null;
  const parts = displayFigure('temperature', celsius, system);
  return `${parts.value} ${parts.unit}`;
}

/**
 * The water a place has been dived in, as a span — `"18–24 °C"`, or `"21 °C"` when every
 * reading rounds to the same figure. Null when there is no range to show.
 *
 * `formatTemperature`'s sibling, and the *temp* half of §3's *"depth/temp summary"* on the Map
 * tab. It is a span rather than an average because an average is a reading no dive took
 * (`waterTempRange`, domain/mapSites.ts, has the argument); this function only decides how the
 * two figures read.
 *
 * **The unit is written once, after the pair**, exactly as `formatDepthBandRange` writes it
 * once for the deepest band: `18 °C–24 °C` says the same thing twice in a slot that is already
 * one figure among three. The en dash is unpadded, which is the compact spelling this module
 * splits on — `formatDepthBandRange` and the days of one month in `dateRangeOf` (domain/trips.ts) use it
 * for a numeric span in a narrow slot, `formatTimeRange` pads its own for two clock times.
 *
 * **Equal figures collapse to one**, and the comparison is on the CONVERTED, rounded text
 * rather than on the stored Celsius: two dives at 21.2 °C and 21.4 °C both print `21`, and
 * `21–21 °C` is a range with nothing in it. In Fahrenheit the boundary lands elsewhere, which
 * is correct — the figures a diver reads are what may or may not differ.
 */
export function formatTemperatureRange(range: WaterTempRange | null, system: UnitSystem): string | null {
  if (range === null) return null;
  const { coldestC, warmestC } = range;
  if (!isFiniteNumber(coldestC) || !isFiniteNumber(warmestC)) return null;
  const coldest = displayFigure('temperature', coldestC, system);
  const warmest = displayFigure('temperature', warmestC, system);
  if (coldest.value === warmest.value) return `${coldest.value} ${coldest.unit}`;
  return `${coldest.value}–${warmest.value} ${warmest.unit}`;
}

/**
 * **What a map site adds up to** — `"4 dives · deepest 18.2 m · 18–24 °C"`, the sentence §3
 * asks the Map tab for when a site is tapped: *"tapping a site shows your dives there with a
 * depth/temp summary"*.
 *
 * **Neither figure is computed here.** The count and the depth come from `logbookStats`
 * (domain/logbookStats.ts) — the same owner the Dives header asks, so "how many dives" cannot
 * mean one thing on one screen and another here — and the temperatures from `waterTempRange`
 * (domain/mapSites.ts). This function owns only the words and the order.
 *
 * **Not `formatLogbookSummary`, and the difference is one figure.** That line is §3's Stats
 * triple — count, hours underwater, deepest — said about a whole logbook. This one is §3's
 * *depth/temp* pair said about one place, so the hours drop out and the water comes in. They
 * are near-duplicates that answer different questions (§4.1), and unifying them would mean one
 * of the two screens showing a figure its own section never asked for.
 *
 * The standing rules of this module both hold: a figure with nothing behind it is **omitted**
 * rather than drawn as a dash (this line reserves no slots, so there is nothing for a dash to
 * sit in), and the count is always present — including `0 dives`, which cannot occur here since
 * a site exists only because a dive is at it, but which is the formatter's rule rather than
 * this caller's luck.
 *
 * **The depth in it takes no band colour**, and the caller's style is where that is enforced
 * (`mapSiteSummary`, theme/styles.ts), exactly as §0.6 requires of the Dives header for the
 * identical reason: `deepest` is an aggregate over the dives at a place, and one band would be
 * a claim about a set no single band is true of.
 *
 * The non-breaking spaces `formatLogbookSummary` sets inside its figures are **deliberately not
 * set here**. That rule exists because the Dives header has a measure — a column capped against
 * a floating capsule — and has to choose where it folds. This line sits in a sheet the full
 * width of the screen with nothing floating over it, so there is no fold to place, and copying
 * the mechanism would be copying a constraint rather than a rule.
 */
export function formatSiteSummary(
  stats: LogbookStats,
  temperatures: WaterTempRange | null,
  system: UnitSystem,
): string {
  const parts: string[] = [formatDiveCount(stats.dives)];

  const deepest = formatDepth(stats.deepestM, system);
  if (deepest !== null) parts.push(t('figure.deepest', { depth: deepest }));

  const water = formatTemperatureRange(temperatures, system);
  if (water !== null) parts.push(water);

  return parts.join(METADATA_SEPARATOR);
}

/**
 * **What the diver has done under a suggested name**, as the muted line beneath it in the dive
 * form's suggestion list — `"4 dives · last 18 kvě 2026"`, and for a centre the places it took
 * the diver to as well: `"12 dives · 5 sites · last …"` (2026-11-14, the design canvas's own
 * rows), and the picker's *Dived here* rows read it too (`formatPickerMeta`). The figures are
 * `historyOf`'s (domain/suggest.ts), which counts the way the logbook counts; this owns the words
 * and the order.
 *
 * **Null for a history of no dives** — "0 dives" under a name the list is offering would read as
 * a contradiction rather than as a fact. Since #40's review a history holds only dives that have
 * happened, so a name only dives written ahead carry has none, and no line. The date is
 * `formatDiveDate`'s, the dive row's own.
 */
export function formatSuggestionMeta(history: SuggestionHistory, field: SuggestedField): string | null {
  if (history.dives === 0) return null;
  const parts: string[] = [formatDiveCount(history.dives)];
  if (field === 'centerName' && history.sites > 0) parts.push(formatSiteCount(history.sites));
  if (history.lastDate !== null) parts.push(t('figure.lastOn', { date: formatDiveDate(history.lastDate) }));
  return parts.join(METADATA_SEPARATOR);
}

/**
 * **A suggested site's trailing figure: its deepest dive**, in the diver's units — null for
 * anything that is not a site and for a site with no depth logged. No figure is true of a person,
 * and none of a centre: the canvas draws a muted `used` in that slot on a centre row, left out on
 * purpose because the *Dived with* heading above the row already says it (owner's call, PR #35). Drawn unbanded on the picker's rows
 * (`pickerRowFigure`, theme/styles.ts): a deepest-of-a-set takes no band, `formatSiteSummary`'s
 * own rule above.
 */
export function formatSuggestionFigure(history: SuggestionHistory, field: SuggestedField, system: UnitSystem): string | null {
  return field === 'siteName' ? formatDepth(history.deepestM, system) : null;
}

/** The group header over a field's own suggestions — "Your buddies · 3", uppercased by the
 * cluster label it is drawn in. Only the fields still suggested under their own row have one;
 * the place picker titles its groups itself (`formatPickerGroupTitle`). */
export function formatSuggestionsTitle(field: InlineSuggestedField, count: number): string {
  return `${t(`suggest.${field}`)}${METADATA_SEPARATOR}${count}`;
}

/**
 * The international mile in kilometres — 5280 international feet of 0.3048 m, so exact by
 * definition rather than a rounded factor (`format/units.ts`' own rule for its constants).
 */
const KILOMETRES_PER_MILE = 1.609344;

/** 5280 international feet to the international mile — the definition `KILOMETRES_PER_MILE` is built on. */
const FEET_PER_MILE = 5280;

/**
 * Where a distance stops being written in the long unit: a kilometre, or half a mile — the
 * distance at which a tenth of the long unit is the step a diver can actually tell apart.
 */
const SHORT_DISTANCE: Record<UnitSystem, { below: number; perLong: number }> = {
  metric: { below: 1000, perLong: 1000 },
  imperial: { below: FEET_PER_MILE / 2, perLong: FEET_PER_MILE },
};

/**
 * **How far away a place is, e.g. "40 m", "7.6 km", "13 km", "4.7 mi", "130 ft"** — the site
 * picker's Near lists and their headings (issue #19).
 *
 * A tenth while a tenth is a real difference on a list sorted by distance, and the whole unit
 * from ten on, where `13.2 km` against `13.4 km` is precision nobody walks. The precision is
 * decided on the ROUNDED figure, so `9.96` reads `10 km` rather than `10.0 km`.
 *
 * **Under a kilometre (half a mile) the figure is metres (feet), to the nearest ten and never under
 * ten.** A diver standing at the site read `0.0 km`, which says the place is nowhere; a fix is
 * not good to a metre, so `0 m` and `4 m` would be the same false precision in a smaller unit,
 * and ten is the floor. Again decided on the rounded figure: `996 m` rounds to `1000 m`, which
 * reads `1.0 km`. The short unit is the word a depth is written in (`unitLabel`), so the two
 * cannot name a metre or a foot differently.
 *
 * Written here rather than as a fifth pair in `format/units.ts`, whose `UnitSpec` reads every
 * figure to one fixed number of decimals: this one's precision depends on its size, which that
 * table has no way to say. The unit marks are the same in both languages, as every other mark
 * this module writes beside a figure (`min`, `s`, `mm`) is.
 *
 * Takes and returns non-null: every caller hands it a distance `domain/geo.ts` computed between
 * two points `pointOf` already accepted, or a radius constant.
 */
export function formatDistance(km: number, system: UnitSystem): string {
  const value = system === 'imperial' ? km / KILOMETRES_PER_MILE : km;
  const short = SHORT_DISTANCE[system];
  const tens = Math.max(10, Math.round((value * short.perLong) / 10) * 10);
  if (tens < short.below) return `${figureText(tens, 0)} ${unitLabel('depth', system)}`;
  const unit = system === 'imperial' ? 'mi' : 'km';
  const tenths = Math.round(value * 10) / 10;
  const figure = tenths < 10 ? figureText(tenths, 1) : figureText(Math.round(value), 0);
  return `${figure} ${unit}`;
}

/**
 * The values a picker row's meta and headings are worded from. `siteName` is the display name of
 * the site the dive is paired to — the centre picker's *Near Vrak Teti* — and `''` where there is
 * none, which no group that reads it can then be drawn for. `nearRadiusKm` is *Near you*'s radius,
 * handed in rather than imported: `domain/placePicker.ts` owns it and reaches this module at
 * runtime, so a value import back would be the cycle the type imports above avoid.
 */
export interface PickerWording {
  siteName: string;
  nearRadiusKm: number;
  system: UnitSystem;
}

/**
 * **The muted line under a place the dive holds: where its catalogue row lives** — on the form's Site
 * and Centre rows and on the picker's *Selected* card (#156), which show one place and must not caption
 * it two ways. **On this phone only** for a guest's row, which nothing pushes until they sign in (§5;
 * issue #19, where a guest creates rows too); otherwise the row's country as the stored ISO code, the way
 * `formatCenterRow` shows one; and nothing for a row this device does not hold or that knows no country.
 *
 * A signed-in diver's unpushed row reads its country like any other: it is on its way to the
 * community, and a pending push is §7.5's indicator's to show rather than this line's.
 */
export function formatHeldPlace(place: Pick<DiveSite, 'country' | 'dirty'> | null, signedIn: boolean): string | null {
  if (place === null) return null;
  if (place.dirty && !signedIn) return t('form.onThisPhoneOnly');
  return place.country !== null && place.country !== '' ? place.country : null;
}

/** That line on the picker's card, after the word that says why the place is there: *Selected · HR*. */
export function formatPickerSelected(place: Pick<DiveSite, 'country' | 'dirty'> | null, signedIn: boolean): string {
  return metaLine([t('picker.selected'), formatHeldPlace(place, signedIn)]) ?? '';
}

/** Where a picker row came from, as the diver reads it — `community`, `added by you`, or a
 * guest's `on this phone only · not shared yet`. */
export function formatPlaceProvenance(provenance: Provenance): string {
  return t(`picker.provenance.${provenance}`);
}

/** What a site's facts line reads: the catalogue's facts, research's mark, and the state (#54). */
type SiteFactsSource = Pick<
  DiveSite,
  | 'country' | 'entry' | 'salinity' | 'waterBody' | 'maxDepthM' | 'research' | 'notice'
  | 'status' | 'rejectedAt' | 'createdBy' | 'dirty'
>;

/**
 * **A place's state as one word on its facts line** (#54) — *in review* or *only yours* — or null
 * for a place in the catalogue, which says nothing. The words are the picker's provenance words,
 * so a directory row and a picker row never name one state two ways; `notAdded` reads *only yours*
 * on a list (its reason is on the place's page).
 */
export function formatPlaceStateWord(state: PlaceState): string | null {
  switch (state) {
    case 'inReview':
      return t('picker.provenance.inReview');
    case 'onlyYours':
    case 'notAdded':
      return t('picker.provenance.onlyYours');
    case 'public':
      return null;
  }
}

/**
 * **Research's one word on a list row** (#93, strip 5) — `unconfirmed` or `diving prohibited`, lower
 * case, as the meta line's other words are. `listMark` (domain/sitePage.ts) decides which, and that
 * a grave says nothing outside its page.
 */
export function formatMarkWord(mark: ListMark): string {
  return t(`site.metaWord.${mark}`);
}

/** A middot line of whatever parts are there, or null for none. */
function metaLine(parts: readonly (string | null)[]): string | null {
  const present = parts.filter((part): part is string => part !== null && part !== '');
  return present.length === 0 ? null : present.join(METADATA_SEPARATOR);
}

/**
 * **A picker group's header** — "Dived here", "Other sites · 3", "Near you · within 50 km",
 * "Near Vrak Teti" — uppercased by the cluster label it is drawn in. `count` is the number of
 * rows while something is typed (the design's *DIVED HERE · 2*) and `null` otherwise, when a
 * count would be a figure about a list the diver did not ask for.
 */
export function formatPickerGroupTitle(
  group: PickerGroupKey,
  kind: PlaceKind,
  count: number | null,
  wording: PickerWording,
): string {
  const title = (() => {
    switch (group) {
      case 'dived':
        return t(kind === 'site' ? 'picker.divedHere' : 'picker.divedWith');
      case 'other':
        return t(kind === 'site' ? 'picker.otherSites' : 'picker.otherCenters');
      case 'near':
        return t('picker.nearYou', { distance: formatDistance(wording.nearRadiusKm, wording.system) });
      case 'nearSite':
        return t('picker.nearSite', { name: wording.siteName });
    }
  })();
  return count === null ? title : `${title}${METADATA_SEPARATOR}${count}`;
}

/**
 * **A search group's heading** — *SITES · 38* under the cluster label (#165). The figure is how many the
 * word found, and not how many rows stand under the heading.
 */
export function formatSearchGroupTitle(group: SearchGroupKey, count: number): string {
  const title = group === 'sites' ? t('search.sites') : group === 'dives' ? t('dives.title') : t('search.centres');
  return `${title}${METADATA_SEPARATOR}${count}`;
}

/**
 * **The muted line of a place the search found** (#165). Where the diver has dived it is the picker's
 * *Dived here* line, how often and when; anywhere else it is the line the place has in its own list, since
 * a diver who finds *Blue Hole* three times over tells them apart by the country and the depth. `dives` is
 * the list's own count, which a dive written ahead is in and *Dived here* is not.
 */
export function formatFoundSite(
  { row, dived }: FoundPlace,
  site: SiteFactsSource,
  dives: number,
  system: UnitSystem,
  viewer: PlaceViewer,
): string | null {
  return dived ? formatDivedPlace(row, 'site', system) : withAlsoCalled(row.alsoCalled, formatSiteRow(site, dives, system, viewer));
}

/** `formatFoundSite` for a centre. */
export function formatFoundCenter(
  { row, dived }: FoundPlace,
  center: Parameters<typeof formatCenterRow>[0],
  dives: number,
  system: UnitSystem,
  viewer: PlaceViewer,
): string | null {
  return dived ? formatDivedPlace(row, 'center', system) : formatCenterRow(center, dives, viewer);
}

/** The picker's own line for a place under *Dived here*, whose wording needs neither a site nor a radius. */
function formatDivedPlace(row: PickerRow, kind: PlaceKind, system: UnitSystem): string | null {
  return formatPickerMeta(row, 'dived', kind, { siteName: '', nearRadiusKm: 0, system });
}

/** What trails a place the search found: the deepest dive at a dived site, as in the picker. */
export function formatFoundFigure({ row, dived }: FoundPlace, kind: PlaceKind, system: UnitSystem): string | null {
  return dived ? formatPickerFigure(row, 'dived', kind, system) : null;
}

/**
 * **A row found by another name says so first** (#31) — `also called Stone Gate · HR · Boat` — and
 * the other name stands alone when the row had nothing else to say. `name` is `alsoCalled`'s
 * answer (domain/search.ts), so `null` leaves `line` as it was.
 *
 * The one owner of that sentence and of where it goes: the picker's rows (`formatPickerMeta`) and
 * the Sites directory's both read it, so a site found by *Stone Gate* reads the same wherever it
 * was searched for. The copy is the picker's (`picker.alsoCalled`) because the picker said it
 * first; the Czech *jiným názvem* is gender-neutral, so it never has to agree with *lokalita*.
 */
export function withAlsoCalled(name: string | null, line: string | null): string | null {
  if (name === null) return line;
  const said = t('picker.alsoCalled', { name });
  return line === null ? said : `${said}${METADATA_SEPARATOR}${line}`;
}

/**
 * **The muted line under a picker row's name**, by the group it is drawn in — the same row reads
 * differently under *Dived here* and under *Near you*, because each group answers a different
 * question about it.
 *
 * - `dived`: what the diver has done there, the logbook's way — `formatSuggestionMeta`, so the
 *   picker and the form's own suggestion rows cannot drift (`4 dives · last 18 May 2026`, a
 *   centre adding its sites).
 * - `other`: where it came from, in words, then its country when the catalogue knows one.
 * - `near`: `dived · 4 dives`, or where it came from — the distance trails, so no country.
 * - `nearSite`: where it came from. The distance trails the row and the heading names the site, so
 *   `3.4 km from Vrak Teti` said both a second time (owner's call, PR #35).
 *
 * **Research's mark is one word where *community* and *added by you* sit** (#93, strip 5):
 * `community · unconfirmed · GB`. A dived row says no provenance, so there the word leads its line —
 * `unconfirmed · 4 dives · last 18 May 2026`, `diving prohibited · dived · 4 dives` — and a place
 * found by its region says nothing about the region. A grave says nothing here (`listMark`).
 *
 * In every group, a row the query found by another name says which first (`withAlsoCalled`).
 */
export function formatPickerMeta(
  row: PickerRow,
  group: PickerGroupKey,
  kind: PlaceKind,
  wording: PickerWording,
): string | null {
  const mark = row.mark === null ? null : formatMarkWord(row.mark);
  const line = ((): string | null => {
    switch (group) {
      case 'dived':
        return metaLine([
          // The diver's own place in review or kept private says so first, as #93's mark does;
          // `provenanceOf` already worded it through `placeStateOf`, and a community row says nothing.
          row.provenance === 'inReview' || row.provenance === 'onlyYours' ? formatPlaceProvenance(row.provenance) : null,
          mark,
          row.dived === null ? null : formatSuggestionMeta(row.dived, kind === 'site' ? 'siteName' : 'centerName'),
        ]);
      case 'other':
        return metaLine([formatPlaceProvenance(row.provenance), mark, row.country]);
      case 'near':
        return row.dived === null
          ? metaLine([formatPlaceProvenance(row.provenance), mark])
          : metaLine([mark, t('picker.dived'), formatDiveCount(row.dived.dives)]);
      case 'nearSite':
        return metaLine([formatPlaceProvenance(row.provenance), mark]);
    }
  })();
  return withAlsoCalled(row.alsoCalled, line);
}

/**
 * **What trails a picker row**: a dived site's deepest dive (`formatSuggestionFigure` — nothing
 * for a centre, whose *Dived with* heading already says what the canvas's `used` would), a
 * distance on either Near list, and nothing on a row that is only a name match. The screen draws the deepest dive in ink and the distance muted;
 * neither takes a band colour (an aggregate, §0.6).
 */
export function formatPickerFigure(
  row: PickerRow,
  group: PickerGroupKey,
  kind: PlaceKind,
  system: UnitSystem,
): string | null {
  if (group === 'near' || group === 'nearSite') {
    return row.distanceKm === null ? null : formatDistance(row.distanceKm, system);
  }
  if (group === 'dived' && row.dived !== null) {
    return formatSuggestionFigure(row.dived, kind === 'site' ? 'siteName' : 'centerName', system);
  }
  return null;
}

/**
 * **The muted line under a near-match on the create page** — the match's country, then how far it is
 * from the position on screen (`HR · 120 m away`), so a diver can judge it before opening it (owner's
 * call, PR #35). Each half is left out when it is not known — the distance whenever either place has
 * no position — and the line is null when neither is.
 */
export function formatSiteTwinMeta(
  twin: { country: string | null; point: MapPoint | null },
  at: MapPoint | null,
  system: UnitSystem,
): string | null {
  const parts: string[] = [];
  if (twin.country !== null && twin.country !== '') parts.push(twin.country);
  if (twin.point !== null && at !== null) {
    parts.push(t('newPlace.away', { distance: formatDistance(distanceKm(at, twin.point), system) }));
  }
  return parts.length === 0 ? null : parts.join(METADATA_SEPARATOR);
}

/**
 * The line under *Create "…"*: what the row makes and what happens next — for a guest, that the
 * new place stays on this phone until they sign in (the design's one note to a guest here).
 */
export function formatCreatePlaceMeta(kind: PlaceKind, signedIn: boolean): string {
  if (kind === 'site') return t(signedIn ? 'picker.createSite' : 'picker.createSiteGuest');
  return t(signedIn ? 'picker.createCenter' : 'picker.createCenterGuest');
}

/**
 * **What the catalogue knows about a site**, as one middot line in a list of many —
 * `"HR · Shore · Salt · 24.0 m"`, or null when the row carries nothing but a name. The Map's sheets
 * have a line of their own, `formatSiteGlance` below (#158).
 *
 * Every element is one of this module's existing formatters (§4.1: a site's `entry` reads the
 * same word here as on the dive that was logged there), and every one of them is omitted when
 * absent rather than drawn as a placeholder — the same rule `formatSiteSummary` above and
 * `formatCylinderSpec` further down already follow. Null, not `''`, so a caller renders no line
 * at all rather than an empty one: §5 asks a new site only for a name, so a row with nothing
 * else is the *expected* shape rather than a degraded one.
 *
 * The depth is the SITE's own (§6: *"`max_depth_m` (site depth)"*), not any dive's, which is
 * why it comes last and carries no `deepest` — that word belongs to `formatSiteSummary`, where
 * the figure really is the deepest of something.
 *
 * **Research's mark leads it** (#93, strip 5) — `unconfirmed · HR · Boat` — through `formatSiteRow`, in
 * the Sites directory: one word, from `listMark`, so a grave says nothing outside its page.
 */
export function formatSiteFacts(
  site: SiteFactsSource,
  system: UnitSystem,
  viewer: PlaceViewer,
): string | null {
  return metaLine([formatPlaceStateWord(placeStateOf(site, viewer)), ...siteFactParts(site, system)]);
}

/** A site's facts without its state, which a list headed by states says over its rows (#150). */
function siteFactParts(site: Omit<SiteFactsSource, 'status' | 'rejectedAt' | 'createdBy' | 'dirty'>, system: UnitSystem): (string | null)[] {
  const mark = listMark(site);
  return [
    mark === null ? null : formatMarkWord(mark),
    site.country,
    // Every way in the site offers (#31: a set), each in the word a dive logged there reads.
    formatPlaceTokens('entry', site.entry),
    formatSalinity(site.salinity),
    formatWaterBody(site.waterBody),
    formatDepth(site.maxDepthM, system),
  ];
}

type SiteGlanceSource = Pick<
  DiveSite,
  | 'country' | 'minDepthM' | 'maxDepthM' | 'siteTypes' | 'entry' | 'research' | 'notice'
  | 'status' | 'rejectedAt' | 'createdBy' | 'dirty'
>;

/**
 * **The one line about a site on the Map's sheets** (#158) — `Cyprus · 16–42 m · Wreck · Boat` — on
 * the sheet of a place you have dived and of one you have not, so one site on one map has one line.
 *
 * `formatSiteFacts`' near-duplicate, and §4.1 asks what it answers differently: that one is a row in a
 * list of hundreds, where a country is its code and the water is worth a word. This one stands alone
 * under a name and is read to decide whether to open the page, so the country is named, the depth is
 * the site's range, and the types come in. Both lead with the same two words (a state, a mark).
 */
export function formatSiteGlance(site: SiteGlanceSource, system: UnitSystem, viewer: PlaceViewer): string | null {
  const mark = listMark(site);
  return joinGlance([
    formatPlaceStateWord(placeStateOf(site, viewer)),
    mark === null ? null : formatMarkWord(mark),
    formatRegionLine(site.country, null),
    formatSiteRange(site.minDepthM, site.maxDepthM, 'depth', system),
    formatPlaceTokens('siteTypes', site.siteTypes),
    formatPlaceTokens('entry', site.entry),
  ]);
}

/**
 * **What a site's row on a centre's page says under the name** (#196): its mark and its depth, `diving
 * prohibited · 5–30 m`. Less than `formatSiteGlance` on purpose: the country is the centre's own in all
 * but a few, the site's page is one press away, and the diver's dives there share the line.
 */
export function formatCenterSiteFacts(
  site: Pick<DiveSite, 'minDepthM' | 'maxDepthM' | 'research' | 'notice'>,
  system: UnitSystem,
): string | null {
  const mark = listMark(site);
  return joinGlance([mark === null ? null : formatMarkWord(mark), formatSiteRange(site.minDepthM, site.maxDepthM, 'depth', system)]);
}

/** **The same for a dive centre**: `Cyprus · Adonidos 13` (#158). */
export function formatCenterGlance(
  center: Pick<DiveCenter, 'country' | 'address' | 'status' | 'rejectedAt' | 'createdBy' | 'dirty'>,
  viewer: PlaceViewer,
): string | null {
  return joinGlance([
    formatPlaceStateWord(placeStateOf(center, viewer)),
    formatRegionLine(center.country, null),
    center.address?.trim() || null,
  ]);
}

const joinGlance = (parts: readonly (string | null)[]): string | null => {
  const said = parts.filter((part): part is string => part !== null);
  return said.length === 0 ? null : said.join(METADATA_SEPARATOR);
};

/** Cylinder pressure, e.g. "208 bar" or "3016 psi" — whole units in both systems. */
export function formatPressure(bar: number | null, system: UnitSystem): string | null {
  if (!isFiniteNumber(bar)) return null;
  const parts = displayFigure('pressure', bar, system);
  return `${parts.value} ${parts.unit}`;
}

/**
 * A cylinder's gauge, start then end, with the unit said once: *200 → 50 bar*, *2901 → 725 psi*.
 * One reading alone keeps its arrow (*200 bar →*, *→ 50 bar*) so a lone end never reads as a
 * start. Null when neither is recorded.
 */
export function formatPressureRange(
  startBar: number | null,
  endBar: number | null,
  system: UnitSystem,
): string | null {
  const start = isFiniteNumber(startBar) ? displayFigure('pressure', startBar, system) : null;
  const end = isFiniteNumber(endBar) ? displayFigure('pressure', endBar, system) : null;
  if (start !== null && end !== null) return `${start.value} → ${end.value} ${end.unit}`;
  if (start !== null) return `${start.value} ${start.unit} →`;
  if (end !== null) return `→ ${end.value} ${end.unit}`;
  return null;
}

/**
 * Review task 7, Important #1: the formatters below close the gap that let
 * `DiveDetailScreen.tsx` build seven fields' worth of unit-suffixed strings
 * itself, inline, bypassing every guard above — and rendering the literal
 * string "NaN" for exactly the input DESIGN.md §10's COERCION CONTRACT
 * requires M1d's form to produce (an empty numeric field reaching the domain
 * as `NaN`, never `0`). Each one is the same `isFiniteNumber` guard the
 * formatters above already use, so a `NaN`, `Infinity`, or wrong-typed value
 * disappears the same way an absent one does, rather than reaching the
 * screen as text. None of these round or clamp beyond what the screen was
 * already doing — this closes WHERE the string is built, not what precision
 * it's built at; that is a separate decision for whoever adds the M1c/M3
 * unit-conversion setting this module's own top docblock already earmarks
 * this file for.
 */

/**
 * A weight belt's load, e.g. "6.5 kg" or "14 lb".
 *
 * Metric stays unrounded, since weighting is often set in half-kilos and a fixed decimal
 * count would render a plain 6 kg as "6.0 kg"; imperial reads to the whole pound, which is
 * finer than that half-kilo and is how weights are cast and stated. Both halves of that
 * decision, and why they are not the same rule, live in `SPECS` (format/units.ts).
 */
export function formatWeight(kg: number | null, system: UnitSystem): string | null {
  if (!isFiniteNumber(kg)) return null;
  const parts = displayFigure('weight', kg, system);
  return `${parts.value} ${parts.unit}`;
}

/**
 * A cylinder's water capacity, e.g. "12 l" or "11.1 l" — unrounded, since a real cylinder
 * size can be fractional.
 *
 * **Litres in both systems, and this is a decision rather than a gap.** The imperial
 * cylinder unit is the cubic foot, which measures the *free gas* a cylinder holds at its
 * working pressure — an "80 cf" cylinder is an 11.1 L one — so l → cf is a different
 * quantity, not a conversion, and it needs a working pressure this app never insists a
 * diver record.
 *
 * **`formatGasUsed` and `formatRmv` below no longer share that decision** (M3), and the split
 * is the point rather than an inconsistency: this figure is a cylinder's *water capacity*, and
 * those two are the *free gas* `derived.ts` computes from it — the very quantity a cubic foot
 * measures. So one takes a `system` and one does not, one file apart, and `format/units.ts`
 * classifies `sizeL` as `null` beside a `gasVolume` pair to keep them from being confused.
 */
export function formatVolume(litres: number | null): string | null {
  if (!isFiniteNumber(litres)) return null;
  return `${figureText(litres)} l`;
}

/**
 * Total gas used across every cylinder (derived.ts's `gasUsedLitres`), to the whole unit —
 * `"2382 l"`, `"84 cu ft"`. Unlike `formatVolume` above, this is a computed aggregate rather
 * than a diver-recorded spec, so it gets the same whole-unit treatment `formatPressure` gives
 * an aggregate reading, and unlike `formatVolume` it **converts**: `gasUsedLitres` is
 * `Δbar × sizeL × count`, litres of free gas at surface pressure, which is the quantity a
 * cubic foot measures rather than the water capacity it is computed from.
 *
 * `gasUsedLitres` itself already guards its own `Number.isFinite`, so this guard is a second,
 * independent line of defence rather than the only one — the same belt-and-braces stance every
 * other formatter in this file takes toward its input.
 */
export function formatGasUsed(litres: number | null, system: UnitSystem): string | null {
  if (!isFiniteNumber(litres)) return null;
  const parts = displayFigure('gasVolume', litres, system);
  return `${parts.value} ${parts.unit}`;
}

/**
 * Respiratory minute volume — `"18.4 l/min"`, `"0.65 cu ft/min"`.
 *
 * **The figure that was still reading `l/min` to a diver who had asked for feet and pounds**,
 * found in M3 and pre-existing since the Stats screen first drew it. §3 promises units follow
 * the diver and §4.1 gives this module the question *what does a diver see*; RMV escaped both
 * because `format/units.ts` had grouped it with a cylinder's size, whose imperial counterpart
 * genuinely is a different quantity. It is not one here: an RMV is free gas at surface pressure
 * per minute, so `l/min → cu ft/min` is one exact factor, and an imperial diver's own name for
 * this number is a surface air consumption in cubic feet per minute.
 *
 * Two decimals in imperial against one in metric, because a cubic foot is 28 litres and a
 * single decimal would draw the whole 12–22 l/min band real divers occupy as `0.6`; the pair's
 * own spec (`SPECS`, format/units.ts) carries the argument and both precisions.
 */
export function formatRmv(litresPerMin: number | null, system: UnitSystem): string | null {
  if (!isFiniteNumber(litresPerMin)) return null;
  const parts = displayFigure('gasRate', litresPerMin, system);
  return `${parts.value} ${parts.unit}`;
}

/**
 * **§3's *"RMV trend"* said as a direction** — `"down from 16.1 l/min"`, `"up from 13.9 l/min"`,
 * or `"steady"` — and `null` when there is no earlier window to compare against, in which case
 * the caller draws no trend at all rather than a sentence about one dive.
 *
 * §3 asks for *counters first, charts later*, so the whole trend is a word and the figure it
 * moved from. Both are worth stating: "down" alone is a claim a diver cannot check, and the
 * previous mean is the number that makes it one they can.
 *
 * **"steady" is decided on the FORMATTED figures, not on the raw ones**, and that is the only
 * interesting line here. `rmvTrend` (domain/logbookStats.ts) returns two exact means, and two
 * means over real dives are essentially never equal — so a raw comparison would print "up from
 * 14.8 l/min" beside a current figure also reading `14.8 l/min`, which is a line arguing with
 * itself. Comparing what `formatRmv` will actually draw makes the rule exactly "the trend says
 * a direction only when the app can show the difference", and it cannot contradict the row
 * above it however that formatter's precision changes.
 *
 * **That is why `system` is threaded here rather than a metric comparison being reused** (M3).
 * The two pairs read to different precisions — one decimal of a litre, two of a cubic foot —
 * so the boundary at which a difference becomes visible genuinely sits in a different place in
 * each system, and a pair that says "steady" to a metric diver may say "down from 0.61 cu ft/min"
 * to an imperial one. `formatTemperatureRange` above already settled that shape for the °C/°F
 * pair: the figures a diver *reads* are the ones that may or may not differ, and this row must
 * agree with the row above it in the system it is actually drawn in, not in the stored one.
 *
 * **The words are neutral on purpose.** A lower RMV is the one every diver is working toward,
 * and this deliberately does not say "better": §1's never-shame-the-form stance is about not
 * grading a diver's data, and a dive that was cold, over-weighted or spent towing a student is
 * a bigger RMV for a good reason. The figure moved; that is all the app knows.
 *
 * **The two means and nothing else** (M3d). `RmvTrend` also carries the recent window's own
 * values, because the Stats screen draws them; this sentence is about where the figure moved
 * from and reads neither the series nor its length, so it asks for the pair it uses — the
 * `Pick` this file's own callers already take, and what keeps a fixture in its test from
 * having to invent five dives to format one word.
 */
export function formatRmvTrend(
  trend: Pick<RmvTrend, 'recent' | 'previous'>,
  system: UnitSystem,
): string | null {
  if (trend.previous === null) return null;
  const before = formatRmv(trend.previous, system);
  const now = formatRmv(trend.recent, system);
  if (before === null || now === null) return null;
  if (before === now) return t('trend.steady');
  return trend.recent < trend.previous
    ? t('trend.down', { before })
    : t('trend.up', { before });
}

/**
 * **What "recent" means, in the diver's own dives** — `"Averaged over the last 5 dives with gas
 * recorded."`
 *
 * The window is a judgement (`RMV_WINDOW`, domain/logbookStats.ts) and an RMV figure with an
 * unstated window is unreadable: five dives and fifty answer different questions, and a diver
 * comparing this month's figure with last month's needs to know which. It states the count
 * actually used rather than the constant, because a diver with three gas-recorded dives has a
 * mean over three — `formatDiveCount` owns the plural, so "the last 1 dive" and "the last 5
 * dives" are both grammatical without this sentence knowing which it is getting.
 *
 * **"with gas recorded" is the load-bearing half.** RMV needs an average depth, a duration and
 * a cylinder size together (`rmv`, domain/derived.ts) and §1 asks for none of them, so the
 * dives behind this figure are a subset of the last five dives and usually a small one. Without
 * those three words the sentence would be false for almost every logbook.
 */
export function formatRmvWindow(count: number): string {
  return t('stats.rmvWindow', { count });
}

/** A gas fraction, e.g. "32 %" — O₂ or He content, unrounded. */
export function formatPercent(pct: number | null): string | null {
  if (!isFiniteNumber(pct)) return null;
  return `${figureText(pct)} %`;
}

/**
 * What a cylinder's two gas fractions are CALLED — the same words on the form a diver fills
 * in and on the detail they land on. `unnamedSite` above is the precedent: a word shared by
 * two call sites lives here, where §4.1 puts diver-facing text, rather than being retyped at
 * each of them.
 *
 * They arrive because the pair had already drifted, in the same shape and for the same
 * reason as `formatTankMaterial`'s "Steel"/"steel" below: `DiveFormScreen` labelled the
 * fields `O2 %` and `He %` while `DiveDetailScreen` labelled them `O₂` and `He`. One
 * cylinder, four names, one screen apart.
 *
 * **The subscript wins, and the unit moves to the value.** Two separate calls:
 *
 * - `O₂` over `O2` is simply correct typography for a chemical formula, and it is what every
 *   docblock in this tree and DESIGN.md §2.1 itself already write. The form was the only
 *   place spelling it with an ASCII digit.
 * - The `%` leaves the label because a label is a field's NAME and the unit belongs to the
 *   figure — which is what every other numeric field on this same form already does (`Size`
 *   with `l`, `Working pressure` with `bar`, `Max depth` with `m`). So the form's two fields
 *   gain `unit="%"`, which §0.6 draws as the empty field's placeholder and as a muted suffix
 *   beside a filled one. Nothing is lost in the move: the detail screen's value has always
 *   carried its unit through `formatPercent` above, and now the form's does too, so both
 *   screens read `O₂ · 32 %`.
 *
 * Only these two, deliberately, and this is the gap worth naming: roughly twenty-five field
 * labels are still typed out in both screens as bare literals. They agree today, and every
 * one of them is one edit away from being this defect again. Unifying the whole set is a
 * real change with a natural moment attached — i18next (en + cs, §4) has to give every one
 * of them a key, and that is the pass that should place them — so this fixes the pair that
 * actually drifted rather than pre-empting it.
 */
export const O2_LABEL = 'O₂';

/** The other half of the mix, and the other half of the same drift — see `O2_LABEL`. */
export const HE_LABEL = 'He';

/**
 * **The middot this app puts between small facts on one line**, and the one place it is
 * spelled.
 *
 * §0.6 makes it the treatment for a row's metadata — "Time · duration · rating,
 * middot-separated" — and everything that lists facts inline follows it: a dive row's
 * metadata, the detail screen's own inline list, a cylinder's fields, an accessory set. Three
 * of those already said in prose that they were obeying one rule, which is precisely how a
 * rule ends up written five times and changed in four places: the WORDS on either side of this
 * had an owner and the separator between them did not. Found in review, on the two functions
 * that had just been split apart — `formatCylinderSpec` and the whole-cylinder line (since removed)
 * stated the same join one line of code apart.
 *
 * The spaces are part of it. `12 l Steel·232 bar` is a different mark from `12 l Steel · 232
 * bar`, and a caller that had to remember to pad it would be the same defect one character
 * over.
 */
export const METADATA_SEPARATOR = ' · ';

/**
 * **A figure with nothing behind it, in the slot its value would occupy** — and the one place
 * the em dash is spelled.
 *
 * §0.6 draws the line: *"A figure with nothing behind it is omitted, not drawn as an em dash —
 * the dash belongs to a labelled row that is drawn whether or not it holds a value."* So most
 * of this module omits (see `formatLogbookSummary`'s own note), and this is what the callers on
 * the other side of that line write instead: a **fixed inventory** of slots, where a row that
 * vanished would be indistinguishable from the app having dropped it.
 *
 * Two callers today, and they are the two shapes §0.6 sanctions:
 *
 * - **The Stats screen** (`Tile` and `Counter`, screens/StatsScreen.tsx) has exactly one
 *   subject and a fixed set of figures about it — six tiles and the Gas rows since #4 — so a
 *   diver looking for *Deepest* must be able to tell "nothing recorded" from "this screen
 *   forgot".
 * - **The profile card's scrub readout** (`DepthProfile`, components/DepthProfile.tsx), which
 *   §5 of the profile spec requires to be always present and never to shift the layout — so
 *   the gas figure inside a surface break, where §0.4 forbids inventing a reading, is a dash
 *   rather than a slot that closes up under the diver's finger.
 *
 * **It lives here rather than on the screen that first needed it** (M3, the profile's scrub
 * task). It was `StatsScreen`'s own exported constant, which was fine while a screen was the
 * only caller and stopped being fine the moment a *component* needed the same mark: a component
 * importing from a screen inverts the dependency, and retyping the character would make two
 * owners of one rule (§4.1). It sits beside `METADATA_SEPARATOR` above because it is the same
 * kind of thing — a mark this app spells once — and in the module §4.1 already names the owner
 * of what a stored value looks like to a diver.
 *
 * `clearedTag` (components/CarriedMark.tsx, `field.cleared` in the resource files) is its
 * sibling, and was an em dash too until #5 made it *Not set · cleared*: that one is a *gesture*
 * ("you cleared this"), this one is an *absence* ("nothing recorded"), which is why neither may
 * become the other's constant.
 */
export const NO_FIGURE = '—';

/**
 * U+00A0, and it is here so that the one place that needs it can be read (`formatLogbookSummary`,
 * M1m). A middot list is normally set on a line that cannot wrap — a dive row's metadata, a
 * cylinder spec — and the header summary is the exception: §0.6 caps its column at the floating
 * capsule, so the line has a measure and the platform's own line-break rule decides where it
 * folds. This is what takes that decision back: joined into a figure's own spaces it makes the
 * figure one word, so the only places left to break are the separator above.
 *
 * **Named, and written as the escape.** Typed as itself it is one invisible character, identical
 * to a space in every editor and in every diff — which is the one thing a reader of this rule has
 * to be able to see. Both test files import this name for the same reason.
 */
export const NON_BREAKING_SPACE = '\u00A0';

/**
 * **The same middot list, for a line that folds and must not open a line with the middot** (M3e)
 * \u2014 `METADATA_SEPARATOR`'s deliberate near-duplicate, and \u00A74.1 requires it to say which question
 * it answers differently.
 *
 * That one is for a line with no measure: a dive row's metadata, a cylinder spec, a centre's
 * second line. Both of its spaces may break, which is exactly right where nothing is going to.
 * This one is for a line that has a measure and therefore wraps, and it differs by one character:
 * **the space before the middot is non-breaking**, so the middot can only ever end a line, never
 * begin one.
 *
 * It was measured rather than reasoned about. `formatMapSummary` first used the ordinary
 * separator with M1m's non-breaking spaces inside each clause, which is what the Dives header
 * does \u2014 and the simulator folded it as `8 of 11 dives \u00B7 4 of 6 sites` above `\u00B7 4 of 5 centres`,
 * a second line opening with a middot, which reads as a bullet in a list rather than as the tail
 * of a sentence. M1m's rule stops a *figure* being torn in half; it does not decide which side of
 * the fold the middot lands on, because the space in front of it is still a break opportunity and
 * the platform takes the last one that fits.
 *
 * **`formatLogbookSummary` uses this too, since M3f.** It did not while M3e was the only caller,
 * and the reason it did not has not survived a second look. M1m's rule was that the separator is
 * *"the whole of what may break"*, and a fully non-breaking one would leave the header no fold at
 * all \u2014 which is true and is not what this constant is: the space **after** the middot still
 * breaks, so the header still folds in exactly the place M1m's own sheet draws it. What changes is
 * only which side of that fold the middot lands on, and the Dives header had the same defect M3e
 * measured on the map \u2014 `128 dives \u00b7 96 h 12 min` above `\u00b7 deepest 41.2 m`, a second line opening
 * with what reads as a bullet. One line has a measure and folds; both of the app's two such lines
 * now fold the same way.
 */
export const WRAPPING_SEPARATOR = `${NON_BREAKING_SPACE}· `;

/**
 * The third fraction, which is never stored and never typed — `derived.ts`'s `nitrogenPct`
 * computes it as 100 − O₂ − He (§10). It joins the two above because it is the same kind of
 * string for the same reason: a label for a gas fraction, spelled once so two screens cannot
 * spell it two ways, and subscripted for the same typography rule that made `O₂` beat `O2`.
 */
export const N2_LABEL = 'N₂';

/**
 * A wetsuit or drysuit's neoprene thickness, e.g. "5 mm" — unrounded, since 2.5 mm and
 * 3.5 mm suits are real.
 *
 * **Millimetres in both systems, and that is a decision rather than a gap** — the fourth
 * such decision, alongside `formatDuration`, `formatVolume` and the two litre-based gas
 * figures below it. Neoprene is sold, printed and talked about in millimetres everywhere
 * on earth, so a diver reading "0.2 in" would be reading a number no label has ever
 * carried. `format/units.ts`'s top docblock is where the four are declared together, so
 * that the next reader adding a pair looks there rather than adding a fifth here.
 */
export function formatSuitThickness(mm: number | null): string | null {
  if (!isFiniteNumber(mm)) return null;
  return `${figureText(mm)} mm`;
}

/**
 * **What kind of cylinder this is, and nothing about what is in it** — `Twinset 12 l Steel ·
 * 232 bar`. The four fields a diver sets once and reuses: rig, size, material, working
 * pressure.
 *
 * Deliberately not `startBar`/`endBar`. Those two are gauge readings: they describe one
 * dive's consumption, not the cylinder, which is why a cylinder's own spec carries neither (DESIGN.md
 * §10) and why a summary of "what kind of cylinder is this" has nothing to say about them.
 * Every field goes through this module's own per-field formatter — `formatVolume`,
 * `formatTankMaterial`, `formatConfiguration`, `formatPressure` — the same ones
 * `DiveDetailScreen`'s `tankFields` reads, so the two screens cannot spell one cylinder two
 * ways. What is decided *here*, and nowhere else, is the order and the separators.
 *
 * **The rig leads the phrase, and it is always shown.** It used to be a multiplier —
 * `2 × 12 l Steel`, from the `count` field M1h removed — and the rule that came with it was
 * that a count of `1` said nothing, because "1 × 12 l Steel" is a word of noise. That rule
 * does not carry over, for two reasons. §10 makes twinset and sidemount *different rigs*
 * that merely imply the same number, so a bare `2 ×` would render both identically and lose
 * exactly the distinction the ruling established; and `single` is a fact the diver chose to
 * record about their rig, not arithmetic — suppressing it would also let a cylinder that
 * records nothing but its rig summarise to nothing at all, silently losing the only thing it
 * has to say. `Twinset 12 l Steel` is how the design's own example ("twin 12 steel") already reads.
 *
 * **`Single` was re-examined in M1h, once the dive form began showing this line back to the
 * diver, and kept.** The objection is real — `Single 12 l Steel` puts a word in front of the
 * cylinder that most divers would not say out loud — but suppressing it needs a fallback and
 * has no good one: a cylinder that records nothing but its rig would summarise to nothing at
 * all, so the form would draw an empty labelled row for a cylinder that does hold a fact. The
 * example in the paragraph above also read `12 l steel` until M1h and was simply wrong about
 * what this function produces: `formatTankMaterial` capitalises, so the line has always ended
 * `Steel`. Corrected rather than accommodated — if sentence case is wanted it belongs in that
 * formatter, where the material chips read it too.
 *
 * **Exported because the dive form reads back the spec on its own** (M1h, §2.2): the four
 * fields collapse into one row there and expand when a diver wants to correct them on this
 * dive, while the gas and the two pressures stay directly editable beside it — they are
 * per-dive facts, and a summary that restated them would put the same value on screen twice
 * with only one of the two editable. That split is why this is a function of its own
 * rather than a paragraph inside a longer line.
 *
 * `null` when the cylinder records no specification at all — including a cylinder holding
 * nothing but gas and gauge readings, which looks full on a form and has no spec to show. A
 * caller shows something else entirely for that (the form shows the fields themselves), so an
 * empty string here would draw a blank line rather than let it.
 */
export function formatCylinderSpec(tank: Tank, system: UnitSystem): string | null {
  const parts: string[] = [];

  // Rig, then size, then material — `Twinset 12 l Steel`, the order a diver names a cylinder
  // in, and the order `tankFields` already lists the fields in one screen over.
  const spec = [formatConfiguration(tank.configuration), formatVolume(tank.sizeL), formatTankMaterial(tank.material)]
    .filter((part) => part !== null)
    .join(' ');
  if (spec !== '') parts.push(spec);

  const working = formatPressure(tank.workingBar, system);
  if (working !== null) parts.push(working);

  return parts.length === 0 ? null : parts.join(METADATA_SEPARATOR);
}

/**
 * Which of the three 0–3 scales a level belongs to — the whole of what the tables that used to
 * live here still decide, now that the words themselves are in `src/i18n`.
 *
 * There is no word to capitalise on these three: the stored value is an integer, so *something*
 * has to say that a waves 2 is "Medium". What that something is not is a second vocabulary —
 * `CONDITION_SCALE_VALUES` (domain/types.ts) is still the source of which levels exist, and
 * `Record<ConditionLevel, string>` in `en.ts`/`cs.ts` still makes TypeScript demand a word for
 * every one of them, so widening that list is a compile error in both resource files until
 * somebody names the new level in both languages. §4.1's "derive, or tie at compile time",
 * moved with the words rather than lost with them.
 *
 * **Three tables, not one, and the differences are the point.** Level 0 is *Flat* water and
 * *no* current; level 1 is a *Small* wave, a *Light* current and *Some* surge. A single shared
 * scale would have to pick one wording and be wrong about two subjects — and these words are
 * what a diver actually says, which is the whole reason §0.6 stopped asking them to type a
 * digit. **Czech makes the split harder rather than softer**: *vlny* are feminine plural,
 * *proud* masculine and *vlnobití* neuter, so even the levels English spells identically
 * ("Medium", "Strong") take three different endings.
 *
 * M1h added these. Until then the three fields were text boxes and this module rendered the
 * bare number back (`formatConditionScale`), which was honest while the diver typed the digit
 * themselves and became a small lie the moment they picked a chip saying "Small" — pick a
 * word, read back a number, which is the `Steel`/`steel` drift §4.1 opens with, one screen
 * apart. So both screens go through these.
 */
type ConditionScale = 'waves' | 'current' | 'surge';

/**
 * One level of one 0–3 scale, in words — **or the bare number when it is not a level at all**.
 *
 * That fallback is the load-bearing half and it is DESIGN.md §10's rule, not a defensive
 * habit: there is no CHECK constraint on these columns, so M2 sync can deliver a `waves: 7`
 * from a client with a wider scale, and "a value outside the expected range is saved and can
 * be flagged; it is not refused". A formatter that returned `null` for it would delete the
 * value from the screen — the dive detail omits a row whose formatter says null — so a number
 * this build has no word for is shown **as the number it is**. The diver sees that something
 * unusual is recorded rather than seeing nothing at all.
 *
 * Rounded values are not coerced to the nearest level either: `1.5` renders "1.5" (and "1,5"
 * in Czech — it is a figure, so it goes through `figureText`), because inventing "Small" for
 * it would be this module deciding what a diver meant.
 *
 * The membership test is `CONDITION_SCALE_VALUES` rather than a lookup that falls back on
 * `undefined`: `t` returns the key itself for a key that does not exist, so a `waves: 7` would
 * have rendered the literal text `vocabulary.waves.7` on screen — the one failure mode a
 * translated lookup has that a table did not.
 */
function formatConditionLevel(value: number | null, scale: ConditionScale): string | null {
  if (!isFiniteNumber(value)) return null;
  if (!(CONDITION_SCALE_VALUES as readonly number[]).includes(value)) return figureText(value);
  return t(`vocabulary.${scale}.${value as ConditionLevel}`);
}

/** The sea state, e.g. "Small" — level 0 is *Flat*, which is a real reading and not "nothing
 * recorded"; an unrecorded scale is `null` and produces no row at all. */
export function formatWaves(value: number | null): string | null {
  return formatConditionLevel(value, 'waves');
}

/** The current, e.g. "Light". Level 0 is *None* — the diver looked and there was none, which
 * is worth recording and is not the same as never having looked. */
export function formatCurrent(value: number | null): string | null {
  return formatConditionLevel(value, 'current');
}

/** The surge, e.g. "Some" — the back-and-forth a swell pushes through a site, which is why
 * §0.6 draws its mark with two-way arrows where the current's point one way. */
export function formatSurge(value: number | null): string | null {
  return formatConditionLevel(value, 'surge');
}

/** A dive site's GPS position, e.g. "50.12345, 14.56789". Null unless BOTH coordinates are
 * real — a lone latitude or longitude isn't a point a diver could read, so a finite
 * latitude paired with a non-finite longitude (or vice versa) omits the row entirely
 * rather than rendering half of it. */
export function formatCoordinates(latitude: number | null, longitude: number | null): string | null {
  if (!isFiniteNumber(latitude) || !isFiniteNumber(longitude)) return null;
  return `${latitude.toFixed(5)}, ${longitude.toFixed(5)}`;
}

/** A dive's star rating, e.g. "4 / 5". DESIGN.md §10 keeps `rating` as `number | null`
 * rather than a `1|2|3|4|5` literal union — a future client can still deliver an
 * out-of-range value — so this only guards finiteness; clamping the *displayed marks* to a
 * legal range is `DiveRow.tsx`'s `filledDotCount`, not this module's job. */
export function formatRating(rating: number | null): string | null {
  if (!isFiniteNumber(rating)) return null;
  return `${figureText(rating)} / 5`;
}

/**
 * Minutes on the surface, in a shape a diver would actually read (review task 7, Important
 * #2). Below an hour, a plain minute count is the natural reading — the same judgement
 * `formatDuration` makes for a dive itself. At or above an hour it switches to hours (and,
 * unless they're exactly zero, minutes): "22 h 20 min" reads as roughly a day; "1340 min"
 * does not, even though it is the same number. `derived.ts`'s `surfaceIntervalMin` already
 * refuses anything a day or over, so this never has to decide what a multi-day gap should
 * look like — by the time a value reaches here it is always under 24 h.
 *
 * Deliberately its own formatter rather than a call to `formatDuration`: that function's
 * own docblock records the opposite decision for a dive's own duration ("renders an
 * hour-plus dive in minutes, which is how divers log it") — a 72-minute dive is not the
 * same kind of number as a 1340-minute gap between two dives, and conflating them would
 * make one of the two read wrong.
 */
export function formatSurfaceInterval(minutes: number | null): string | null {
  if (!isFiniteNumber(minutes) || minutes < 0) return null;
  return hoursAndMinutes(minutes);
}

/**
 * The shape rule the two spans above and below share: minutes on their own under an hour,
 * hours and minutes at or over one, and the minutes dropped when they are exactly zero.
 *
 * Private, and written once, because `formatSurfaceInterval` and `formatTimeUnderwater` are
 * two questions with one answer about how a span of minutes is read. They are separate
 * exported names because they are separate questions — see `formatTimeUnderwater` — but a
 * second copy of this arithmetic is how "22 h 20 min" and "22h20" end up one screen apart
 * (§4.1). Takes a real, finite, non-negative number: each caller applies its own guard first,
 * because what counts as an impossible value differs between them and only they can say.
 */
function hoursAndMinutes(minutes: number): string {
  return hoursAndMinutesParts(minutes)
    .map((part) => `${part.value} ${part.unit}`)
    .join(' ');
}

/**
 * `hoursAndMinutes`' arithmetic, kept as its pieces for a screen that sets the numbers big and
 * the units small (`formatTimeUnderwaterParts`). The string above is these parts joined, so the
 * two cannot disagree about the shape.
 */
function hoursAndMinutesParts(minutes: number): { value: string; unit: string }[] {
  const total = Math.round(minutes);
  if (total < 60) return [{ value: String(total), unit: 'min' }];
  const hours = Math.floor(total / 60);
  const mins = total % 60;
  const hourPart = { value: String(hours), unit: 'h' };
  return mins === 0 ? [hourPart] : [hourPart, { value: String(mins), unit: 'min' }];
}

/**
 * **§3's "hours underwater"** — a whole logbook's bottom time, e.g. "96 h 12 min"
 * (`logbookStats`, domain/logbookStats.ts).
 *
 * Minutes in both systems, exactly as `formatDuration` is: a dive is 47 minutes long wherever
 * it is dived, and a hundred of them are a hundred of them.
 *
 * **Its own name over `formatSurfaceInterval`'s shared arithmetic**, which is the pairing
 * §4.1's "a deliberate near-duplicate names its siblings" describes. They answer different
 * questions about different quantities — a gap between two dives, bounded under a day by
 * `surfaceIntervalMin`, against an unbounded career total — and a call site reading
 * `formatSurfaceInterval(stats.minutes)` under the Dives title would be naming the wrong
 * fact. What they must not do is *disagree about the shape*, and one `hoursAndMinutes` is
 * what makes that impossible rather than merely tested.
 *
 * `null` for a total nothing contributed to (`LogbookStats.minutes`), so the caller omits the
 * figure rather than printing "0 min" under a list of real dives that simply never had their
 * durations written down.
 */
export function formatTimeUnderwater(minutes: number | null): string | null {
  if (!isFiniteNumber(minutes) || minutes < 0) return null;
  return hoursAndMinutes(minutes);
}

/**
 * `formatTimeUnderwater` as value and unit pieces — `96`/`h`, `12`/`min` — for a tile that sets
 * the numbers large and the units small. Same guard, same arithmetic (`hoursAndMinutesParts`),
 * so joining the pieces with spaces is `formatTimeUnderwater`'s string.
 */
export function formatTimeUnderwaterParts(minutes: number | null): { value: string; unit: string }[] | null {
  if (!isFiniteNumber(minutes) || minutes < 0) return null;
  return hoursAndMinutesParts(minutes);
}

/**
 * **The line under the Stats title** — `since 14 Jun 2019 · last dive 12 days ago` — and since
 * #4 the place §3's *currency* is said. Either half stands alone when the other is unknown, and
 * `null` when both are, so the caller draws no line rather than an empty one.
 *
 * Days rather than months or years, all the way up, because that is the unit §3 names (*"days
 * since your last dive"*) and the unit the refresher nudge is keyed on (`REFRESHER_AFTER_DAYS`,
 * domain/logbookStats.ts). "8 months ago" would be friendlier and would also be a second
 * arithmetic to keep in step with the one that decides whether the nudge fires — the shape §4.1
 * exists to stop. **Today and yesterday get words, and nothing further does**: "0 days ago" and
 * "1 days ago" both read as bugs, and every larger number reads perfectly well as itself.
 *
 * A day count below zero or not finite counts as unknown rather than being printed. `currency`
 * cannot produce one — it passes over a dive dated ahead of today — and this guards it anyway
 * for the reason every formatter in this module guards: what it is handed comes from stored
 * values, and "last dive in 3 days ago" is worse than no half at all.
 */
export function formatStatsLine(firstDate: string | null, daysSince: number | null): string | null {
  const parts: string[] = [];
  if (firstDate !== null) parts.push(t('stats.since', { date: formatDiveDate(firstDate) }));
  if (isFiniteNumber(daysSince) && daysSince >= 0) {
    const whole = Math.round(daysSince);
    parts.push(
      whole === 0
        ? t('stats.lastDiveToday')
        : whole === 1
          ? t('stats.lastDiveYesterday')
          : t('stats.lastDiveDaysAgo', { count: whole }),
    );
  }
  return parts.length === 0 ? null : parts.join(METADATA_SEPARATOR);
}

/**
 * The muted part of a country row after its count — `dives · deepest 41.2 m`. The noun alone
 * (`countryDives`, declined for the count) because the count is set big beside it; the depth is
 * left out when no dive there recorded one.
 */
export function formatCountryRest(row: CountryRow, system: UnitSystem): string {
  const parts: string[] = [t('stats.countryDives', { count: row.dives })];
  const deepest = formatDepth(row.deepestM, system);
  if (deepest !== null) parts.push(t('figure.deepest', { depth: deepest }));
  return parts.join(METADATA_SEPARATOR);
}

/** The sentence under the depth bands naming the dives that left no max depth to place. */
export function formatNoMaxDepth(count: number): string {
  return t('stats.noMaxDepth', { count });
}

/** The sentence under the country list naming the dives without one, and where one comes from. */
export function formatNoCountry(count: number): string {
  return t('stats.noCountry', { count });
}

/**
 * **The line under the Dives large title** (§0.6) — `128 dives · 96 h 12 min · deepest 41.2 m`
 * — and the one place §3's three Stats figures become words.
 *
 * Every piece comes from the owner that already has it: `formatDiveCount` for the count,
 * `formatTimeUnderwater` for the span, `formatDepth` for the depth (so the figure follows the
 * diver's m/ft exactly as every other depth in the app does — §4.1, and never a second
 * conversion written here), and `METADATA_SEPARATOR` for the middots. What is decided *here*
 * is the order, the word "deepest", and which figures appear at all.
 *
 * **A figure with nothing behind it is omitted, not drawn as an em dash.** That is this
 * module's standing rule — see its top docblock: a formatter returns null "so it can omit the
 * element entirely, never a placeholder like '— m'" — and it is what every other middot list
 * in the app already does (`formatCylinderSpec`, `formatPlaceTokens`, a dive row's metadata).
 * The em-dash convention the form and the dive row use is for a **labelled row**, which is
 * drawn whether or not it holds a value and therefore needs something in the slot; this line
 * reserves no slots. So a logbook whose dives record no durations reads `28 dives · deepest
 * 18.0 m`, and one that records nothing at all reads `28 dives`.
 *
 * **The count is always present**, including `0 dives`. On the empty logbook that line is not
 * decoration: it is the whole of what tells "the logbook has been read and holds nothing"
 * apart from "the logbook has not answered yet" (§10, M1h), so it may never be the figure that
 * drops out. Every live dive counts since #40, a dive written ahead included, so `0 dives` means
 * exactly an empty logbook.
 *
 * The depth takes **no band colour**, and the caller's style is where that is enforced (§0.6's
 * `divesSummary`). §0.1 makes colour encode depth and §0.6 makes a dive's depth the anchor of
 * its row — but this figure is an aggregate over a whole logbook, and a single band colour
 * would be a claim about a set no one band is true of.
 *
 * **This line is the one in the app that WRAPS, so it is also the one that has to say where**
 * (M1m). §0.6 caps the Dives header's column at the floating capsule's leading edge, which is
 * about 253 pt on an iPhone 17 Pro — the sheet's own `128 dives · 96 h 12 min · deepest 41.2 m`
 * needs 276, so it takes two lines, and the sheet draws them as `128 dives · 96 h 12 min ·`
 * above `deepest 41.2 m`. Left to ordinary spaces it does not break there: the wrap lands
 * wherever the width runs out, which was seen on the simulator as `… · deepest 41.2` above a
 * line holding nothing but `m`, and one word earlier at the sheet's own example. Either way a
 * figure loses its unit or its label, which is a worse line than the one the cap prevents.
 *
 * So **a figure is one unbreakable unit and the middots are the only break opportunities**:
 * every space INSIDE a figure is U+00A0. That is a rule about the line rather than about any one
 * string, so it holds for `1 dive · 47 min`, for feet, and for §0.5's Czech, which is 20–30 %
 * longer and is the case that wraps first.
 *
 * It belongs here rather than in `formatDiveCount` and friends because those figures are read
 * inside rows that do not wrap, where a non-breaking space would be an invisible difference
 * with no consequence — and §4.1's rule is that a shared owner keeps the shared meaning. What
 * is specific to the header is that the line has a measure.
 *
 * **And the middot travels with the figure in front of it** (`WRAPPING_SEPARATOR`, M3f). M1m
 * settled *whether* the line may break inside a figure and left *which side of the break the
 * middot lands on* to the platform, which takes the last opportunity that fits — so the header
 * could and did fold as `128 dives · 96 h 12 min` above `· deepest 41.2 m`, a second line opening
 * with what reads as a bullet in a list rather than the tail of a sentence. M3e measured that on
 * `formatMapSummary` and fixed it there, recording the Dives header as the same defect left
 * standing because M1m had chosen its separator deliberately. It had — for the half of the
 * question it was answering. The line still has somewhere to fold, because the space *after* the
 * middot is still ordinary; it simply cannot fold in front of one.
 */
export function formatLogbookSummary(stats: LogbookStats, system: UnitSystem): string {
  const parts: string[] = [formatDiveCount(stats.dives)];

  const underwater = formatTimeUnderwater(stats.minutes);
  if (underwater !== null) parts.push(underwater);

  const deepest = formatDepth(stats.deepestM, system);
  if (deepest !== null) parts.push(t('figure.deepest', { depth: deepest }));

  return parts.map((figure) => figure.replace(/ /gu, NON_BREAKING_SPACE)).join(WRAPPING_SEPARATOR);
}

/**
 * What a dive is called when it has no name of its own. Exported so `groupIntoTrips`
 * (domain/trips.ts) can title an unplaced TRIP with the same words a row uses for an
 * unplaced dive — the words are shared; the rules that reach them are not (see below).
 *
 * **A function since M3g, and it had to become one.** As a `const` its value was fixed when
 * the module was first imported — before any diver has chosen a language, and for ever
 * afterwards — so a screen switched to Czech would have gone on saying "Unnamed site" until
 * the app was killed. Every string in this file that used to be a constant is a call for the
 * same reason; there is nothing else to read into the shape.
 */
export function unnamedSite(): string {
  return t('place.unnamedSite');
}

/**
 * What a **catalogue centre** is called when its row carries no name (M3c) — the centres
 * directory's rows, and the heading of a centre's own page.
 *
 * `unnamedSite`'s sibling and deliberately a separate string rather than a shared "Unnamed"
 * with the noun appended: §0.5's Czech runs 20–30 % longer and declines both nouns, so the two
 * are two strings to translate rather than one string plus a rule about grammar.
 *
 * **It is not `diveSiteLabel`'s fallback moved**, and the difference is which object has no
 * name. That function answers "what is this DIVE called" and falls back through the dive's own
 * centre before reaching `unnamedSite`; this names a `dive_centers` ROW, which has only a name
 * to lose. §5 asks a new centre for a name and nothing else, so this is an edge — but the column
 * is nullable in both databases (§6, so §7's one-transaction push can never reject a diver's
 * whole sync over one row), and a row with no name can arrive in a pull.
 */
export function unnamedCenter(): string {
  return t('place.unnamedCenter');
}

/**
 * What a dive is CALLED on screen: its site, or its centre when no site was recorded, or
 * `unnamedSite()`'s words when it has neither. The single owner of that choice — `DiveRow.tsx`'s
 * site line, `DiveDetailScreen.tsx`'s hero heading, and anything added later.
 *
 * This exists because the two call sites each answered it themselves and had already
 * drifted: the row showed "Unnamed site" for a dive with no site name while that same
 * dive's detail page rendered no title at all, so a diver could tap a named row and land on
 * a heading-less screen. Neither may keep its own copy.
 *
 * Site first, because that is the name a diver recognises a dive by — "Blue Hole", not the
 * shop that took them there. Always a string, never null: a row or a hero with no heading
 * is a blank line, which is the defect itself.
 *
 * Deliberately NOT the same rule as `tripKeyOf` (domain/trips.ts), which is centre-first
 * and may be null. That one is a grouping KEY, where the centre is what stays constant
 * across a trip's several sites and where "no place recorded" has to stay distinguishable
 * from every real place — a key that fell back to these words would merge unplaced dives
 * with any dive someone actually named "Unnamed site". This one is a display LABEL that
 * must always produce text. The two look similar and answer different questions; do not
 * "unify" them.
 */
export function diveSiteLabel(dive: Pick<Dive, 'siteName' | 'centerName'>): string {
  return dive.siteName ?? dive.centerName ?? unnamedSite();
}

/**
 * What a certification card is called when it names nothing at all.
 *
 * `unnamedSite`'s sibling one object over, and it exists for the same reason: a row with no
 * heading is a blank line, which is worse than a placeholder. It is reachable even though
 * `certificationRefusal` (domain/certifications.ts) will not let a diver *author* such a card
 * — §6 makes every column nullable, so `pull_changes` can deliver one from another client, and
 * everything that reads a wallet has to tolerate what the editor will not write.
 */
export function untitledCertification(): string {
  return t('certification.untitled');
}

/**
 * What a card is CALLED on screen: its agency and its course, whichever of them it has.
 *
 * "PADI Rescue Diver" is how a diver says it out loud, so it is one line rather than two
 * fields; the agency leads because it is the shorter and more constant half, and because a
 * column of wallet rows then lines up by agency without anything being tabulated.
 *
 * `diveSiteLabel`'s contract exactly — always a string, never null — and it is the same kind
 * of rule: the single owner of "what do we call this row", so the wallet list and the editor
 * cannot drift the way a dive row and its detail once did ("Unnamed site" in the list and
 * nothing at all on the detail).
 */
export function certificationLabel(
  certification: Pick<Certification, 'agency' | 'course'>,
): string {
  const parts = [certification.agency, certification.course].filter(
    (part): part is string => part !== null && part.trim() !== '',
  );
  return parts.length === 0 ? untitledCertification() : parts.join(' ');
}

/**
 * The second line of a wallet row: the card number and what its dates say, middot-separated
 * (`METADATA_SEPARATOR`, §0.6's row metadata) — or `null` when the card has nothing to add
 * beyond its own name.
 *
 * **Null rather than an em dash, and that is §3's own distinction rather than an
 * inconsistency with the Stats screen.** M3a gives a dash to a screen with a *fixed
 * inventory*, where a missing row would read as a screen that failed. This is a list whose
 * rows vary with what a diver recorded — the dive detail's case — and an
 * empty second line under a name reads as a value that failed to load.
 *
 * **The expiry is a fact, never a nudge.** A card past its date reads `expired 3 Mar 2024`
 * and nothing else happens: no colour (§0.1 spends hue on depth alone), no icon, no banner.
 * §3 gives *currency* — days since your last dive, the refresher nudge — to the **Stats**
 * screen, which is where a sentence telling a diver to go and do something belongs; a wallet
 * is a record of what they hold. `certificationExpiry` (domain/certifications.ts) decides
 * whether the card has run out, including that a card expiring today has not.
 */
export function formatCertificationSummary(
  certification: Pick<Certification, 'cardNumber' | 'issuedOn' | 'expiresOn' | 'neverExpires'>,
  expiry: ExpiryState | null,
): string | null {
  const parts: string[] = [];
  const number = certification.cardNumber?.trim() ?? '';
  if (number !== '') parts.push(t('certification.cardNumber', { number }));
  if (certification.issuedOn !== null) {
    parts.push(t('certification.issued', { date: formatDiveDate(certification.issuedOn) }));
  }
  if (certification.expiresOn !== null) {
    // Present tense for a card that is still good, past tense for one that is not — and
    // nothing at all when `certificationExpiry` could not tell, since a date this build cannot
    // read is still the diver's and is shown as it stands rather than judged. Two whole keys
    // rather than one with the verb interpolated: Czech says *platí do* against *platnost
    // skončila*, which is not one sentence with a word swapped.
    const date = formatDiveDate(certification.expiresOn);
    parts.push(
      expiry === 'expired' ? t('certification.expired', { date }) : t('certification.expires', { date }),
    );
  } else if (certification.neverExpires) {
    // #144: a fact the diver set, said where the date would go and as plainly. A row holding both
    // comes from no client of ours, and the date is what is shown then, above.
    parts.push(t('certification.noExpiry'));
  }
  return parts.length === 0 ? null : parts.join(METADATA_SEPARATOR);
}

/**
 * How many dives, as a phrase: "1 dive", "3 dives". The single owner of that singular/plural
 * choice, because many lines say it — the summaries and meta lines in this file, and a day
 * strip's own sentence (DayStrip.tsx, "18 Aug 2026 · 2 dives, no times"), which once carried an
 * inline copy. English needs one comparison;
 * Czech needs **four** forms and does not split on `=== 1`, so a second copy would have been a
 * second place to find and fix. i18next picks the form (`count.dives`, src/i18n); nothing here
 * compares a count with anything.
 *
 * Takes and returns non-null, unlike every formatter above: `count` is something the app
 * counts (an array length), never a nullable field read back out of the database, so there
 * is no absent case to thread through. The guards above exist for stored values; this has
 * none. **Which also means Czech's `many` — the fractional form — is unreachable from any
 * caller in this app**; it is written in `cs.ts` because the rule has four branches, and it is
 * exercised directly by that file's own tests.
 */
export function formatDiveCount(count: number): string {
  return t('count.dives', { count });
}

/**
 * How many catalogue sites, as a phrase: "1 site", "3 sites" — `formatDiveCount`'s sibling above,
 * and `formatCenterCount`'s one table over. English needs one comparison and Czech needs four
 * forms (§0.5), which is the whole reason a plural lives in this module rather than in a template
 * literal on a screen.
 *
 * **Exported since M3f**, when the sites directory became its second caller — the Map tab's
 * summary line below was the first and the only one while the word appeared once in the app.
 */
export function formatSiteCount(count: number): string {
  return t('count.sites', { count });
}

/**
 * The line under a directory's title while the device's first download runs (#106), in the Map's words
 * (#158): what has landed so far and that more is coming, or that it is coming when nothing has. `places` is
 * the count as it will read once all of it is here, or null for none yet.
 */
export function formatDownloading(places: string | null): string {
  return places === null ? t('map.downloading') : t('map.stillDownloading', { places });
}

/**
 * **How many readings the profile was drawn from**, as a phrase: "1 sample", "222 samples" —
 * `formatDiveCount`'s and `formatSiteCount`'s sibling above, and the first half of the profile
 * card's caption (profile spec §3), joined to `formatSampleInterval` by the caller.
 *
 * It is a caption on a chart rather than a decoration: §0.4 lets the app draw a curve only
 * from real recorded samples, and how many there were is what tells a diver whether the line
 * they are reading is a dense minute-by-minute record or five points joined up. Stating it is
 * what keeps the drawing honest about its own resolution.
 *
 * Non-null in and out, like the two counts above: this is the length of an array the app is
 * already holding, never a nullable field read back out of the database.
 */
export function formatSampleCount(count: number): string {
  return t('count.samples', { count });
}

/**
 * **How much of one kind of thing is on the map**, as a phrase: `"7 of 24 dives"`, or `"24
 * dives"` when every one of them is drawn.
 *
 * One rule, asked three times by `formatMapSummary` below. It was written out twice before M3e
 * — `formatMyDivesSummary` and `formatCentersSummary` each carried their own copy of the same
 * comparison, and a third copy was exactly what a third population would have added.
 *
 * **The "of" half appears only when the two differ**, because `24 of 24 dives` is a comparison
 * with nothing to say. `known` is what the device holds; `onMap` is what could be drawn.
 *
 * **It hands the template four values for two figures, because the two languages hang the noun
 * on different numbers** (M3h — M3g found this and left it here). English writes *7 of 24 dives*
 * and the noun goes with the total. Czech cannot: *z* governs the genitive, so a nominative
 * count phrase dropped in after it reads `1 z 2 lokality` where the language wants `ze 2
 * lokalit` — the composed count phrase that reads wrong and passes every test. Czech therefore
 * writes *7 ponorů z 24*, with the noun on `onMapCount` and nothing but a numeral after the
 * preposition.
 *
 * So both spellings of the pair are offered and each resource file takes the one its grammar
 * needs. `count` is the total, and it is here only so Czech's `few` can vocalise `z` to `ze`;
 * English holds no plural forms of this key at all and i18next falls back to the bare one,
 * which is what keeps the English sentence byte-identical to the one that shipped.
 *
 * **This still has exactly one owner of the plural.** `count` (the callback) is
 * `formatDiveCount` and its siblings either way; nothing here counts anything or compares a
 * count with 1.
 */
function formatCoverage(onMap: number, known: number, count: (value: number) => string): string {
  if (onMap >= known) return count(onMap);
  return t('figure.coverage', {
    onMap,
    total: count(known),
    onMapCount: count(onMap),
    count: known,
  });
}

/**
 * **The line under the Map tab's title: what is on this map, one clause per kind the diver has
 * switched on** — `"7 of 24 dives · 12 of 30 sites · 1 of 5 centres"`, or `null` when nothing is
 * switched on at all.
 *
 * ── Why this is one function and its three predecessors were three (M3e) ───────────────────
 *
 * §3's layers were a mode until M3e, so the line described one population and named it:
 * `Your dives · 3 sites · 7 of 24 dives on the map`, `Community · 12 sites`, `Dive centres · 1 of
 * 12 on the map`. M3c measured what happens when a mode's line meets a mixed population — the
 * header read `Community · 3 sites` over one site and two centres, which is a sentence with no
 * way to read it off the map — and the brief for this task made that failure the problem to
 * solve rather than an argument against solving it.
 *
 * **The fix is that every clause names its own noun**, so there is no leading label left for the
 * line to get wrong: `dives`, `sites` and `centres` are three words a diver already has, in
 * `MAP_MARK_KINDS`' own order, and a clause is present exactly when its marks are.
 *
 * **A kind with no answer yet contributes nothing** — `null` rather than a zero — because a read
 * that has not landed and a catalogue that is empty are the same `[]` (§10: a screen with no
 * answer must not state one). A kind that HAS landed and holds nothing contributes `0 sites`,
 * which is the honest report of a filter the diver switched on and that has nothing behind it;
 * `MapScreen` draws the sentence explaining *why* only when the map is otherwise empty, since a
 * paragraph about an empty catalogue over a map full of the diver's own dives is a reproach for
 * something they did not do.
 *
 * ── The three figures, and the one word that changed ──────────────────────────────────────
 *
 * **The dives clause dropped the place count and kept the coverage one.** `3 sites` was the
 * number of the diver's own markers, and with the community's sites on the same map that word
 * now belongs to the catalogue — a line saying `3 sites · 12 sites` is two different meanings for
 * one noun in one sentence. The markers are visible and countable; how much of the logbook is
 * missing from them is not, which is why that is the figure worth the space.
 *
 * **"dives", not "pinned dives".** The figure counts every dive at a place the map could
 * position, which is exactly what the badges add up to (`groupDivesByPlace`, domain/
 * mapSites.ts: a site's badge counts your dives there). Since #39 no dive carries a fix of its
 * own, so "pinned" would name nothing; before it, it would have made this line disagree with the
 * numbers drawn beside it.
 *
 * **A centre seldom has a position, by design** (§2.3: a centre inherits its name alone, and the
 * create page's *Set position* is optional), so `1 of 5 centres` is that clause's ordinary
 * shape rather than its exceptional one. Sites are the same story: §5 asks a new site for a name,
 * and its position is the pin the diver set on the map page, when they set one (the dive's own pin
 * until #39 took that off the dive).
 *
 * **The sites figure counts marks, so a site the diver has dived is not in it** — it is on the
 * map wearing their own badge instead (`sitesWithoutYourMark`, domain/mapSites.ts). The clause
 * therefore reads "site marks drawn, out of sites known", and the places absorbed that way are
 * counted by the dives clause beside it.
 *
 * `formatDiveCount`, `formatSiteCount` and `formatCenterCount` own the three plurals; nothing
 * here counts anything.
 */
export function formatMapSummary(
  dives: MapPopulation | null,
  sites: MapPopulation | null,
  centres: MapPopulation | null,
): string | null {
  const parts: string[] = [];
  if (dives !== null) parts.push(formatCoverage(dives.onMap, dives.known, formatDiveCount));
  if (sites !== null) parts.push(formatCoverage(sites.onMap, sites.known, formatSiteCount));
  if (centres !== null) parts.push(formatCoverage(centres.onMap, centres.known, formatCenterCount));
  if (parts.length === 0) return null;
  // **Where this line is allowed to fold, and the simulator settled both halves of it.** §0.6
  // caps this column at the floating capsule, the capsule holds three glyphs, and three clauses
  // are two lines — so the fold is ordinary rather than theoretical.
  //
  // A clause's own spaces are `NON_BREAKING_SPACE`, which is M1m's rule for the Dives header and
  // stops `4 of 6 sites` being torn in half. That alone was not enough, and the pixels are what
  // said so: with it in place the line still folded as `8 of 11 dives · 4 of 6 sites` above `· 4
  // of 5 centres`, because the space in FRONT of a middot is a break opportunity too and the
  // platform takes the last one that fits. `WRAPPING_SEPARATOR` is the other half — see it for
  // why it is a second constant rather than an edit to the first.
  return parts.map((clause) => clause.replace(/ /gu, NON_BREAKING_SPACE)).join(WRAPPING_SEPARATOR);
}

/**
 * How much of one kind of thing the map is showing. `known` is what the device holds of it;
 * `onMap` is how many of those got a mark.
 *
 * One shape for all three kinds, and three separate **parameters** on `formatMapSummary` rather
 * than a list of `{ kind, population }`: a caller cannot hand the sites figure to the centres
 * clause when each clause has its own named argument, and a mixed-up figure is the exact defect
 * a line describing three populations at once could otherwise ship green.
 */
export interface MapPopulation {
  readonly onMap: number;
  readonly known: number;
}

/**
 * **What a screen reader announces for one mark on the map** — `"Blue Hole, 2 dives"`, `"Vis,
 * dive site"`, `"Ponorka, dive centre"`.
 *
 * Three functions rather than one taking a kind, on `formatMapSummary`'s reasoning one object
 * over: they are three different sentences about three different nouns, and the dive one is the
 * only one with a figure in it.
 *
 * **It names the KIND, and since M3e it has to** (`components/DiveMap.tsx`). Three kinds are on
 * one map at once and what tells them apart by eye is a shape — an ink pill with a numeral, a
 * square with a `storefront`, a hollow dot (issue #84) — none of which a screen reader can see. Before the filter each layer drew one kind and
 * the summary line above said which, so a bare name was the whole truth; now a bare `Ponorka`
 * would be a mark whose kind is unknowable and whose press does something (`/center/…`) that the
 * two marks beside it do not.
 *
 * A comma rather than `METADATA_SEPARATOR`, because this is a sentence to be *spoken* and not a
 * line of figures to be read — `ReorderControls`' `rowLabel` makes the same split with its
 * parentheses (§4.1's near-duplicates: those three all display, these three speak).
 */
export function formatDiveMarkLabel(place: string, dives: number): string {
  return `${place}, ${formatDiveCount(dives)}`;
}

export function formatSiteMarkLabel(name: string): string {
  return t('place.siteMark', { name });
}

export function formatCenterMarkLabel(name: string): string {
  return t('place.centerMark', { name });
}

/**
 * How many centres, as a phrase: "1 centre", "12 centres" — `formatDiveCount`'s sibling, and
 * exported for the same reason it is: two callers (the centres directory's own line and the map
 * layer's summary below), English needs one comparison and Czech needs four forms (§0.5), so the
 * plural lives here rather than in a template literal on a screen.
 */
export function formatCenterCount(count: number): string {
  return t('count.centres', { count });
}

/**
 * **A centre's second line in the directory** — `"Croatia · 3 dives"`, or null when neither half
 * has anything behind it.
 *
 * The two halves come from two different places and that is what makes the line worth having:
 * the country is what the *catalogue* knows about the shop, the count is what the *diver's own
 * logbook* says about it, and a directory of community centres is only interesting where those
 * two meet. `formatDiveCount` owns the plural.
 *
 * **A centre the diver has never dived with shows no count, rather than `0 dives`.** That is this
 * module's standing rule (a figure with nothing behind it is omitted, never drawn as a
 * placeholder) doing real work here rather than being merely observed: most rows in a community
 * catalogue are shops this diver has never used, and a column of noughts would be the list
 * telling the diver something they already know, once per row, in the slot where the interesting
 * rows say something.
 *
 * The centre's own page is the other answer and deliberately differs: there `formatSiteSummary`
 * always states the count, because a page opened to ask "what did I do with this shop" must
 * answer even when the answer is none.
 *
 * Null rather than `''`, so a caller draws no line at all instead of an empty one — the same
 * contract `formatSiteFacts` and `formatCylinderSpec` keep.
 */
export function formatCenterRow(
  center: Pick<DiveCenter, 'country' | 'status' | 'rejectedAt' | 'createdBy' | 'dirty'>,
  dives: number,
  viewer: PlaceViewer,
): string | null {
  const parts: string[] = [];
  const state = formatPlaceStateWord(placeStateOf(center, viewer));
  if (state !== null) parts.push(state);
  if (center.country !== null && center.country !== '') parts.push(center.country);
  if (dives > 0) parts.push(formatDiveCount(dives));
  return parts.length === 0 ? null : parts.join(METADATA_SEPARATOR);
}

/**
 * **A site's second line in the directory** (M3f) — `"CZ · Shore · Fresh · Quarry · 42.0 m ·
 * 3 dives"`, or null when neither half has anything behind it.
 *
 * **`formatCenterRow`'s deliberate near-duplicate, and §4.1 requires it to say what it answers
 * differently.** That one has one catalogue fact to state, because §6 gives a centre a `website`
 * and a country and nothing else a directory row could carry. A site has four more — `entry`,
 * `salinity`, `water_body` and its own `max_depth_m` — and they are the reason a diver opens a
 * catalogue of rocks at all. So the two rows are the same shape over different content, which is
 * exactly the difference §6 draws between the two tables, and unifying them would mean picking one
 * table's facts for both.
 *
 * **The facts half is `formatSiteFacts` and is never re-listed here.** The Map's sheet says the same
 * facts in a line for one place standing alone (`formatSiteGlance`), from the same words.
 *
 * **A site the diver has never dived shows no count, rather than `0 dives`** — this module's
 * standing rule (a figure with nothing behind it is omitted, never drawn as a placeholder) doing
 * real work: most rows in a community catalogue are places this diver has never been, and a column
 * of noughts would be the list telling them something they already know, once per row, in the slot
 * where the interesting rows say something. The site's own **page** is the other answer and
 * deliberately differs: there `formatSiteSummary` always states the count, because a page opened
 * to ask "what have I done here" must answer even when the answer is none.
 *
 * Null rather than `''`, so a caller draws no line at all instead of an empty one — the contract
 * `formatSiteFacts` and `formatCenterRow` already keep.
 *
 * **First in the line, research's mark** (#93, strip 5): the facts half leads with it, and this row
 * has no provenance word for it to follow — `unconfirmed · CZ · Shore · 3 dives`.
 */
export function formatSiteRow(
  site: SiteFactsSource,
  dives: number,
  system: UnitSystem,
  viewer: PlaceViewer,
): string | null {
  const facts = formatSiteFacts(site, system, viewer);
  const parts: string[] = facts === null ? [] : [facts];
  if (dives > 0) parts.push(formatDiveCount(dives));
  return parts.length === 0 ? null : parts.join(METADATA_SEPARATOR);
}

/** **A group's heading on the page of what the diver added** (#150), with its count: *Only yours · 5*. The
 * words are the state card's titles, so a place's page and this list never name one state two ways. */
export function formatAddedGroupTitle(state: PlaceState, count: number): string {
  const title = state === 'public' ? t('added.public') : t(`placeState.title.${state}`);
  return `${title}${METADATA_SEPARATOR}${count}`;
}

/** How many places the diver added, each kind in its own words: *9 sites · 2 centres*; null for none. */
export function formatAddedCount(places: readonly AddedPlace[]): string | null {
  const sites = places.filter((place) => place.kind === 'site').length;
  const centres = places.length - sites;
  return metaLine([sites === 0 ? null : formatSiteCount(sites), centres === 0 ? null : formatCenterCount(centres)]);
}

/**
 * **A row's line on that page**: *site · no position · HR · Boat · 24.0 m · 2 dives*. What the place's own
 * list says of it, after its kind, because sites and centres stand together there, and without its state,
 * which the heading has said. *No position* is said because nobody else can be shown a place without one
 * (§5); a place that has one says nothing of it, as nowhere else does.
 */
export function formatAddedPlace(added: AddedPlace, dives: number, system: UnitSystem): string | null {
  return metaLine([
    t(`added.kind.${added.kind}`),
    added.hasPosition ? null : t('added.noPosition'),
    ...(added.kind === 'site' ? siteFactParts(added.place, system) : [added.place.country]),
    dives > 0 ? formatDiveCount(dives) : null,
  ]);
}

/**
 * §7.5's quiet indicator, in words: "3 changes waiting to sync", or **null when there is
 * nothing waiting**.
 *
 * Null rather than "0 changes waiting to sync", which is this module's standing rule (a figure
 * with nothing behind it is omitted, never drawn as a placeholder) and is also what makes the
 * indicator quiet: on a device that is up to date there is no line at all, so the only thing
 * the diver ever sees here is a fact worth their attention.
 *
 * **"changes", not "dives", and the word is load-bearing.** The count is rows across all the
 * synced tables (`cloud/sync.ts`), so a certification and a site created on the boat are in
 * it. §7.4's adoption sentence goes the other way — it counts *dives* and says so — for the
 * matching reason: a number that says "dives" must be dives. Saying "3 dives waiting" over a
 * count that includes a site would be a sentence a diver could go and disprove.
 *
 * Nothing here says *why* they are waiting, and that is deliberate: a diver on a boat is not
 * being told about a failure (§1, "sync failures never block logging"), they are being told
 * what is true — the account has not got these yet, and it will.
 */
export function formatPendingChanges(count: number): string | null {
  if (count <= 0) return null;
  return t('count.changesWaiting', { count });
}

/**
 * The twelve months, as keys rather than as words — **and written out rather than built from
 * `` `date.month.${n}` ``**, because a computed key is a key the compiler cannot check and this
 * function's whole failure mode is rendering a key on screen.
 *
 * What the key holds differs sharply between the two languages, which is the point of putting
 * it in the resource file at all: English writes an abbreviated NAME (`Aug`) and Czech a
 * NUMERAL (`8`), with `date.long` supplying each language's own punctuation around it. A Czech
 * month name would have to be genitive — *16. srpna 2026* — which is correct, longer, and a
 * decision the resource file records so it can be changed there and only there.
 */
const MONTH_KEYS = [
  'date.month.jan', 'date.month.feb', 'date.month.mar', 'date.month.apr',
  'date.month.may', 'date.month.jun', 'date.month.jul', 'date.month.aug',
  'date.month.sep', 'date.month.oct', 'date.month.nov', 'date.month.dec',
] as const satisfies readonly TranslationKey[];

/**
 * A dive's `date` for display, e.g. "16 Aug 2026".
 *
 * Deliberately never hands the stored string to `new Date()`. A bare
 * `new Date('2026-01-01')` parses as UTC midnight, and in any timezone
 * west of Greenwich `toLocaleDateString` on that value renders 31 Dec
 * 2025 — a real dive silently moved to the wrong year on screen. This
 * instead reads the year, month, and day back out of the string itself,
 * which sidesteps the problem entirely rather than working around it:
 * there is no Date object built from the stored value, so there is
 * nothing for a timezone (or locale/ICU support on-device) to shift.
 *
 * `date` is required on every dive (DESIGN.md §6) and the write boundary
 * in db/dives.ts canonicalises it before it is ever stored, but this is
 * the display boundary, not that one — it does not get to assume the
 * value in front of it is clean (a hand-edited row, a future migration).
 * isCalendarDate, datetime.ts's single owner of what a valid date string
 * looks like, is what actually decides that; an uninterpretable value is
 * handed back unchanged rather than an invented date, the same
 * never-block-never-invent stance datetime.ts itself takes at the write
 * boundary.
 */
export function formatDiveDate(date: string): string {
  if (!isCalendarDate(date)) return date;
  const [yearStr, monthStr, dayStr] = date.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);
  const monthKey = Number.isInteger(month) ? MONTH_KEYS[month - 1] : undefined;
  // isCalendarDate has already proven `date` names a real calendar date in
  // canonical YYYY-MM-DD form, so this split always yields three integers
  // and month is always 1-12 in practice. The guard below doesn't lean on
  // that holding after some future edit to either function — same
  // reasoning datetime.ts itself gives for re-checking Number.isInteger
  // after a regex that already looks like it guarantees it.
  if (!Number.isInteger(year) || !Number.isInteger(day) || monthKey === undefined) return date;
  // The whole shape of the date is the pattern's, not this function's: `16 Aug 2026` and
  // `16. 8. 2026` are one call apart, and `domain/trips.ts` reads the day, the month and the year
  // back out of whatever comes out (`16`, `Aug`, `2026` / `16.`, `8.`, `2026`) rather than re-splitting
  // the stored string.
  return t('date.long', { day, month: t(monthKey), year });
}

/**
 * Entry time and computed exit, e.g. "09:30 – 10:14" (en dash). Delegates
 * the exit-time arithmetic to derived.ts's timeOut rather than
 * recomputing it — see that module for why a duration of a day or more
 * refuses instead of wrapping into a plausible-looking clock time.
 */
export function formatTimeRange(timeIn: string | null, durationMin: number | null): string | null {
  if (timeIn === null) return null;
  const exit = timeOut(timeIn, durationMin);
  return exit === null ? timeIn : `${timeIn} – ${exit}`;
}

/**
 * Categorical fields — entry, salinity, water body, cylinder material, rig configuration,
 * weather, visibility, suit, weighting feel and each place token — are stored as the closed
 * lowercase vocabulary `domain/types.ts` declares: the database's vocabulary, not the diver's.
 * This module is the one other place a stored value becomes a displayed string in this app, so
 * that is where the words live, rather than each screen translating inline.
 *
 * **Until M3g one shared `capitalize` covered all of them, and the reason it could is exactly
 * what translation took away.** Every member of those unions is a single lowercase English
 * word, so `shore` → `Shore` needed no table and a union that grew a member needed no edit.
 * `Břeh` cannot be derived from `shore`, so the table comes back — and comes back with §4.1's
 * safeguard attached: `en.ts` and `cs.ts` declare each group `satisfies Record<Entry, string>`,
 * so adding a value to a vocabulary is a **compile error in both languages** until somebody
 * names it. That is a stronger tie than `capitalize` ever had, which quietly invented a word.
 *
 * `capitalize` survives for the one job that is not translation — see `vocabularyWord` below.
 */
function capitalize<T extends string>(value: T): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

/**
 * **Whether this build has a word for a stored value at all**, which is the guard every
 * formatter below needs and none of them needed before.
 *
 * §10 rules that a value from a client this build does not know is **stored and flagged, never
 * rejected** — so `dive.entry` is typed `Entry` and can hold `'jetty'` at runtime, delivered by
 * §7's pull. `capitalize` handled that invisibly and well: an unknown token rendered as
 * `Jetty`. A lookup does not — i18next returns the KEY for a key it has no string for, so the
 * same dive would have put the literal text `vocabulary.entry.jetty` on screen. That is the one
 * regression translating this family could introduce, and this is where it is closed: a known
 * value gets its word, an unknown one gets `capitalize`'s old behaviour, and §1's "never block"
 * holds either way.
 *
 * The membership list is the vocabulary itself (`domain/types.ts`), never a second list here.
 */
function known<T extends string>(values: readonly T[], value: T): boolean {
  return (values as readonly string[]).includes(value);
}

/** How the diver entered the water, e.g. "Shore" — a dive's one way in. A site's are a set, and
 * `formatPlaceTokens('entry', …)` reads them through the same word (`formatPlaceToken`). */
export function formatEntry(entry: Entry | null): string | null {
  if (entry === null) return null;
  return formatPlaceToken('entry', entry);
}

/** The vocabularies a place's token sets are drawn from, as `en.ts`/`cs.ts` name them — a site's
 * `entry` among them since #31 made it a set, read in the words a dive's one entry reads. */
export type PlaceTokenSet = 'services' | 'agencies' | 'siteTypes' | 'entry';

const PLACE_TOKEN_VALUES: Record<PlaceTokenSet, readonly string[]> = {
  services: SERVICE_VALUES,
  agencies: AGENCY_VALUES,
  siteTypes: SITE_TYPE_VALUES,
  entry: ENTRY_VALUES,
};

/** One token of a place's set as its word, e.g. "SDI/TDI" — or `capitalize`'s guess for a token a
 * newer client wrote, never the literal key (`known`'s note). */
export function formatPlaceToken(set: PlaceTokenSet, token: string): string {
  return known(PLACE_TOKEN_VALUES[set], token)
    ? t(`vocabulary.${set}.${token}` as TranslationKey)
    : capitalize(token);
}

/**
 * A place's token set on one line, e.g. "Nitrox · Rental", in the array's own order, read through
 * `wordsOf` (domain/words.ts). `null` when no word is left, as for `[]`.
 */
export function formatPlaceTokens(set: PlaceTokenSet, tokens: unknown): string | null {
  const words = wordsOf(tokens).map((token) => formatPlaceToken(set, token));
  return words.length === 0 ? null : words.join(METADATA_SEPARATOR);
}

/**
 * A wreck's name and the year it sank on one line, e.g. "Teti · sunk 1930" — either half alone
 * when the other is missing, `null` when both are. The year goes in as `String(year)`, never
 * through `figure`: Czech groups a four-digit number (`1 930`), and a year is not a quantity.
 */
export function formatWreck(name: string | null, year: number | null): string | null {
  const parts: string[] = [];
  if (name !== null && name.trim() !== '') parts.push(name.trim());
  if (year !== null) parts.push(t('site.sunk', { year: String(year) }));
  return parts.length === 0 ? null : parts.join(METADATA_SEPARATOR);
}

/** A site's other names on one line, e.g. "Teti wreck · Vrak Teti", read through `altNamesIn` (a
 * list from another client's build may hold anything); `null` when none is left. */
export function formatAltNames(names: readonly unknown[]): string | null {
  const clean = altNamesIn(names);
  return clean.length === 0 ? null : clean.join(METADATA_SEPARATOR);
}

/** The level a site suits, e.g. "Open Water". */
export function formatSuitableFor(value: SuitableFor | null): string | null {
  if (value === null) return null;
  return known(SUITABLE_FOR_VALUES, value) ? t(`vocabulary.suitableFor.${value}`) : capitalize(value);
}

/** The water's salinity, e.g. "Fresh". Two values since M1h — `brackish` went (§10). */
export function formatSalinity(salinity: Salinity | null): string | null {
  if (salinity === null) return null;
  return known(SALINITY_VALUES, salinity) ? t(`vocabulary.salinity.${salinity}`) : capitalize(salinity);
}

/** The kind of water body, e.g. "Quarry". */
export function formatWaterBody(waterBody: WaterBody | null): string | null {
  if (waterBody === null) return null;
  return known(WATER_BODY_VALUES, waterBody) ? t(`vocabulary.waterBody.${waterBody}`) : capitalize(waterBody);
}

/**
 * The rig a cylinder is part of, e.g. "Twinset".
 *
 * The replacement for `formatCount`, which M1h deleted with the `count` field it formatted.
 * A rig is a name, not a number, so this joins the capitalising family above rather than
 * keeping the numeral formatter's shape — which changed what the cylinder summary line says.
 */
export function formatConfiguration(configuration: Configuration | null): string | null {
  if (configuration === null) return null;
  return known(CONFIGURATION_VALUES, configuration) ? t(`vocabulary.configuration.${configuration}`) : capitalize(configuration);
}

/**
 * The weather above the dive, e.g. "Cloudy".
 *
 * **No special case for any member, and that is the point.** This function used to carry a
 * paragraph explaining that `partly` renders as "Partly" — half a phrase, since a diver means
 * *partly cloudy* — and that the chip row supplied the missing word by having "Cloudy" beside
 * it. The explanation was sound and the conclusion was wrong: a value that only means
 * something because of what stands next to it means nothing when it is read back alone, in a
 * search result, or by a screen reader. §10 changed the SCALE rather than teaching the
 * formatter a lookup table for one string — `cloudy` and `overcast` are the two cloud levels
 * now, both single words that mean themselves. The vocabulary is the source
 * (`WEATHER_VALUES`, domain/types.ts); nothing about the weather is decided here.
 */
export function formatWeather(weather: Weather | null): string | null {
  if (weather === null) return null;
  return known(WEATHER_VALUES, weather) ? t(`vocabulary.weather.${weather}`) : capitalize(weather);
}

/**
 * The visibility a diver judged, e.g. "Average" — the scale, not `visibilityM`'s distance.
 *
 * Two formatters for one subject, and §10 records that as intended rather than as a
 * duplicate: nobody measures visibility, so the scale is the primary and the metres are an
 * optional refinement. `formatDepth` is what renders the other half.
 */
export function formatVisibility(visibility: Visibility | null): string | null {
  if (visibility === null) return null;
  return known(VISIBILITY_VALUES, visibility) ? t(`vocabulary.visibility.${visibility}`) : capitalize(visibility);
}

/** The exposure suit worn, e.g. "Semidry". */
export function formatSuit(suit: Suit | null): string | null {
  if (suit === null) return null;
  return known(SUIT_VALUES, suit) ? t(`vocabulary.suit.${suit}`) : capitalize(suit);
}

/**
 * How the weighting felt, e.g. "Over" — the judgement beside `weightsKg`'s number, and the
 * sharper of §10's two number-plus-judgement pairs: "6 kg" means nothing on its own, and
 * "6 kg, and I was over" is the fact a diver uses to dial in the next dive.
 */
export function formatWeightsFeel(weightsFeel: WeightsFeel | null): string | null {
  if (weightsFeel === null) return null;
  return known(WEIGHTS_FEEL_VALUES, weightsFeel) ? t(`vocabulary.weightsFeel.${weightsFeel}`) : capitalize(weightsFeel);
}

/**
 * One "on this dive" feature as its word (#63): a site type through the site's own words, so the
 * tile and the site page agree, *Night* and *Training* from `vocabulary.diveFeatures`.
 *
 * `null` for a token this build does not know — a newer client's feature is stored and flagged
 * (§10), never drawn, so there is no capitalised guess to show.
 */
export function formatFeature(token: string): string | null {
  if (known<string>(SITE_TYPE_VALUES, token)) return formatPlaceToken('siteTypes', token);
  if (token === 'night' || token === 'training') return t(`vocabulary.diveFeatures.${token}` as TranslationKey);
  return null;
}

/**
 * What a cylinder is made of, e.g. "Steel".
 *
 * The fifth member of the set above, and it arrives late because the rule was written
 * twice and had **already drifted on screen**: `DiveFormScreen`'s option chips carried a
 * private `materialLabel` that produced "Steel"/"Alu", while `DiveDetailScreen` rendered
 * the raw stored `tank.material` — so the same cylinder read "Steel" on the form a diver
 * had just filled in and "steel" on the detail page they landed on. `TankMaterial` is the
 * same closed lowercase vocabulary as `Entry`/`Salinity`/`WaterBody`/`Suit`, the module's
 * own docblock above already claims this file is where a stored value becomes a displayed
 * string, and one shared `capitalize` covers it exactly as it covers the other four.
 */
export function formatTankMaterial(material: TankMaterial | null): string | null {
  if (material === null) return null;
  return known(TANK_MATERIAL_VALUES, material) ? t(`vocabulary.tankMaterial.${material}`) : capitalize(material);
}

/**
 * What a cylinder holds, as the diver would say it: *Air*, *EAN32*, *O₂*, *Trimix 21/35*, or null
 * without an O₂ figure. Helium decides first (any above 0 is trimix), then 21 % with none is air
 * and 100 % is oxygen; every other O₂ is nitrox. EAN and Trimix are the same word in both
 * languages, so only *Air* is translated (#44).
 */
export function formatGasMix(o2Pct: number | null, hePct: number | null): string | null {
  if (!isFiniteNumber(o2Pct)) return null;
  const o2 = figureText(o2Pct);
  if (isFiniteNumber(hePct) && hePct > 0) return `Trimix ${o2}/${figureText(hePct)}`;
  if (o2Pct === 21) return t('gasMix.air');
  if (o2Pct === 100) return O2_LABEL;
  return `EAN${o2}`;
}

/**
 * A cylinder's name on the dive detail: *12 l steel*, *AL80*, or size and material for one no one
 * names (*11 l steel*), then a stored working pressure after the middot (unless a named cylinder's own spec has that pressure). Null without a size —
 * what stands in for it (*Not specified*) is the screen's to say, since it depends on `sizeBasis`.
 */
export function formatCylinderName(tank: Tank, system: UnitSystem): string | null {
  const size = formatVolume(tank.sizeL);
  if (size === null) return null;
  const key = cylinderName(tank);
  let name: string;
  if (key !== null && key.startsWith('AL')) {
    name = key;
  } else {
    const material = key !== null ? namedCylinder(key).material : tank.material;
    name = material === null ? size : t('cylinder.named', { size, material: inlineMaterial(material) });
  }
  // A named cylinder at its own spec's working pressure reads by its name alone.
  if (key !== null && tank.workingBar === namedCylinder(key).workingBar) return name;
  const working = formatPressure(tank.workingBar, system);
  return working === null ? name : `${name}${METADATA_SEPARATOR}${working}`;
}

/** The material as one word inside a name, *steel* rather than the chip's *Steel*. */
function inlineMaterial(material: TankMaterial): string {
  return known(TANK_MATERIAL_VALUES, material)
    ? t(`vocabulary.tankMaterialInline.${material}`)
    : material.toLowerCase();
}

/**
 * The back gas as one line: its cylinder's name, *2 × * before it for a twinset, and for a
 * left/right pair *2 × name · Sidemount*. The *n ×* form is for cylinders that all read the same
 * name; cylinders that differ are listed (*AL80 + 7 l alu · Sidemount*), a size-less one as *Not
 * specified*, so the line never states a size a cylinder does not have. Null when none has a size.
 */
export function formatRig(back: readonly Tank[], system: UnitSystem): string | null {
  const first = back[0];
  if (first === undefined) return null;
  const names = back.map((tank) => formatCylinderName(tank, system));
  if (names.every((name) => name === null)) return null;
  const pair = back.length >= 2 && back.every((tank) => tank.role === 'left' || tank.role === 'right');
  const suffix = pair ? `${METADATA_SEPARATOR}${formatConfiguration('sidemount')}` : '';
  if (back.length === 1) {
    const only = names[0] ?? null;
    return first.configuration === 'twinset' ? `2 × ${only}` : only;
  }
  const same = names.every((name) => name === names[0]);
  const body = same
    ? `${back.length} × ${names[0]}`
    : names.map((name) => name ?? t('field.notSpecified')).join(' + ');
  return `${body}${suffix}`;
}

/**
 * A recent setup as its chip reads it (#44): the back gas's size and mix, then each extra
 * cylinder's mix and role — *12 l · Air*, *AL80 · EAN32*, *2 × 12 l · EAN50 deco*. The size is
 * the cylinder's name without the material word (*2 ×* before a twinset or a sidemount pair, and
 * *Sidemount* after a pair, so it never reads as a twinset; a rig with no size reads by its word),
 * an *Other* cylinder reads by its figure (*11 l*), and a part with nothing to say is left out.
 * Sizes are litres in either unit system.
 */
export function formatSetup(setup: Setup, _system: UnitSystem): string {
  const sizeOf = (tank: Tank): string | null => {
    const key = cylinderName(tank);
    if (key !== null) return key.startsWith('AL') ? key : `${namedCylinder(key).sizeL} l`;
    return formatVolume(tank.sizeL);
  };
  const back = setup.tanks.filter((tank, index) => isBackGas(tank, index));
  const lead = back[0];
  const parts: string[] = [];
  if (lead !== undefined) {
    const names = back.map(sizeOf);
    const same = names.every((name) => name === names[0]);
    const name = names[0] ?? null;
    const pair = back.length >= 2 && back.every((tank) => tank.role === 'left' || tank.role === 'right');
    if (name !== null && same) {
      const count = back.length > 1 ? back.length : lead.configuration === 'twinset' ? 2 : 1;
      parts.push(count > 1 ? `${count} × ${name}` : name);
    } else if (!same) {
      parts.push(names.map((one) => one ?? t('field.notSpecified')).join(' + '));
    }
    // No size to put *2 ×* before: the rig says it. And a sidemount pair always says so, as
    // `formatRig` does, or it reads as a twinset of the same size.
    const rig = pair ? 'sidemount' : name === null && same && lead.configuration === 'twinset' ? 'twinset' : null;
    const rigWord = formatConfiguration(rig);
    if (rigWord !== null) parts.push(rigWord);
    const mix = formatGasMix(lead.o2Pct, lead.hePct);
    if (mix !== null) parts.push(mix);
  }
  setup.tanks.forEach((tank, index) => {
    if (isBackGas(tank, index)) return;
    const mix = formatGasMix(tank.o2Pct, tank.hePct);
    const role = formatTankRole(tank.role, index).toLowerCase();
    parts.push(mix === null ? role : `${mix} ${role}`);
  });
  return parts.join(METADATA_SEPARATOR);
}

/**
 * What a cylinder is for: *Back gas*, *Deco* … A token this build has no word for reads
 * capitalised, as every vocabulary here does. No role past the first cylinder reads *Cylinder 2*.
 */
export function formatTankRole(role: TankRole | string | null, index: number): string {
  if (role === null) return t('field.cylinderNumbered', { number: index + 1 });
  return known(TANK_ROLE_VALUES, role as TankRole) ? t(`vocabulary.tankRole.${role as TankRole}`) : capitalize(role);
}

/**
 * The diver's unit system, "Metric" or "Imperial" — the words the Settings screen (§3) puts
 * on its two chips.
 *
 * It lands here rather than in `format/units.ts` because the split §4.1 draws between the
 * two modules is *what number and which word* versus *what string a diver reads*, and this
 * is the second of those: `unitLabel` one file over answers "what does depth call itself in
 * imperial" (`ft`), which is a fact about the pair; "Imperial" is a name for the system
 * itself, shown to a person choosing between them and to nothing else. Putting it there
 * would also make that module the owner of two different kinds of string.
 *
 * `capitalize`, like the five formatters above it, rather than a two-entry lookup table:
 * `UnitSystem`'s members are single lowercase words exactly as `Entry`'s and `Suit`'s are,
 * and a table would be a second list to keep in step with `UNIT_SYSTEMS` — §4.1's
 * "derive, or tie at compile time". A third system added there would capitalise like the
 * other two instead of silently rendering nothing.
 *
 * Never null: `readUnitSystem` (db/settings.ts) degrades an absent or unreadable preference
 * to `DEFAULT_UNIT_SYSTEM`, so there is no "no system chosen" state for this to describe.
 */
export function formatUnitSystem(system: UnitSystem): string {
  return known(UNIT_SYSTEMS, system) ? t(`vocabulary.unitSystem.${system}`) : capitalize(system);
}

/**
 * **A site's country as a name, in the app's language** - `HR` is *Croatia* or *Chorvatsko*.
 * The code is trimmed and upper-cased (it is stored as ISO 3166-1 alpha-2, but a caption must
 * not break on a stray space); null when there is no code or it names no country. The table is
 * generated (`scripts/gen-country-names.mjs`) because Hermes has no `Intl.DisplayNames`.
 */
export function countryName(code: string | null): string | null {
  if (code === null) return null;
  const key = code.trim().toUpperCase();
  // Any language other than Czech reads the English table, on purpose: it is the one fallback.
  const names = activeLanguage() === 'cs' ? COUNTRY_NAMES.cs : COUNTRY_NAMES.en;
  // `?? null` stays: `noUncheckedIndexedAccess` types the lookup `string | undefined`.
  return Object.hasOwn(names, key) ? (names[key] ?? null) : null;
}


// ---------------------------------------------------------------------------------------------
// The site page's researched detail (#93)
// ---------------------------------------------------------------------------------------------

/** What a site range measures: its own depth, the water's visibility, or the water's warmth. */
export type SiteRangeKind = 'depth' | 'visibility' | 'temperature';

/** Visibility is a distance through water, read in the depth pair's words (m / ft). */
const SITE_RANGE_QUANTITY: Record<SiteRangeKind, Quantity> = {
  depth: 'depth',
  visibility: 'depth',
  temperature: 'temperature',
};

/** A site range end it can show: finite, and for a length not below nothing (`isDisplayableDepth`). */
function siteRangeEnd(value: number | null, kind: SiteRangeKind): value is number {
  if (!isFiniteNumber(value)) return false;
  return kind === 'temperature' || isDisplayableDepth(value);
}

/**
 * **A place's figure as a span — `5–30 m`, `10–25 m`, `23–28 °C`** — or the one figure when only one
 * end is known or both read alike, and `null` with neither.
 *
 * A catalogue figure is no gauge reading, so it is **never padded**: `42 m`, not the `42.0 m` a
 * dive's depth reads to — `formatDepthBandRange`'s argument for a band boundary, and how the board
 * draws every site range. It is still read to the pair's own precision (one decimal metric, whole
 * feet) in the diver's units, the unit once after the pair, the en dash unpadded, the lower figure
 * first. A depth takes no band colour wherever it is drawn (§0.1): it is a fact about a place.
 */
export function formatSiteRange(
  min: number | null,
  max: number | null,
  kind: SiteRangeKind,
  system: UnitSystem,
): string | null {
  const quantity = SITE_RANGE_QUANTITY[kind];
  const figures = [min, max]
    .filter((value): value is number => siteRangeEnd(value, kind))
    .map((value) => displayNumber(quantity, value, system));
  if (figures.length === 0) return null;
  const low = Math.min(...figures);
  const high = Math.max(...figures);
  const unit = unitLabel(quantity, system);
  return low === high ? `${figureText(low)} ${unit}` : `${figureText(low)}–${figureText(high)} ${unit}`;
}

/** The span kind behind each row a variants line can stand under; the single-value rows have none. */
const VARIANT_RANGE: Record<VariantRow, SiteRangeKind | null> = {
  visibility: 'visibility',
  water: 'temperature',
  siteDepth: 'depth',
  current: null,
  wreck: null,
  waterBody: null,
};

/** The words research gives a place's current (`SiteConditions.current`). */
const SITE_CURRENTS = ['none', 'mild', 'moderate', 'strong', 'variable'] as const;

/** A place's current as its word — `Mild` — or, for a word this build does not know, the word
 * itself (§10's store-and-flag, `known`'s note). */
export function formatSiteCurrent(word: string): string {
  return (SITE_CURRENTS as readonly string[]).includes(word)
    ? t(`site.current.${word}` as TranslationKey)
    : capitalize(word);
}

/** One figure of a single-value variant: a current or a water body in its words, a year as a year. */
function variantValue(value: number | string, row: VariantRow): string {
  if (typeof value === 'number') return row === 'wreck' ? String(value) : figureText(value);
  if (row === 'current') return formatSiteCurrent(value);
  if (row === 'waterBody') return formatWaterBody(value as WaterBody) ?? value;
  return value;
}

/**
 * **The muted line under a disputed row** (strip 3's pick A): *sources give …*, with no numbers of
 * its own — the section's *Sources* line carries them.
 *
 * A quantity's **spread** reads lowest to highest (`sources give 10–40 m`); a site depth's two
 * **ends** are separate facts and read apart, joined by ` … ` (`sources give 5–9 m … 28–35 m`), an
 * undisputed end as its one figure; a single value (a current, a wreck's year, a water body) is the
 * figures as a **list**, joined by `, `. Every figure goes through the row's own formatter.
 */
export function formatVariants(figures: VariantFigures, row: VariantRow, system: UnitSystem): string {
  const kind = VARIANT_RANGE[row];
  let value: string;
  switch (figures.kind) {
    case 'spread':
      value =
        (kind === null ? null : formatSiteRange(figures.low, figures.high, kind, system)) ??
        `${figureText(figures.low)}–${figureText(figures.high)}`;
      break;
    case 'ends':
      value = [figures.shallow, figures.deep]
        .map((end) =>
          Array.isArray(end) ? formatSiteRange(end[0], end[1], 'depth', system) : formatSiteRange(end, null, 'depth', system),
        )
        .filter((end): end is string => end !== null)
        .join(' … ');
      break;
    case 'list':
      value = figures.values.map((entry) => variantValue(entry, row)).join(', ');
      break;
  }
  return t('site.sourcesGive', { value });
}

/** The months by name (`site.monthNames.*`), January first — not `MONTH_KEYS`, which Czech writes
 * as numerals for its dates. */
const MONTH_NAME_KEYS = [
  'site.monthNames.jan', 'site.monthNames.feb', 'site.monthNames.mar', 'site.monthNames.apr',
  'site.monthNames.may', 'site.monthNames.jun', 'site.monthNames.jul', 'site.monthNames.aug',
  'site.monthNames.sep', 'site.monthNames.oct', 'site.monthNames.nov', 'site.monthNames.dec',
] as const satisfies readonly TranslationKey[];

/**
 * The months a *Best months* strip marks, for a screen reader — `June, July, August` / `červen,
 * červenec, srpen` — in the calendar's order, each once, and nothing that is not a month.
 */
export function formatMonthsLabel(months: readonly number[]): string {
  return [...new Set(months)]
    .filter((month) => Number.isInteger(month) && month >= 1 && month <= 12)
    .sort((a, b) => a - b)
    .map((month) => t(MONTH_NAME_KEYS[month - 1]!))
    .join(', ');
}

/**
 * **The line under a site's name — `Indonesia · Bali`** (#93): its country named in the app's
 * language (`countryName`), a code it cannot name kept as stored, and its region's English name as
 * stored (§10: region names are English until a column is added). Either alone; `null` for neither.
 */
export function formatRegionLine(country: string | null, regionName: string | null): string | null {
  const code = country?.trim() ?? '';
  const parts = [code === '' ? null : (countryName(code) ?? code), regionName?.trim() || null].filter(
    (part): part is string => part !== null,
  );
  return parts.length === 0 ? null : parts.join(METADATA_SEPARATOR);
}

/**
 * The day a stored stamp fell on, as the app writes a date — a calendar date as it is, a timestamp
 * as the day it was on this phone's clock (`localDateToCalendarDate`) — or the stamp itself when it
 * is neither, rather than an invented date (`formatDiveDate`'s stance).
 */
export function formatStampDate(stamp: string): string {
  const value = stamp.trim();
  if (isCalendarDate(value)) return formatDiveDate(value);
  const day = localDateToCalendarDate(new Date(value));
  return day === null ? value : formatDiveDate(day);
}

type SourceWords = Pick<SiteSource, 'title' | 'publisher' | 'url' | 'readAt'>;

/** A web address's host, or `null` for text that is not one. */
function hostOf(url: string): string | null {
  try {
    const host = new URL(url).host;
    return host === '' ? null : host;
  } catch {
    return null;
  }
}

/**
 * What a numbered source is called on the page: its title, else its publisher, else its address's
 * host (the address itself when it is none), else nothing — the number still stands for it.
 */
export function formatSourceTitle(source: SourceWords): string | null {
  if (source.title !== null) return source.title;
  if (source.publisher !== null) return source.publisher;
  if (source.url !== null) return hostOf(source.url) ?? source.url;
  return null;
}

/** The muted line under a source's title — `Wikipedia · read 1 Dec 2026` — the publisher only when
 * the title is not already it; `null` with nothing to say. */
export function formatSourceMeta(source: SourceWords): string | null {
  const parts = [
    source.title !== null ? source.publisher : null,
    source.readAt === null ? null : t('site.sourceRead', { date: formatStampDate(source.readAt) }),
  ].filter((part): part is string => part !== null);
  return parts.length === 0 ? null : parts.join(METADATA_SEPARATOR);
}

/** One line of a page's credit (`creditLines`, domain/sitePage.ts) in words. */
export function formatCreditLine(line: CreditLine): string {
  switch (line.kind) {
    case 'researched':
      return t('site.credit.researched', { date: formatStampDate(line.at), count: line.count });
    case 'centreSites':
      return t('site.credit.centreSites');
    case 'osm':
      return t('site.credit.osm');
    case 'submersion':
      return t('site.credit.submersion');
    case 'wikidata':
      return t('site.credit.wikidata');
    case 'fknms':
      return t('site.credit.fknms');
    case 'saved':
      // The copy's age and that it could not be refreshed — never *offline*: a failed fetch cannot
      // tell a phone offline from a paused server (§10's rule from #8).
      return t('site.credit.saved', { date: formatStampDate(line.at) });
  }
}
