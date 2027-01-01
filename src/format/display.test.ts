import {
  CONDITION_SCALE_VALUES,
  CONFIGURATION_VALUES,
  VISIBILITY_VALUES,
  WEATHER_VALUES,
  WEIGHTS_FEEL_VALUES,
  type Entry,
  type Suit,
  type Tank,
} from '../domain/types';
import {
  countryName,
  formatSuggestionFigure,
  formatSuggestionMeta,
  formatSuggestionsTitle,
  formatCreatePlaceMeta,
  formatDistance,
  formatPickerFigure,
  formatFoundCenter,
  formatFoundFigure,
  formatFoundSite,
  formatPickerGroupTitle,
  formatSearchGroupTitle,
  formatPickerMeta,
  certificationLabel,
  formatCertificationSummary,
  untitledCertification,
  formatCurrent,
  formatSurge,
  formatWaves,
  formatCenterGlance,
  formatCenterCount,
  formatCenterRow,
  formatCenterMarkLabel,
  unnamedCenter,
  formatCoordinates,
  formatConfiguration,
  formatCylinderSpec,
  formatCylinderName,
  formatGasMix,
  formatPressureRange,
  formatRig,
  formatSetup,
  formatTankRole,
  formatAltitude,
  formatDepth,
  formatDepthBandRange,
  formatDepthParts,
  formatDiveCount,
  formatDiveMarkLabel,
  formatMapSummary,
  formatSiteMarkLabel,
  formatPendingChanges,
  formatSampleCount,
  formatSampleInterval,
  formatSiteCount,
  formatSiteFacts,
  formatSiteGlance,
  formatSiteRow,
  formatSiteSummary,
  formatTemperatureRange,
  formatDuration,
  formatDiveDate,
  isDisplayableDepth,
  formatUnitSystem,
  formatEntry,
  formatPlaceToken,
  formatPlaceTokens,
  formatSuitableFor,
  formatWreck,
  formatAltNames,
  formatGasUsed,
  formatPercent,
  formatPressure,
  formatRating,
  formatRmv,
  formatRmvTrend,
  formatRmvWindow,
  formatFeature,
  formatSalinity,
  formatSuit,
  formatSuitThickness,
  formatTankMaterial,
  formatVisibility,
  formatWeather,
  formatWeightsFeel,
  formatLogbookSummary,
  METADATA_SEPARATOR,
  WRAPPING_SEPARATOR,
  NON_BREAKING_SPACE,
  formatSurfaceInterval,
  formatTemperature,
  formatTimeUnderwater,
  formatTimeUnderwaterParts,
  formatStatsLine,
  formatCountryRest,
  formatNoMaxDepth,
  formatNoCountry,
  formatTimeRange,
  formatVolume,
  formatWaterBody,
  formatWeight,
  diveSiteLabel,
  unnamedSite,
  withAlsoCalled,
  formatCreditLine,
  formatMonthsLabel,
  formatRegionLine,
  formatSiteCurrent,
  formatSiteRange,
  formatSourceMeta,
  formatSourceTitle,
  formatStampDate,
  formatVariants,
} from './display';
import { UNIT_SYSTEMS } from './units';
import { setActiveLanguage } from '../i18n';
import { type PickerRow } from '../domain/placePicker';
import { setupOf, type Setup } from '../domain/setups';

describe('formatAltitude', () => {
  // An altitude is not a depth (#31): it reads to the whole metre in both systems, and below sea
  // level is a real answer where a negative depth is not.
  it('reads to the whole metre, or the whole foot', () => {
    expect(formatAltitude(312.6, 'metric')).toBe('313 m');
    expect(formatAltitude(313, 'imperial')).toBe('1027 ft');
  });
  it('keeps a site below sea level signed', () => {
    expect(formatAltitude(-430, 'metric')).toBe('-430 m');
  });
  it('shows sea level as 0, never as -0', () => {
    expect(formatAltitude(-0.2, 'metric')).toBe('0 m');
  });
  it('returns null for nothing recorded and for what is not a number', () => {
    expect(formatAltitude(null, 'metric')).toBeNull();
    expect(formatAltitude(Number.NaN, 'metric')).toBeNull();
  });
});

describe('formatDepth', () => {
  it('shows one decimal place', () => {
    expect(formatDepth(32.44, 'metric')).toBe('32.4 m');
    expect(formatDepth(18, 'metric')).toBe('18.0 m');
  });
  it('returns null for an unrecorded depth rather than a zero', () => {
    expect(formatDepth(null, 'metric')).toBeNull();
  });
  it('returns null rather than rendering NaN', () => {
    expect(formatDepth(Number.NaN, 'metric')).toBeNull();
  });
  // M1c closing fixes, Important #3: unlike formatTemperature's "keeps a negative reading
  // signed" a few describes down, a depth cannot physically be negative — nothing dives
  // above the surface. This used to be the exact input where this function and
  // theme/depth.ts's depthColorOrNull disagreed: this returned a string ("-5.0 m") while
  // depthColorOrNull already refused to colour it, so a screen gating on this function
  // alone (DiveDetailScreen.tsx's "Max depth" row, DiveRow.tsx's accessibility label) drew
  // a dangling label DepthValue then rendered nothing beside. Pinned here so the two can
  // never quietly drift apart again.
  it('returns null for a negative depth, since nothing dives above the surface', () => {
    expect(formatDepth(-5, 'metric')).toBeNull();
  });
  // The unit setting (DESIGN.md §3) reaches this function as an argument and nothing else
  // — no context, no settings read — which is what keeps it a pure function two call sites
  // can hand different systems in the same render.
  it('reads the same stored depth in the system it is given', () => {
    expect(formatDepth(24.6, 'imperial')).toBe('81 ft');
    expect(formatDepth(24.6, 'metric')).toBe('24.6 m');
  });
  it('refuses the same depths in either system, so a screen gates identically in both', () => {
    expect(formatDepth(null, 'imperial')).toBeNull();
    expect(formatDepth(Number.NaN, 'imperial')).toBeNull();
    expect(formatDepth(-5, 'imperial')).toBeNull();
  });
});

// **The one screen that prints the scale instead of a dive** (DESIGN.md §0.6's empty state,
// M1h). The boundaries come in as metres from `theme/depth.ts`; what this function decides is
// what a diver reads, which is the same split every other depth in the app already goes
// through. The exact strings are pinned because a legend is text a first-run diver is being
// taught from — an off-by-one boundary here teaches the wrong scale rather than merely
// looking wrong.
describe('formatDepthBandRange', () => {
  // Metric is the stored system, so these are the band limits themselves — and they are whole
  // metres, which is why this uses `displayNumber` rather than `displayFigure`: the padded
  // form would read `0.0–6.0` and claim a resolution the boundary does not have.
  it('reads a metric band as the metres it is', () => {
    expect(formatDepthBandRange(0, 6, 'metric')).toBe('0–6');
    expect(formatDepthBandRange(12, 20, 'metric')).toBe('12–20');
  });

  // §10: "depth takes whole feet", because that is what an imperial gauge reads to. The
  // boundaries land ragged — 6 m is 19.685 ft — and the raggedness is the honest answer: a
  // first-run screen that quietly switched a diver back to metres to get tidy numbers would be
  // teaching on a lie. 39 and 131 in particular are the ones a "nicer" rounding would move.
  it('reads an imperial band in whole feet, ragged boundaries and all', () => {
    expect(formatDepthBandRange(0, 6, 'imperial')).toBe('0–20');
    expect(formatDepthBandRange(6, 12, 'imperial')).toBe('20–39');
    expect(formatDepthBandRange(12, 20, 'imperial')).toBe('39–66');
    expect(formatDepthBandRange(20, 30, 'imperial')).toBe('66–98');
    expect(formatDepthBandRange(30, 40, 'imperial')).toBe('98–131');
  });

  // The deepest band is open-ended, and it is the label that carries the unit for the whole
  // scale — six labels each ending in `ft` do not fit a sixth of a phone's width, and this is
  // already the one label that is not a range.
  it('says the deepest band is open-ended, and names the unit there', () => {
    expect(formatDepthBandRange(40, null, 'metric')).toBe('40+ m');
    expect(formatDepthBandRange(40, null, 'imperial')).toBe('131+ ft');
  });

  // The unit word appears exactly once across a whole legend. Swept rather than asserted for
  // one label, because "put the unit on every band" is the obvious edit and it is the one that
  // silently breaks the layout the labels were sized for.
  it('names the unit once in a whole scale, never on a closed band', () => {
    for (const system of UNIT_SYSTEMS) {
      const closed = [
        formatDepthBandRange(0, 6, system),
        formatDepthBandRange(6, 12, system),
        formatDepthBandRange(12, 20, system),
        formatDepthBandRange(20, 30, system),
        formatDepthBandRange(30, 40, system),
      ];
      expect(closed.every((label) => /^[0-9.]+–[0-9.]+$/.test(label))).toBe(true);
    }
  });
});

// The predicate `formatDepthParts` is defined in terms of, and `theme/depth.ts`'s
// `depthColorOrNull` defers to — so "can this depth be shown" has one owner even though
// only one of the two knows about units. Pinned directly, because it is now the thing that
// keeps a screen's "Max depth" label and the coloured value beside it from disagreeing.
describe('isDisplayableDepth', () => {
  it('accepts a real depth', () => {
    expect(isDisplayableDepth(24.6)).toBe(true);
    expect(isDisplayableDepth(0)).toBe(true);
  });
  it('refuses what cannot be a depth', () => {
    expect(isDisplayableDepth(null)).toBe(false);
    expect(isDisplayableDepth(undefined)).toBe(false);
    expect(isDisplayableDepth(Number.NaN)).toBe(false);
    expect(isDisplayableDepth(Number.POSITIVE_INFINITY)).toBe(false);
    expect(isDisplayableDepth(-5)).toBe(false);
  });
  // The contract the two owners share, stated as the relationship rather than as two lists
  // that happen to agree: whatever this accepts, formatDepthParts prints — in EITHER
  // system, since displayability is not a unit question.
  it('agrees with formatDepthParts in both systems', () => {
    for (const metres of [24.6, 0, -0, null, Number.NaN, -5, Number.POSITIVE_INFINITY]) {
      const displayable = isDisplayableDepth(metres);
      expect(formatDepthParts(metres, 'metric') !== null).toBe(displayable);
      expect(formatDepthParts(metres, 'imperial') !== null).toBe(displayable);
    }
  });
});

// M1c task 1 review, Important: DepthValue.tsx used to get its value/unit split by
// parsing formatDepth's string on the space it happened to always contain — a parse with
// no fallback. formatDepthParts is the structured form it reads instead, and formatDepth
// above is now defined in terms of it, so this pins the one contract both of them share.
describe('formatDepthParts', () => {
  it('splits the numeral and unit apart, matching what formatDepth joins back together', () => {
    expect(formatDepthParts(32.44, 'metric')).toEqual({ value: '32.4', unit: 'm' });
    expect(formatDepthParts(18, 'metric')).toEqual({ value: '18.0', unit: 'm' });
  });
  it('returns null for an unrecorded depth rather than a zero', () => {
    expect(formatDepthParts(null, 'metric')).toBeNull();
  });
  it('returns null rather than rendering NaN', () => {
    expect(formatDepthParts(Number.NaN, 'metric')).toBeNull();
  });
  it('returns null for a negative depth, since nothing dives above the surface', () => {
    expect(formatDepthParts(-5, 'metric')).toBeNull();
  });
  it('carries the imperial unit as its own field, never spliced into the numeral', () => {
    expect(formatDepthParts(24.6, 'imperial')).toEqual({ value: '81', unit: 'ft' });
  });
});

describe('formatDuration', () => {
  it('renders whole minutes', () => {
    expect(formatDuration(44)).toBe('44 min');
  });
  // Review task 7, cannot-fail #2: a whole-number fixture in, a whole-number string out —
  // deleting the `Math.round` call survived every test in the suite, even though the name
  // promises rounding. derived.ts's own comment on durationMin: "diver-entered and may
  // carry a fraction (44.5 min)" — that fraction is the boundary this needs to reach.
  it('rounds a fractional duration to the whole minute', () => {
    expect(formatDuration(44.6)).toBe('45 min');
  });
  it('renders an hour-plus dive in minutes, which is how divers log it', () => {
    expect(formatDuration(72)).toBe('72 min');
  });
  it('returns null for no duration', () => {
    expect(formatDuration(null)).toBeNull();
  });
});

/**
 * The profile card's caption (profile spec §3), in two pieces the card joins with the app's
 * middot. Both are what keep §0.4's curve honest about its own resolution: a diver reading a
 * line drawn from five points should be told there were five.
 */
describe('formatSampleInterval', () => {
  it('states the cadence the device recorded at', () => {
    expect(formatSampleInterval(10)).toBe('10 s');
  });
  // `medianIntervalS` already rounds to the whole second, so this must not pad the way a
  // depth does — "10.0 s" would claim a resolution a median of integer deltas cannot have.
  it('does not pad a whole number of seconds', () => {
    expect(formatSampleInterval(120)).toBe('120 s');
  });
  // Finding D (dive-profile review round 1): the formatter must not depend on another
  // module's promise that its input already arrived whole — `medianIntervalS`'s own docblock
  // says it rounds before returning, but a fractional input must still print a whole second
  // rather than repeat whatever `medianIntervalS` happens to hand it today.
  it('rounds a fractional input itself rather than trust the caller already did', () => {
    expect(formatSampleInterval(9.87)).toBe('10 s');
  });
  // What `medianIntervalS` returns when a series has no deltas to take a median of. A caption
  // reading "0 s" would state a cadence no device has, so the caller drops the half it cannot
  // state instead.
  it('returns null rather than claim a cadence of nothing', () => {
    expect(formatSampleInterval(0)).toBeNull();
    expect(formatSampleInterval(null)).toBeNull();
  });
});

describe('formatSampleCount', () => {
  it('pluralises the readings the curve was drawn from', () => {
    expect(formatSampleCount(1)).toBe('1 sample');
    expect(formatSampleCount(222)).toBe('222 samples');
  });
});

describe('formatTemperature', () => {
  it('rounds to a whole degree', () => {
    expect(formatTemperature(25.6, 'metric')).toBe('26 °C');
  });
  it('keeps a negative reading signed', () => {
    expect(formatTemperature(-1.2, 'metric')).toBe('-1 °C');
  });
  it('returns null for no reading', () => {
    expect(formatTemperature(null, 'metric')).toBeNull();
  });
  it('reads the same stored temperature in the system it is given', () => {
    expect(formatTemperature(25, 'imperial')).toBe('77 °F');
    // Sub-zero water is above zero in Fahrenheit, which is exactly the point of keeping
    // the conversion out of the screens: -1 °C is 30 °F, not -1 °F.
    expect(formatTemperature(-1, 'imperial')).toBe('30 °F');
  });
});

describe('formatPressure', () => {
  it('renders whole bar', () => {
    expect(formatPressure(207.5, 'metric')).toBe('208 bar');
  });
  it('reads the same stored pressure in the system it is given', () => {
    expect(formatPressure(232, 'imperial')).toBe('3365 psi');
  });
  it('returns null for no reading', () => {
    expect(formatPressure(null, 'metric')).toBeNull();
  });
});

describe('formatDiveDate', () => {
  it('renders a stored calendar date without a timezone shift', () => {
    expect(formatDiveDate('2026-08-16')).toBe('16 Aug 2026');
  });
  it('renders 1 January without rolling to the previous year', () => {
    expect(formatDiveDate('2026-01-01')).toBe('1 Jan 2026');
  });
  it('hands back an uninterpretable value unchanged rather than inventing a date', () => {
    expect(formatDiveDate('not a date')).toBe('not a date');
  });
  // Review task 7, cannot-fail #3: 'not a date' never reaches the documented
  // `isCalendarDate` guard this test claims to cover — it's caught by the
  // `Number.isInteger(year)` backstop a few lines down regardless, so deleting the guard
  // survived every test in the suite. The guard's real job is a well-formed-but-impossible
  // date: with it removed this would return the invented "30 Feb 2026" instead.
  it('hands back a well-formed but impossible calendar date unchanged, rather than inventing one', () => {
    expect(formatDiveDate('2026-02-30')).toBe('2026-02-30');
  });
});

describe('formatTimeRange', () => {
  it('shows entry and computed exit', () => {
    expect(formatTimeRange('09:30', 44)).toBe('09:30 – 10:14');
  });
  it('shows entry alone when there is no duration', () => {
    expect(formatTimeRange('09:30', null)).toBe('09:30');
  });
  it('returns null when there is no entry time', () => {
    expect(formatTimeRange(null, 44)).toBeNull();
  });
});

// Review task 7, Minor #4: entry/salinity/waterBody/suit used to reach the screen as the
// raw stored value ("semidry", "quarry") — the database's vocabulary, not the diver's.
// Every union in domain/types.ts for these four fields is a single lowercase word, so a
// shared capitalise-first-letter formatter is enough for all of them with nothing to keep
// in sync as those unions grow — no per-value table to miss an entry in.
describe('formatEntry', () => {
  it('capitalises the stored value', () => {
    expect(formatEntry('shore')).toBe('Shore');
    expect(formatEntry('boat')).toBe('Boat');
  });
  it('returns null for an unrecorded entry', () => {
    expect(formatEntry(null)).toBeNull();
  });
});

describe('formatSalinity', () => {
  it('capitalises the stored value', () => {
    // Two values since M1h, not three: `brackish` was removed deliberately and by name
    // (§10), so a test naming it would no longer compile — which is the point of deriving
    // `Salinity` from `SALINITY_VALUES` rather than writing the union out twice.
    expect(formatSalinity('fresh')).toBe('Fresh');
    expect(formatSalinity('salt')).toBe('Salt');
  });
  it('returns null for an unrecorded salinity', () => {
    expect(formatSalinity(null)).toBeNull();
  });
});

describe('formatWaterBody', () => {
  it('capitalises the stored value', () => {
    expect(formatWaterBody('quarry')).toBe('Quarry');
  });
  it('returns null for an unrecorded water body', () => {
    expect(formatWaterBody(null)).toBeNull();
  });
});

describe('formatSuit', () => {
  it('capitalises the stored value', () => {
    expect(formatSuit('semidry')).toBe('Semidry');
  });
  it('returns null for an unrecorded suit', () => {
    expect(formatSuit(null)).toBeNull();
  });
});

// The fifth field of the same kind, added once the rule had already drifted on screen: the
// dive form's own chip said "Steel" while the detail page rendered the raw stored 'steel'.
describe('formatTankMaterial', () => {
  it('capitalises the stored value', () => {
    expect(formatTankMaterial('steel')).toBe('Steel');
    expect(formatTankMaterial('alu')).toBe('Alu');
  });
  it('returns null for a cylinder whose material was never recorded', () => {
    expect(formatTankMaterial(null)).toBeNull();
  });
});

// One owner for what a dive is CALLED on screen. DiveRow.tsx and DiveDetailScreen.tsx each
// used to answer this themselves and had already drifted: the row showed "Unnamed site" for
// a dive with no site name while the detail screen showed no title at all. Note this is
// deliberately NOT domain/trips.ts's `tripKeyOf`, which is centre-first and may be null —
// see both docblocks.
describe('diveSiteLabel', () => {
  it('prefers the site, the name a diver would recognise the dive by', () => {
    expect(diveSiteLabel({ siteName: 'Blue Hole', centerName: 'Ponorka' })).toBe('Blue Hole');
  });
  it('falls back to the centre when no site was recorded', () => {
    expect(diveSiteLabel({ siteName: null, centerName: 'Ponorka' })).toBe('Ponorka');
  });
  // Always text, never null: a row or a hero with no heading is a blank line, which is the
  // exact defect this function exists to close. The one hard difference from `tripKeyOf`.
  it('names a dive with neither rather than returning nothing', () => {
    expect(diveSiteLabel({ siteName: null, centerName: null })).toBe(unnamedSite());
    expect(unnamedSite()).toBe('Unnamed site');
  });

  /**
   * **The centre's own words, asserted as a literal here and only here** (M3c).
   *
   * `dive_centers.name` is nullable in both databases (§6), so a catalogue centre with no name
   * can arrive by pull, and three screens call it something. Each of those screens asserts that
   * it uses this constant rather than a literal of its own, which is the §4.1 claim they are
   * making — and none of them can say what the constant *is*: a test comparing the screen's
   * output against `unnamedCenter` passes just as happily when the constant is `unnamedSite`.
   * Measured, not assumed: collapsing the two left every screen suite green. A constant's value
   * is the one place a literal is honest, so it is written out once, here.
   */
  it('calls an unnamed CENTRE a centre, which is not what it calls an unnamed site', () => {
    expect(unnamedCenter()).toBe('Unnamed centre');
    expect(unnamedCenter()).not.toBe(unnamedSite());
  });
});

// One owner for "N dives" — the trip header's trailing slot (TripHeader.tsx) and the
// day strip's own sentence (DayStrip.tsx) both need it, and the strip already carried its
// own inline copy of the singular/plural choice. Czech (i18next, en + cs) does not pluralise
// on `=== 1`, so the second copy would have had to be found and fixed too.
describe('formatDiveCount', () => {
  it('uses the singular for exactly one dive', () => {
    expect(formatDiveCount(1)).toBe('1 dive');
  });
  it('uses the plural for more than one', () => {
    expect(formatDiveCount(3)).toBe('3 dives');
  });
  // Not reachable from either caller today (the up-next section only renders with dives in
  // it, and a day strip's floor is `canReorder`'s two) — pinned because English pluralises
  // zero like the plural, not like the singular, which is the mistake a bare `count > 1`
  // would make in the other direction.
  it('uses the plural for none', () => {
    expect(formatDiveCount(0)).toBe('0 dives');
  });
});

// §7.5's quiet indicator. The two things worth pinning are the word and the silence: the count
// spans every synced table, so "dives" would be a claim a diver could disprove by having a
// certification in it, and zero has to produce nothing at all or the line stops being quiet.
describe('formatPendingChanges', () => {
  it('says nothing at all when the account has everything', () => {
    expect(formatPendingChanges(0)).toBeNull();
  });

  // A count cannot go negative, and a formatter that answered `-1 changes waiting` for one
  // that had would be a sentence about an impossibility rather than a caught mistake.
  it('says nothing for a nonsense count either', () => {
    expect(formatPendingChanges(-1)).toBeNull();
  });

  it('uses the singular for exactly one', () => {
    expect(formatPendingChanges(1)).toBe('1 change waiting to sync');
  });

  it('uses the plural for more than one', () => {
    expect(formatPendingChanges(4)).toBe('4 changes waiting to sync');
  });

  // The word is deliberate and is the opposite choice from §7.4's adoption sentence, which
  // counts dives and says "dives". This one counts rows across `dives`, `certifications`,
  // `dive_sites` and `dive_centers` (cloud/sync.ts), so it must not name any one of them.
  it('never calls them dives', () => {
    expect(formatPendingChanges(3)).not.toContain('dive');
  });
});

// Review task 7, Important #1: the eight formatters below are new — they close the seven
// fields that used to build their own `${x} unit` strings inline in DiveDetailScreen.tsx,
// bypassing this module and rendering the literal string "NaN" for exactly the input
// DESIGN.md §10's COERCION CONTRACT requires M1d's form to produce. Each gets the same two
// cases every formatter above does (a real reading, and the absent/non-finite cases this
// module exists to swallow), plus whatever is specific to its own unit.

describe('formatWeight', () => {
  it('renders kilograms unrounded — weighting is often set in half-kilos', () => {
    expect(formatWeight(6.5, 'metric')).toBe('6.5 kg');
  });
  it('returns null for an unrecorded weight rather than a zero', () => {
    expect(formatWeight(null, 'metric')).toBeNull();
  });
  it('reads the same stored weight in the system it is given', () => {
    // Whole pounds, where the metric side keeps the half-kilo it was recorded in — the one
    // pair whose two halves round differently, and deliberately so (format/units.ts).
    expect(formatWeight(6.5, 'imperial')).toBe('14 lb');
    expect(formatWeight(6, 'metric')).toBe('6 kg');
  });
  it('returns null rather than rendering NaN', () => {
    expect(formatWeight(Number.NaN, 'metric')).toBeNull();
  });
});

describe('formatVolume', () => {
  it('renders litres unrounded, since a real cylinder size can be fractional', () => {
    expect(formatVolume(11.1)).toBe('11.1 l');
  });
  it('returns null for an unrecorded size', () => {
    expect(formatVolume(null)).toBeNull();
  });
  it('returns null rather than rendering NaN', () => {
    expect(formatVolume(Number.NaN)).toBeNull();
  });
});

describe('formatGasUsed', () => {
  it('rounds a computed total to the whole litre, unlike formatVolume', () => {
    expect(formatGasUsed(2381.7, 'metric')).toBe('2382 l');
  });

  // **The half a cylinder's size does NOT get** (M3). `formatVolume` above stays litres in both
  // systems because a cylinder is described by its water capacity; this figure is the free gas
  // `gasUsedLitres` computes from it, which is the quantity a cubic foot measures. 2381.7 l is
  // 2381.7 / 28.316846592 = 84.11 cu ft, so the two systems cannot both be satisfied by one
  // number — deleting the conversion leaves `2382 cu ft`, which fails here rather than passing
  // as a relabelled litre.
  it('converts the same total into the free-gas unit an imperial diver reads', () => {
    expect(formatGasUsed(2381.7, 'imperial')).toBe('84 cu ft');
    expect(formatGasUsed(2381.7, 'imperial')).not.toContain('2382');
  });

  it('returns null when the total could not be computed', () => {
    expect(formatGasUsed(null, 'metric')).toBeNull();
    expect(formatGasUsed(null, 'imperial')).toBeNull();
  });
  it('returns null rather than rendering NaN', () => {
    expect(formatGasUsed(Number.NaN, 'metric')).toBeNull();
    expect(formatGasUsed(Number.NaN, 'imperial')).toBeNull();
  });
});

describe('formatRmv', () => {
  it('renders to one decimal place', () => {
    expect(formatRmv(18.42, 'metric')).toBe('18.4 l/min');
  });

  /**
   * **The defect this pair was added for**: §3 promises units follow the diver, and this was the
   * one figure in the app that did not — an imperial diver's Stats screen read `18.4 l/min`
   * beside a `Deepest` that had already converted to feet.
   *
   * 18.42 / 28.316846592 = 0.6505 cu ft/min, so the two expectations below cannot both be met
   * by any single number: a conversion deleted from `SPECS` renders `18.42` here, and a
   * precision copied across from the metric side renders `0.7`. The second assertion is the one
   * that matters most — a rate reading the same in both units would make this whole test
   * vacuous.
   */
  it('converts a rate into the cubic feet per minute an imperial diver reads', () => {
    expect(formatRmv(18.42, 'imperial')).toBe('0.65 cu ft/min');
    expect(formatRmv(18.42, 'metric')).not.toBe(formatRmv(18.42, 'imperial'));
  });

  // Two decimals imperial against one metric, because a cubic foot is 28 litres: at one decimal
  // the whole band real divers occupy would draw as `0.5` or `0.6`, and these three dives — a
  // very good, an ordinary and a heavy-breathing one — would be two numbers instead of three.
  it('keeps three real divers three different figures in imperial', () => {
    const spoken = [12, 17, 22].map((rate) => formatRmv(rate, 'imperial'));
    expect(spoken).toEqual(['0.42 cu ft/min', '0.60 cu ft/min', '0.78 cu ft/min']);
    expect(new Set(spoken).size).toBe(3);
  });

  it('returns null when RMV could not be computed', () => {
    expect(formatRmv(null, 'metric')).toBeNull();
    expect(formatRmv(null, 'imperial')).toBeNull();
  });
  it('returns null rather than rendering NaN', () => {
    expect(formatRmv(Number.NaN, 'metric')).toBeNull();
    expect(formatRmv(Number.NaN, 'imperial')).toBeNull();
  });
});

/**
 * §3's *"RMV trend"* said as a direction. The trap this block exists for is a line that argues
 * with itself: two exact means are essentially never equal, so a raw comparison prints "up
 * from 14.8 l/min" beside a current figure that also reads `14.8 l/min`.
 */
describe('formatRmvTrend', () => {
  it('names the direction and the figure it moved from', () => {
    expect(formatRmvTrend({ recent: 14.8, previous: 16.1 }, 'metric')).toBe('down from 16.1 l/min');
    expect(formatRmvTrend({ recent: 16.1, previous: 14.8 }, 'metric')).toBe('up from 14.8 l/min');
  });

  // The figure inside the sentence is the diver's own, not a stored litre wearing the word
  // "from": 16.1 l/min is 0.57 cu ft/min, and an imperial diver comparing this caption with the
  // RMV row above it has to be reading one scale.
  it('states the figure it moved from in the diver’s own units', () => {
    expect(formatRmvTrend({ recent: 14.8, previous: 16.1 }, 'imperial')).toBe('down from 0.57 cu ft/min');
    expect(formatRmvTrend({ recent: 14.8, previous: 16.1 }, 'imperial')).not.toContain('16.1');
  });

  // **Decided on the formatted figures, not the raw ones.** These two means differ by four
  // hundredths of a litre and both draw as `14.8 l/min`, so the only line that does not
  // contradict the row above it is "steady". Asserted from both sides, because a comparison
  // written the other way round would call one of them a direction.
  it('calls a difference the app cannot show steady', () => {
    expect(formatRmvTrend({ recent: 14.82, previous: 14.78 }, 'metric')).toBe('steady');
    expect(formatRmvTrend({ recent: 14.78, previous: 14.82 }, 'metric')).toBe('steady');
    expect(formatRmvTrend({ recent: 14.8, previous: 14.8 }, 'metric')).toBe('steady');
  });

  // ...and a difference it CAN show is never called steady, or the rule above would have
  // swallowed the whole feature.
  it('still names a direction the app can draw', () => {
    expect(formatRmvTrend({ recent: 14.74, previous: 14.91 }, 'metric')).toBe('down from 14.9 l/min');
  });

  /**
   * **Where "steady" falls is a question about the figures a diver READS, so it moves with the
   * system** — which is why `system` is threaded through this function rather than the
   * comparison being made once in metric.
   *
   * 14.6 and 14.8 l/min are two different numbers on a metric screen and one number on an
   * imperial one: both are 0.52 cu ft/min, because a hundredth of a cubic foot is 0.28 of a
   * litre. So the same pair of means is honestly a direction in one system and honestly steady
   * in the other, and either row agrees with the RMV figure printed above it. A comparison made
   * in stored litres would print "down from 0.52 cu ft/min" over a current figure also reading
   * `0.52 cu ft/min` — the self-contradicting line this whole block exists to prevent, arriving
   * through the other system.
   */
  it('draws the steady boundary where the diver’s own system draws it', () => {
    expect(formatRmvTrend({ recent: 14.6, previous: 14.8 }, 'metric')).toBe('down from 14.8 l/min');
    expect(formatRmvTrend({ recent: 14.6, previous: 14.8 }, 'imperial')).toBe('steady');
    expect(formatRmv(14.6, 'imperial')).toBe(formatRmv(14.8, 'imperial'));
  });

  // No earlier window, no direction — the caller draws the recent figure alone rather than a
  // trend stated from one dive.
  it('says nothing at all when there is no earlier window', () => {
    expect(formatRmvTrend({ recent: 14.8, previous: null }, 'metric')).toBeNull();
    expect(formatRmvTrend({ recent: 14.8, previous: null }, 'imperial')).toBeNull();
  });

  it('returns null rather than rendering NaN', () => {
    expect(formatRmvTrend({ recent: Number.NaN, previous: 16.1 }, 'metric')).toBeNull();
    expect(formatRmvTrend({ recent: 14.8, previous: Number.NaN }, 'metric')).toBeNull();
    expect(formatRmvTrend({ recent: Number.NaN, previous: 16.1 }, 'imperial')).toBeNull();
  });
});

/**
 * What "recent" covers, in the diver's own dives. An RMV figure with an unstated window is
 * unreadable, and the sentence has to hold for the small numbers too — a diver with three
 * gas-recorded dives has a mean over three.
 */
describe('formatRmvWindow', () => {
  it('states the window actually averaged, in the plural that fits it', () => {
    expect(formatRmvWindow(5)).toBe('Averaged over the last 5 dives with gas recorded.');
    expect(formatRmvWindow(1)).toBe('Averaged over the last 1 dive with gas recorded.');
  });

  // The plural is `formatDiveCount`'s, not a comparison written again here: English needs one
  // and Czech needs three (§0.5, i18next in M3), and a second copy is a second place to fix.
  it('reads its plural from the one owner of it', () => {
    for (const count of [1, 2, 5]) {
      expect(formatRmvWindow(count)).toContain(formatDiveCount(count));
    }
  });

  // "with gas recorded" is load-bearing: RMV needs an average depth, a duration and a cylinder
  // size together, so the dives behind the figure are a subset of the last five and usually a
  // small one. Without those words the sentence is false for almost every logbook.
  it('says which dives it means', () => {
    expect(formatRmvWindow(5)).toContain('with gas recorded');
  });
});

describe('formatPercent', () => {
  it('renders a gas fraction unrounded', () => {
    expect(formatPercent(32)).toBe('32 %');
  });
  it('returns null for an unrecorded fraction', () => {
    expect(formatPercent(null)).toBeNull();
  });
  it('returns null rather than rendering NaN', () => {
    expect(formatPercent(Number.NaN)).toBeNull();
  });
});

describe('formatConfiguration', () => {
  it('names the rig the way the rest of the vocabularies are named', () => {
    expect(formatConfiguration('single')).toBe('Single');
    expect(formatConfiguration('twinset')).toBe('Twinset');
    expect(formatConfiguration('sidemount')).toBe('Sidemount');
  });
  it('returns null for an unrecorded rig', () => {
    expect(formatConfiguration(null)).toBeNull();
  });
});

// ---------------------------------------------------------------------------------------
// The `tank` fixture, shared by the cylinder formatters below
// ---------------------------------------------------------------------------------------

/** One cylinder with only the fields a case cares about, the same per-file fixture shape
 * `derived.test.ts` and `diveFormSchema.test.ts` each keep for `Tank`. */
const tank = (over: Partial<Tank> = {}): Tank => ({
  role: null, sizeBasis: null, material: null,
  configuration: null,
  sizeL: null,
  workingBar: null,
  o2Pct: null,
  hePct: null,
  startBar: null,
  endBar: null,
  ...over,
});

// ---------------------------------------------------------------------------------------
// formatCylinderSpec (the dive form's cylinder row, M1h) — the spec WITHOUT the gas
// ---------------------------------------------------------------------------------------
//
// §2.2: the form collapses rig, size, material and working pressure into one row and expands
// them when a diver wants to correct them on this dive, while the gas and the two pressures
// stay directly editable beside it. So the two lines exist for two questions — "what kind of
// cylinder is this" and "what is in it" — and the one thing that must not happen is a second
// statement of the order and the separators.
describe('formatCylinderSpec', () => {
  it('reads the rig, cylinder and working pressure, and says nothing about the gas', () => {
    const full = tank({ material: 'steel', configuration: 'twinset', sizeL: 12, workingBar: 232, o2Pct: 32, hePct: 21 });
    expect(formatCylinderSpec(full, 'metric')).toBe('Twinset 12 l Steel · 232 bar');
  });

  // The pressures are a dive's gauge readings and the gas is a dive's mix; neither is part of
  // what kind of cylinder this is. A cylinder recording only those has no spec to show, and
  // the form draws its four fields rather than a summary for exactly this answer — so `null`
  // here is load-bearing rather than tidy.
  it.each([
    ['nothing at all', tank()],
    ['nothing but the gauge readings', tank({ startBar: 200, endBar: 60 })],
    ['nothing but a mix', tank({ o2Pct: 32, hePct: 21 })],
  ])('is null for a cylinder recording %s', (_case, only) => {
    expect(formatCylinderSpec(only, 'metric')).toBeNull();
  });

  // The one figure in this line that converts (§6 stores bar), through the same owner the
  // whole-cylinder line uses.
  it('reads the working pressure in the diver’s own units', () => {
    expect(formatCylinderSpec(tank({ sizeL: 11.1, workingBar: 207 }), 'imperial')).toBe('11.1 l · 3002 psi');
  });
});

// ---------------------------------------------------------------------------------------
// The dive detail's compact gas cluster (#44): the mix, the cylinder's name, the rig, the role
// ---------------------------------------------------------------------------------------
describe('formatGasMix', () => {
  it('names air, nitrox, oxygen and trimix', () => {
    expect(formatGasMix(21, null)).toBe('Air');
    expect(formatGasMix(21, 0)).toBe('Air');
    expect(formatGasMix(32, null)).toBe('EAN32');
    expect(formatGasMix(100, null)).toBe('O₂');
    expect(formatGasMix(21, 35)).toBe('Trimix 21/35');
  });

  it('is null without an O₂ figure', () => {
    expect(formatGasMix(null, null)).toBeNull();
    expect(formatGasMix(null, 35)).toBeNull();
  });

  it('says air in Czech', () => {
    setActiveLanguage('cs');
    try {
      expect(formatGasMix(21, null)).toBe('Vzduch');
    } finally {
      setActiveLanguage('en');
    }
  });
});

describe('formatSetup', () => {
  const made = (...tanks: Tank[]) => setupOf(tanks) as Setup;
  const back = (over: Partial<Tank> = {}) =>
    tank({ role: 'back', sizeL: 12, material: 'steel', workingBar: null, o2Pct: 21, ...over });
  const alu = { sizeL: 11.1, material: 'alu', workingBar: 207 } as const;

  it('reads size and mix: 12 l · Air, AL80 · EAN32', () => {
    expect(formatSetup(made(back()), 'metric')).toBe('12 l · Air');
    expect(formatSetup(made(back({ sizeL: 10, o2Pct: 36 })), 'metric')).toBe('10 l · EAN36');
    expect(formatSetup(made(back({ ...alu, o2Pct: 32 })), 'imperial')).toBe('AL80 · EAN32');
    expect(formatSetup(made(back({ sizeL: 11 })), 'metric')).toBe('11 l · Air');
  });

  it('reads a twinset and a sidemount pair as 2 ×, and an extra by its mix and role', () => {
    const deco = tank({ role: 'deco', sizeL: 7, material: 'steel', workingBar: null, o2Pct: 50 });
    expect(formatSetup(made(back({ configuration: 'twinset' }), deco), 'metric')).toBe(
      '2 × 12 l · Air · EAN50 deco',
    );
    const sides = [back({ role: 'left', ...alu }), back({ role: 'right', ...alu })];
    expect(formatSetup(made(...sides), 'metric')).toBe('2 × AL80 · Sidemount · Air');
  });

  // Review of #89, finding 2: a twinset and a sidemount pair of the same size and gas were two
  // chips reading the same words. The pair says *Sidemount*, as `formatRig` does; a rig with no
  // size still says which rig it is.
  it('tells a twinset from a sidemount pair of the same size', () => {
    const twinset = formatSetup(made(back({ configuration: 'twinset' })), 'metric');
    const pair = formatSetup(made(back({ role: 'left' }), back({ role: 'right' })), 'metric');
    expect(twinset).toBe('2 × 12 l · Air');
    expect(pair).toBe('2 × 12 l · Sidemount · Air');
    const bare = { sizeL: null, material: null } as const;
    expect(formatSetup(made(back({ ...bare, role: 'left' }), back({ ...bare, role: 'right' })), 'metric')).toBe(
      'Sidemount · Air',
    );
    expect(formatSetup(made(back({ ...bare, configuration: 'twinset' })), 'metric')).toBe('Twinset · Air');
  });

  it('says the extra in Czech', () => {
    const deco = tank({ role: 'deco', sizeL: 7, material: 'steel', workingBar: null, o2Pct: 50 });
    setActiveLanguage('cs');
    try {
      expect(formatSetup(made(back({ configuration: 'twinset' }), deco), 'metric')).toBe(
        '2 × 12 l · Vzduch · EAN50 deko',
      );
    } finally {
      setActiveLanguage('en');
    }
  });
});

describe('formatCylinderName', () => {
  it('names a cylinder the diver names', () => {
    expect(formatCylinderName(tank({ sizeL: 12, material: 'steel' }), 'metric')).toBe('12 l steel');
    expect(formatCylinderName(tank({ sizeL: 11.1, material: 'alu' }), 'metric')).toBe('AL80');
  });

  it('reads size and material, then a stored working pressure, for any other cylinder', () => {
    expect(formatCylinderName(tank({ sizeL: 11, material: 'steel', workingBar: 232 }), 'metric')).toBe(
      '11 l steel · 232 bar',
    );
    expect(formatCylinderName(tank({ sizeL: 12, material: 'steel', workingBar: 232 }), 'imperial')).toBe(
      '12 l steel · 3365 psi',
    );
  });

  it('names an AL80 alone at its own 207 bar, and adds any other working pressure', () => {
    expect(formatCylinderName(tank({ sizeL: 11.1, material: 'alu', workingBar: 207 }), 'metric')).toBe('AL80');
    expect(formatCylinderName(tank({ sizeL: 11.1, material: 'alu', workingBar: 232 }), 'metric')).toBe(
      'AL80 · 232 bar',
    );
  });

  it('reads a named steel cylinder with no stored pressure by its name alone', () => {
    expect(formatCylinderName(tank({ sizeL: 12, material: 'steel', workingBar: null }), 'metric')).toBe('12 l steel');
  });

  it('is null without a size', () => {
    expect(formatCylinderName(tank({ material: 'steel', workingBar: 232 }), 'metric')).toBeNull();
  });

  it('reads the material in Czech', () => {
    setActiveLanguage('cs');
    try {
      expect(formatCylinderName(tank({ sizeL: 12, material: 'steel' }), 'metric')).toBe('12 l ocel');
    } finally {
      setActiveLanguage('en');
    }
  });
});

describe('formatRig', () => {
  it('reads one cylinder as its name', () => {
    expect(formatRig([tank({ sizeL: 12, material: 'steel', role: 'back' })], 'metric')).toBe('12 l steel');
  });

  it('reads a twinset as 2 × the name', () => {
    expect(
      formatRig([tank({ sizeL: 12, material: 'steel', role: 'back', configuration: 'twinset' })], 'metric'),
    ).toBe('2 × 12 l steel');
  });

  it('reads a left and right pair as 2 × the name, then Sidemount', () => {
    const left = tank({ sizeL: 11.1, material: 'alu', role: 'left' });
    const right = tank({ sizeL: 11.1, material: 'alu', role: 'right' });
    expect(formatRig([left, right], 'metric')).toBe('2 × AL80 · Sidemount');
  });

  it('lists cylinders that differ rather than multiplying the first', () => {
    const left = tank({ sizeL: 11.1, material: 'alu', role: 'left' });
    const right = tank({ sizeL: 7, material: 'alu', role: 'right' });
    expect(formatRig([left, right], 'metric')).toBe('AL80 + 7 l alu · Sidemount');
    expect(formatRig([left, tank({ role: 'right' })], 'metric')).toBe('AL80 + Not specified · Sidemount');
  });

  it('is null when the cylinder has no size to name', () => {
    expect(formatRig([tank({ role: 'back' })], 'metric')).toBeNull();
    expect(formatRig([], 'metric')).toBeNull();
  });
});

describe('formatPressureRange', () => {
  it('reads start → end with the unit once, in the diver’s system', () => {
    expect(formatPressureRange(200, 50, 'metric')).toBe('200 → 50 bar');
    expect(formatPressureRange(200, 50, 'imperial')).toBe('2901 → 725 psi');
  });

  it('keeps the arrow beside a lone reading, and is null with none', () => {
    expect(formatPressureRange(200, null, 'metric')).toBe('200 bar →');
    expect(formatPressureRange(null, 50, 'metric')).toBe('→ 50 bar');
    expect(formatPressureRange(null, Number.NaN, 'metric')).toBeNull();
  });
});

describe('formatTankRole', () => {
  it('reads each role by its word', () => {
    expect(formatTankRole('back', 0)).toBe('Back gas');
    expect(formatTankRole('deco', 2)).toBe('Deco');
  });

  it('capitalises a role a newer build wrote', () => {
    expect(formatTankRole('sling', 1)).toBe('Sling');
  });

  it('numbers a cylinder with no role after the first', () => {
    expect(formatTankRole(null, 1)).toBe('Cylinder 2');
  });
});

describe('the M1h vocabularies', () => {
  it('names the weather, the visibility judgement and the weighting feel', () => {
    expect(formatWeather('cloudy')).toBe('Cloudy');
    expect(formatVisibility('average')).toBe('Average');
    expect(formatWeightsFeel('over')).toBe('Over');
  });

  it('returns null for each of them when nothing was recorded', () => {
    expect(formatWeather(null)).toBeNull();
    expect(formatVisibility(null)).toBeNull();
    expect(formatWeightsFeel(null)).toBeNull();
  });

  it('renders every member of every vocabulary, rather than only the ones a test named', () => {
    // The shared `capitalize` is what makes this true, and it is the reason these five
    // vocabularies cost ten lines instead of five lookup tables — so the property worth
    // pinning is that no member falls through it.
    for (const value of [...WEATHER_VALUES, ...VISIBILITY_VALUES, ...WEIGHTS_FEEL_VALUES, ...CONFIGURATION_VALUES]) {
      const rendered = [formatWeather, formatVisibility, formatWeightsFeel, formatConfiguration]
        .map((format) => format(value as never))
        .find((text) => text !== null);
      expect(rendered).toBe(value.charAt(0).toUpperCase() + value.slice(1));
    }
  });
});

describe('formatSuitThickness', () => {
  it('reads in millimetres, unrounded, since 3.5 mm suits are real', () => {
    expect(formatSuitThickness(5)).toBe('5 mm');
    expect(formatSuitThickness(3.5)).toBe('3.5 mm');
  });

  it('is null for an unrecorded thickness, and for a value that is not a real number', () => {
    expect(formatSuitThickness(null)).toBeNull();
    expect(formatSuitThickness(Number.NaN)).toBeNull();
    expect(formatSuitThickness(Number.POSITIVE_INFINITY)).toBeNull();
  });
});

describe('the three 0–3 condition scales', () => {
  // One word per level, and **three different sets of words for the same three numbers** —
  // which is the whole reason these are three functions over one `CONDITION_SCALE_VALUES`
  // rather than one shared formatter. Level 0 is flat water and no current; level 1 is a
  // small wave, a light current and some surge. A single scale would have to pick one
  // wording and be wrong about two subjects.
  it.each([
    [0, 'Flat', 'None', 'None'],
    [1, 'Small', 'Light', 'Some'],
    [2, 'Medium', 'Medium', 'Medium'],
    [3, 'Large', 'Strong', 'Strong'],
  ])('reads level %s as its own word on each of the three scales', (level, waves, current, surge) => {
    expect(formatWaves(level as number)).toBe(waves);
    expect(formatCurrent(level as number)).toBe(current);
    expect(formatSurge(level as number)).toBe(surge);
  });

  // Every level the domain declares has a word — swept from `CONDITION_SCALE_VALUES` rather
  // than from the four rows above, so widening that list fails here instead of silently
  // rendering the new level as a bare digit through the fallback below. The fallback is for
  // values from *other* clients; it must never quietly cover one of our own.
  it.each(CONDITION_SCALE_VALUES)('gives level %s a word rather than a digit on every scale', (level) => {
    for (const format of [formatWaves, formatCurrent, formatSurge]) {
      expect(format(level)).not.toBe(String(level));
    }
  });

  it('returns null for an unrecorded reading', () => {
    expect(formatWaves(null)).toBeNull();
    expect(formatCurrent(null)).toBeNull();
    expect(formatSurge(null)).toBeNull();
  });

  it('returns null rather than rendering NaN', () => {
    expect(formatWaves(Number.NaN)).toBeNull();
  });

  // DESIGN.md §10 keeps these columns unclamped, so M2 sync can deliver a level this build
  // has no word for. It is shown **as the number it is** rather than dropped: a formatter
  // returning null here would delete the value from the dive detail, which omits a row whose
  // formatter says nothing — so the diver would see no Waves row at all over a dive that
  // records one.
  it('falls back to the bare number for a level outside the scale, rather than hiding it', () => {
    expect(formatWaves(7)).toBe('7');
    expect(formatCurrent(-1)).toBe('-1');
    // Not rounded to the nearest level either: inventing "Small" for 1.5 would be this
    // module deciding what a diver meant.
    expect(formatSurge(1.5)).toBe('1.5');
  });
});

describe('formatCoordinates', () => {
  it('renders both coordinates to five decimal places', () => {
    expect(formatCoordinates(50.123456, 14.567891)).toBe('50.12346, 14.56789');
  });
  it('returns null when either coordinate alone is missing — a lone one is not a point', () => {
    expect(formatCoordinates(null, 14.5)).toBeNull();
    expect(formatCoordinates(50.1, null)).toBeNull();
  });
  it('returns null rather than rendering half a NaN pair', () => {
    expect(formatCoordinates(Number.NaN, 14.5)).toBeNull();
    expect(formatCoordinates(50.1, Number.NaN)).toBeNull();
  });
});

describe('formatRating', () => {
  it('renders out of five', () => {
    expect(formatRating(4)).toBe('4 / 5');
  });
  it('returns null for an unrecorded rating', () => {
    expect(formatRating(null)).toBeNull();
  });
  it('returns null rather than rendering NaN', () => {
    expect(formatRating(Number.NaN)).toBeNull();
  });
});

// Review task 7, Important #2: surfaceIntervalMin used to reach the screen through
// formatDuration, unbounded — two logged dives a year apart rendered "525555 min".
// derived.ts now refuses anything a day or over, so this only ever has to present a value
// under 24 h — but even well inside that bound, a raw minute count stops being readable
// long before it stops being real: "1340 min" does not read as "almost a day" the way
// "22 h 20 min" does.
describe('formatSurfaceInterval', () => {
  it('renders under an hour in plain minutes, like a short dive duration', () => {
    expect(formatSurfaceInterval(44)).toBe('44 min');
  });
  it('switches to hours and minutes at an hour and above', () => {
    expect(formatSurfaceInterval(102)).toBe('1 h 42 min');
    expect(formatSurfaceInterval(1340)).toBe('22 h 20 min');
  });
  it('drops the minutes when they are exactly zero', () => {
    expect(formatSurfaceInterval(120)).toBe('2 h');
  });
  it('returns null for no previous dive to measure from', () => {
    expect(formatSurfaceInterval(null)).toBeNull();
  });
  it('returns null rather than rendering NaN', () => {
    expect(formatSurfaceInterval(Number.NaN)).toBeNull();
  });
});

// §3's "hours underwater" — a whole logbook's bottom time. Its own exported name over
// `formatSurfaceInterval`'s shape rule, because they answer different questions about different
// quantities; what they must never do is disagree about the shape, which one shared
// `hoursAndMinutes` makes impossible rather than merely tested.
describe('formatTimeUnderwater', () => {
  it('reads a career total in hours and minutes', () => {
    expect(formatTimeUnderwater(5772)).toBe('96 h 12 min');
  });
  // The span this one can take is unbounded, unlike a surface interval, which `derived.ts`
  // already refuses at a day. A logbook of a thousand dives is the ordinary case here and would
  // be a bug there.
  it('does not stop at a day the way a surface interval does', () => {
    expect(formatTimeUnderwater(60 * 24 * 3)).toBe('72 h');
  });
  it('reads a single short logbook in plain minutes', () => {
    expect(formatTimeUnderwater(47)).toBe('47 min');
  });
  it('drops the minutes when they are exactly zero', () => {
    expect(formatTimeUnderwater(120)).toBe('2 h');
  });
  // A recorded zero is a reading, not an absence — `logbookStats` keeps the two apart and this
  // is the half that has to show it.
  it('renders a recorded zero rather than dropping it', () => {
    expect(formatTimeUnderwater(0)).toBe('0 min');
  });
  it('returns null when nothing recorded a duration at all', () => {
    expect(formatTimeUnderwater(null)).toBeNull();
  });
  it('returns null rather than rendering NaN', () => {
    expect(formatTimeUnderwater(Number.NaN)).toBeNull();
  });
  // The two names are one shape, and this is what would fail if a second copy of the arithmetic
  // ever appeared under one of them.
  it('reads a span exactly as a surface interval of the same length does', () => {
    for (const minutes of [0, 1, 59, 60, 61, 119, 120, 1340]) {
      expect(formatTimeUnderwater(minutes)).toBe(formatSurfaceInterval(minutes));
    }
  });
});

// **The line under the Dives large title** (§0.6): `128 dives · 96 h 12 min · deepest 41.2 m`.
// Assembled from the owners that already have each piece; what is decided here is the order,
// the word "deepest", and which figures appear at all.
describe('formatLogbookSummary', () => {
  // **The spaces inside a figure are U+00A0** (M1m), so this line — the one line in the app
  // that wraps — can only fold at a middot. Every assertion below except `breaks only between
  // figures` is a claim about WORDS, so it reads the line back with its spaces normalised: a
  // non-breaking space is indistinguishable from a space on screen and in a diff, and pasting
  // invisible ones into eight expectations would make every one of them unreadable and fragile
  // for a reason none of them is about. The rule itself gets its own test, which is where the
  // characters are named out loud.
  const words = (line: string) => line.replaceAll(NON_BREAKING_SPACE, ' ');

  it('reads the three figures §3 gives the Stats tab, in that order', () => {
    expect(words(formatLogbookSummary({ dives: 128, minutes: 5772, deepestM: 41.2 }, 'metric'))).toBe(
      '128 dives · 96 h 12 min · deepest 41.2 m',
    );
  });

  // §4.1: the depth follows the diver like every other depth in the app, through `formatDepth`
  // and never a second conversion. §10 gives imperial whole feet, so the ragged figure is what
  // proves the line went through the pair rather than round it.
  it('reads the depth in the diver own units', () => {
    expect(words(formatLogbookSummary({ dives: 128, minutes: 5772, deepestM: 41.2 }, 'imperial'))).toBe(
      '128 dives · 96 h 12 min · deepest 135 ft',
    );
  });

  // **A figure with nothing behind it is omitted, not drawn as an em dash** — this module's
  // standing rule (its own top docblock), and what every other middot list in the app does.
  it('omits a figure nothing recorded rather than printing a placeholder', () => {
    expect(words(formatLogbookSummary({ dives: 28, minutes: null, deepestM: 18 }, 'metric'))).toBe(
      '28 dives · deepest 18.0 m',
    );
    expect(words(formatLogbookSummary({ dives: 28, minutes: 640, deepestM: null }, 'metric'))).toBe(
      '28 dives · 10 h 40 min',
    );
    expect(words(formatLogbookSummary({ dives: 28, minutes: null, deepestM: null }, 'metric'))).toBe('28 dives');
  });

  // **The count never drops out**, including at zero. On the empty logbook this line is the
  // whole of what tells "read and holds nothing" apart from "has not answered yet" (§10, M1h) —
  // and it must still be exactly the words `formatDiveCount` gives it, since the screen's own
  // test asserts that pair through this function.
  it('still says how many dives when there are none, and says only that', () => {
    expect(words(formatLogbookSummary({ dives: 0, minutes: null, deepestM: null }, 'metric'))).toBe('0 dives');
    expect(words(formatLogbookSummary({ dives: 0, minutes: null, deepestM: null }, 'metric'))).toBe(formatDiveCount(0));
  });

  it('says one dive in the singular, like every other count in the app', () => {
    expect(words(formatLogbookSummary({ dives: 1, minutes: 47, deepestM: 18.4 }, 'metric'))).toBe(
      '1 dive · 47 min · deepest 18.4 m',
    );
  });

  // **Where this line is allowed to fold** (§0.6, M1m). It is the one line in the app with a
  // measure — the header column stops at the floating capsule's leading edge — so it wraps, and
  // the owner's sheet draws the fold at a middot: `128 dives · 96 h 12 min ·` above `deepest
  // 41.2 m`. Nothing in the string says that on its own; with ordinary spaces throughout, the
  // device folds wherever the width happens to run out — seen on the simulator as `8 dives · 5 h
  // 19 min · deepest 41.2` above a line holding nothing but `m`, and one word earlier at this
  // example, which tears `deepest` off the figure it labels. Either way a figure loses its unit
  // or its label, which is a worse line than the one the cap was added to prevent.
  //
  // Asserted as the SET OF BREAK OPPORTUNITIES rather than as the finished string, because that
  // is the actual rule and it holds in every language: split the line on ordinary spaces and
  // what comes back must be the figures and the middots, whole. Pasting the expected line with
  // invisible U+00A0s in it would assert the same thing in a form no reader could check.
  //
  // **And the middot travels with the figure in front of it** (M3f). M1m stopped a figure being
  // torn in half and left the platform to choose which side of the fold the middot landed on; it
  // takes the last opportunity that fits, so the header folded as `128 dives · 96 h 12 min` above
  // `· deepest 41.2 m` — a second line opening with what reads as a bullet. M3e measured exactly
  // that on `formatMapSummary` and this is the same fix on the line M1m wrote the rule for. The
  // clause that used to sit here — "the separator itself keeps its ordinary spaces, it is the
  // whole of what may break" — was answering a narrower question than it appeared to: the space
  // AFTER the middot is still ordinary, so the line still folds, and it folds where the owner's
  // own sheet draws it.
  it('breaks only after a middot, never inside a figure and never before one', () => {
    const line = formatLogbookSummary({ dives: 128, minutes: 5772, deepestM: 41.2 }, 'metric');
    expect(line.split(' ')).toEqual([
      `128${NON_BREAKING_SPACE}dives${NON_BREAKING_SPACE}·`,
      `96${NON_BREAKING_SPACE}h${NON_BREAKING_SPACE}12${NON_BREAKING_SPACE}min${NON_BREAKING_SPACE}·`,
      `deepest${NON_BREAKING_SPACE}41.2${NON_BREAKING_SPACE}m`,
    ]);
    // The two separators must not become one string: `METADATA_SEPARATOR` is for the lines with no
    // measure (a dive row's metadata, a cylinder spec), where both spaces may break and nothing is
    // going to, and taking a non-breaking space there would be a rule about folding applied to a
    // line that never folds.
    expect(WRAPPING_SEPARATOR).not.toBe(METADATA_SEPARATOR);
    expect(METADATA_SEPARATOR).not.toContain(NON_BREAKING_SPACE);
    // ...and the line still has somewhere to fold, or §0.6's cap on this column would simply put
    // it back under the glass.
    expect(line).toContain(' ');
  });

  // **The shortest possible line cannot wrap at all**, which is the empty logbook's (§10, M1h):
  // "0 dives" is two words and one space, and that space is non-breaking like every other space
  // inside a figure — so the branch whose whole job is to say the logbook was read and holds
  // nothing says it on one line, at any column width, in any language.
  it('leaves the empty logbook line with nowhere to break', () => {
    const line = formatLogbookSummary({ dives: 0, minutes: null, deepestM: null }, 'metric');
    expect(line).not.toContain(' ');
    expect(words(line)).toBe(formatDiveCount(0));
  });

  // A depth the app would refuse to draw is refused here too, because the figure goes through
  // `formatDepth` — so the line can never name a depth no screen in the app would print.
  it('drops a depth that is not a depth', () => {
    expect(words(formatLogbookSummary({ dives: 3, minutes: 120, deepestM: Number.NaN }, 'metric'))).toBe(
      '3 dives · 2 h',
    );
  });
});

// DESIGN.md §3's Settings entry: the two words a diver chooses between. Derived from
// `UNIT_SYSTEMS` rather than asserted as a hand-written pair, for the reason §4.1 gives —
// a third system added to `format/units.ts` must not be able to render as nothing here
// while a two-case test went on passing. The two spellings are then pinned individually,
// so "capitalises whatever it is given" cannot pass while returning the wrong words.
describe('formatUnitSystem', () => {
  it('names every system format/units.ts declares', () => {
    for (const system of UNIT_SYSTEMS) {
      const label = formatUnitSystem(system);
      expect(label).not.toBe('');
      expect(label).toBe(label.charAt(0).toUpperCase() + label.slice(1));
    }
  });
  it('reads "Metric" and "Imperial"', () => {
    expect(formatUnitSystem('metric')).toBe('Metric');
    expect(formatUnitSystem('imperial')).toBe('Imperial');
  });
});

// ---------------------------------------------------------------------------------------
// The Map tab's own sentences (M2n — DESIGN.md §3's Map bullet)
// ---------------------------------------------------------------------------------------

// §3 asks the site sheet for a "depth/temp summary", and the temp half is a SPAN rather than a
// mean because a mean is a reading no dive took (`waterTempRange`, domain/mapSites.ts, carries
// that argument). What this function decides is only how the two figures read.
describe('formatTemperatureRange', () => {
  it('writes the unit once, after the pair', () => {
    expect(formatTemperatureRange({ coldestC: 18, warmestC: 24 }, 'metric')).toBe('18–24 °C');
  });

  // A range with nothing in it is not a range. The comparison is on the CONVERTED, rounded
  // figures rather than on the stored Celsius, which is what a diver is actually reading.
  it('collapses to one figure when both ends print the same', () => {
    expect(formatTemperatureRange({ coldestC: 21, warmestC: 21 }, 'metric')).toBe('21 °C');
    expect(formatTemperatureRange({ coldestC: 21.2, warmestC: 21.4 }, 'metric')).toBe('21 °C');
  });

  it('converts both ends, and decides the collapse in the diver’s own system', () => {
    expect(formatTemperatureRange({ coldestC: 18, warmestC: 24 }, 'imperial')).toBe('64–75 °F');
    // 21.2 °C and 21.4 °C are one figure in Celsius and two in Fahrenheit, which is correct:
    // the figures a diver reads are what may or may not differ.
    expect(formatTemperatureRange({ coldestC: 21.2, warmestC: 21.9 }, 'imperial')).toBe('70–71 °F');
  });

  it('keeps the sign on water below zero', () => {
    expect(formatTemperatureRange({ coldestC: -1, warmestC: 4 }, 'metric')).toBe('-1–4 °C');
  });

  it('says nothing when there is no range, and nothing about a corrupt one', () => {
    expect(formatTemperatureRange(null, 'metric')).toBeNull();
    expect(formatTemperatureRange({ coldestC: Number.NaN, warmestC: 4 }, 'metric')).toBeNull();
  });
});

// §3: "tapping a site shows your dives there with a depth/temp summary". The count and the depth
// come from `logbookStats` — the same owner the Dives header asks — so the figures cannot mean
// one thing there and another here.
describe('formatSiteSummary', () => {
  it('reads count, depth and water', () => {
    expect(
      formatSiteSummary({ dives: 4, minutes: 180, deepestM: 18.2 }, { coldestC: 18, warmestC: 24 }, 'metric'),
    ).toBe('4 dives · deepest 18.2 m · 18–24 °C');
  });

  // **Not `formatLogbookSummary`, and the difference is one figure.** That line is §3's Stats
  // triple about a whole logbook; this is §3's depth/temp pair about one place, so the hours are
  // absent even when `logbookStats` has them. A near-duplicate that answers a different question
  // (§4.1) — asserted, because "reuse the other one" is the obvious wrong tidy-up.
  it('leaves the hours out, even when the stats carry them', () => {
    const line = formatSiteSummary({ dives: 4, minutes: 180, deepestM: 18.2 }, null, 'metric');
    expect(line).not.toContain('h');
    expect(line).toBe('4 dives · deepest 18.2 m');
  });

  // This module's standing rule: a figure with nothing behind it is omitted, never drawn as a
  // placeholder. The count is the one that always stays.
  it('omits a figure with nothing behind it', () => {
    expect(formatSiteSummary({ dives: 1, minutes: null, deepestM: null }, null, 'metric')).toBe('1 dive');
    expect(
      formatSiteSummary({ dives: 2, minutes: null, deepestM: null }, { coldestC: 12, warmestC: 12 }, 'metric'),
    ).toBe('2 dives · 12 °C');
  });

  it('converts to the diver’s own system', () => {
    expect(
      formatSiteSummary({ dives: 3, minutes: null, deepestM: 18.2 }, { coldestC: 18, warmestC: 24 }, 'imperial'),
    ).toBe('3 dives · deepest 60 ft · 64–75 °F');
  });

  // §0.6's rule for the Dives header applies here for the identical reason and is enforced by
  // the caller's style, not by this string — but the words must not sneak a colour in either, so
  // this is the line's own half of it: no band, no hue, just the figure.
  it('says the depth as an aggregate, with no claim about a band', () => {
    expect(formatSiteSummary({ dives: 9, minutes: null, deepestM: 41.2 }, null, 'metric')).toBe(
      '9 dives · deepest 41.2 m',
    );
  });
});

/**
 * **The line under the Map tab's title, which since M3e describes a mixed population** — the
 * thing M3c measured a mode's version could not do (`Community · 3 sites` over one site and two
 * centres). One clause per switched-on kind, each naming its own noun, in `MAP_MARK_KINDS`'
 * order.
 */
describe('formatMapSummary', () => {
  // **The spaces inside a clause are U+00A0** — `formatLogbookSummary`'s rule, and this is the
  // second line in the app that wraps, so it needs the same one. Every assertion below except
  // `breaks only between clauses` is a claim about WORDS, so it reads the line back with its
  // spaces normalised, for that suite's own reason: an invisible character pasted into a dozen
  // expectations makes every one of them unreadable for a reason none of them is about.
  const words = (line: string | null) => (line === null ? null : line.replaceAll(NON_BREAKING_SPACE, ' '));
  const ALL = () =>
    words(formatMapSummary({ onMap: 7, known: 24 }, { onMap: 12, known: 30 }, { onMap: 1, known: 5 }));

  it('gives every switched-on kind its own clause, in its own noun', () => {
    expect(ALL()).toBe('7 of 24 dives · 12 of 30 sites · 1 of 5 centres');
  });

  // A kind that is switched off is absent from the line entirely — not `0`, which would be a
  // report about something the diver did not ask to see.
  it('names only the kinds it was given', () => {
    expect(words(formatMapSummary({ onMap: 7, known: 24 }, null, null))).toBe('7 of 24 dives');
    expect(words(formatMapSummary(null, { onMap: 12, known: 30 }, null))).toBe('12 of 30 sites');
    expect(words(formatMapSummary(null, null, { onMap: 1, known: 5 }))).toBe('1 of 5 centres');
  });

  // §1 and §0.6: nothing switched on is a state, and the line has nothing to say about it. Null
  // rather than `''`, so the screen draws no line at all rather than an empty one — the contract
  // `formatSiteFacts` and `formatCenterRow` already keep.
  it('says nothing at all when nothing is switched on', () => {
    expect(words(formatMapSummary(null, null, null))).toBeNull();
  });

  // "7 of 7 dives" is a sentence nobody writes, and "1 of 1 dives" is worse.
  it('drops the "of" for a kind that is entirely on the map', () => {
    expect(words(formatMapSummary({ onMap: 24, known: 24 }, { onMap: 12, known: 12 }, { onMap: 1, known: 1 }))).toBe(
      '24 dives · 12 sites · 1 centre',
    );
  });

  // A kind the diver switched on that has nothing behind it says so, in the line the screen was
  // drawing anyway — `MapScreen` explains WHY only when there is nothing else to look at.
  it('reports a switched-on kind with nothing behind it as a nought', () => {
    expect(words(formatMapSummary(null, { onMap: 0, known: 0 }, { onMap: 0, known: 4 }))).toBe('0 sites · 0 of 4 centres');
  });

  /**
   * **Each clause is fed by its own parameter, so a figure cannot land in the wrong one.** The
   * defect this guards is the whole reason the signature is three named arguments rather than a
   * list: a line describing three populations at once could report the sites figure as centres
   * and be perfectly grammatical. Every figure below is distinct, so a swap moves a number.
   */
  it('keeps each kind’s figures in its own clause', () => {
    expect(words(formatMapSummary({ onMap: 1, known: 2 }, { onMap: 3, known: 4 }, { onMap: 5, known: 6 }))).toBe(
      '1 of 2 dives · 3 of 4 sites · 5 of 6 centres',
    );
  });

  // **"dives", not "pinned dives"**: the figure counts every dive at a place the map could
  // position, which is exactly what the badges add up to. Since #39 no dive carries a fix of its
  // own, so "pinned" would name nothing.
  it('counts dives at a placed site, not fixes', () => {
    expect(words(formatMapSummary({ onMap: 4, known: 9 }, null, null))).toBe('4 of 9 dives');
    expect(ALL()).not.toContain('pinned');
  });

  // The three plurals are the three modules' own, and each is exercised at one — English needs
  // one comparison and Czech will need three forms (§0.5, i18next), so a plural typed into a
  // clause here would be a second place to fix.
  it('pluralises each noun on its own count', () => {
    expect(words(formatMapSummary({ onMap: 1, known: 1 }, { onMap: 1, known: 1 }, { onMap: 1, known: 1 }))).toBe(
      '1 dive · 1 site · 1 centre',
    );
  });

  /**
   * **And it folds where the Dives header folds**, which is the half the simulator had to settle:
   * left to the platform this line broke at the space BEFORE a middot and opened its second line
   * with one, reading as a bullet rather than as the tail of a sentence.
   *
   * Asserted as the SET OF BREAK OPPORTUNITIES rather than as the finished string, exactly as
   * `formatLogbookSummary`'s own test is and for the same reason: split on ordinary spaces and
   * what comes back must be the clauses and the middots, whole. Pasting the expected line with
   * invisible U+00A0s in it would assert the same thing in a form no reader could check.
   */
  it('breaks only after a middot, never inside a clause and never before one', () => {
    const line = formatMapSummary({ onMap: 7, known: 24 }, { onMap: 12, known: 30 }, null);
    expect(line?.split(' ')).toEqual([
      `7${NON_BREAKING_SPACE}of${NON_BREAKING_SPACE}24${NON_BREAKING_SPACE}dives${NON_BREAKING_SPACE}·`,
      `12${NON_BREAKING_SPACE}of${NON_BREAKING_SPACE}30${NON_BREAKING_SPACE}sites`,
    ]);
    // The middot travels with the clause in front of it, which is the whole difference from
    // `METADATA_SEPARATOR` — and that constant is deliberately left as it is, so the two must
    // not be the same string.
    expect(WRAPPING_SEPARATOR).not.toBe(METADATA_SEPARATOR);
    expect(METADATA_SEPARATOR).not.toContain(NON_BREAKING_SPACE);
    // ...and it still has somewhere to fold, or the cap §0.6 put on this column would simply put
    // the line back under the glass.
    expect(line).toContain(' ');
  });

  /**
   * **The layer labels are gone, and their absence is the decision.** `Your dives`, `Community`
   * and `Dive centres` each named the one population a mode was showing; with three of them on
   * one map there is no single label the line could carry, and each clause's own noun does the
   * naming instead. The place count went with them: `3 sites` meant the diver's own markers, and
   * that word now belongs to the catalogue's clause beside it.
   */
  it('names no layer, and counts no places of the diver’s own', () => {
    expect(ALL()).not.toContain('Your dives');
    expect(ALL()).not.toContain('Community');
    expect(ALL()).not.toContain('Dive centres');
    expect(ALL()).not.toContain('on the map');
  });
});

/** What a screen reader hears for one mark, which since M3e has to include the KIND: three kinds
 * are on one map at once and a numeral, a `storefront` and an empty disc are all invisible to it
 * (`components/DiveMap.tsx`). */
describe('the map marks’ spoken names', () => {
  it('names the place and how many of your dives are there', () => {
    expect(formatDiveMarkLabel('Blue Hole', 2)).toBe('Blue Hole, 2 dives');
    expect(formatDiveMarkLabel('Blue Hole', 1)).toBe('Blue Hole, 1 dive');
  });

  it('names a catalogue row’s kind, in that noun’s own words', () => {
    expect(formatSiteMarkLabel('Vis')).toBe('Vis, dive site');
    expect(formatCenterMarkLabel('Ponorka')).toBe('Ponorka, dive centre');
  });

  // The two nouns differ, and that is the whole point of two functions: a shop announced as a
  // dive site is precisely the confusion §3 says a map may not create.
  it('never calls a centre a site', () => {
    expect(formatCenterMarkLabel('Ponorka')).not.toContain('dive site');
    expect(formatSiteMarkLabel('Vis')).not.toContain('dive centre');
  });

  // Spoken, not displayed: a comma rather than the metadata separator every figure line uses.
  it('reads as a sentence rather than as a line of figures', () => {
    for (const label of [formatDiveMarkLabel('Blue Hole', 2), formatSiteMarkLabel('Vis'), formatCenterMarkLabel('Ponorka')]) {
      expect(label).not.toContain(METADATA_SEPARATOR);
      expect(label).toContain(', ');
    }
  });
});

describe('formatCenterCount', () => {
  it('pluralises a single centre', () => {
    expect(formatCenterCount(1)).toBe('1 centre');
    expect(formatCenterCount(0)).toBe('0 centres');
    expect(formatCenterCount(12)).toBe('12 centres');
  });
});

/**
 * A centre's second line in the directory: what the catalogue knows about the shop and what the
 * diver's own logbook says about it, which is the pair that makes a community directory worth
 * reading.
 */
const VIEWER = { signedIn: true, userId: 'me' };
const PUBLIC_CENTER = { status: 'active', rejectedAt: null, createdBy: null, dirty: false } as const;

describe('formatCenterRow', () => {
  it('joins the country and the dive count', () => {
    expect(formatCenterRow({ country: 'HR', ...PUBLIC_CENTER }, 3, VIEWER)).toBe('HR · 3 dives');
    expect(formatCenterRow({ country: 'HR', ...PUBLIC_CENTER }, 1, VIEWER)).toBe('HR · 1 dive');
  });

  it('omits the half that has nothing behind it', () => {
    expect(formatCenterRow({ country: null, ...PUBLIC_CENTER }, 2, VIEWER)).toBe('2 dives');
    expect(formatCenterRow({ country: 'HR', ...PUBLIC_CENTER }, 0, VIEWER)).toBe('HR');
    expect(formatCenterRow({ country: '', ...PUBLIC_CENTER }, 2, VIEWER)).toBe('2 dives');
  });

  /**
   * **A nought is omitted, not drawn**, and this is the one place this module's standing rule
   * does real work rather than merely being observed: most rows in a community catalogue are
   * shops the diver has never used, so a column of `0 dives` would say the same nothing on every
   * row. A centre's own PAGE takes the other answer (`formatSiteSummary` always states the
   * count), because a page opened to ask "what did I do with this shop" must answer.
   */
  it('answers null for a centre with nothing to say', () => {
    expect(formatCenterRow({ country: null, ...PUBLIC_CENTER }, 0, VIEWER)).toBeNull();
    expect(formatCenterRow({ country: '', ...PUBLIC_CENTER }, 0, VIEWER)).toBeNull();
  });
});

/** A site research has not marked: the two columns `formatSiteFacts` reads for its word (#93). */
const PUBLIC = { status: 'active', rejectedAt: null, createdBy: null, dirty: false } as const;
const UNMARKED = { research: null, notice: null, ...PUBLIC } as const;

// What the catalogue knows about a site, under its name on the community layer. Every element is
// one of this module's existing formatters, so a site's `entry` reads the same word here as on
// the dive that was logged there (§4.1).
describe('formatSiteFacts', () => {
  it('reads country, entry, salinity, water body and the site’s own depth', () => {
    expect(
      formatSiteFacts(
        { country: 'Croatia', entry: ['boat'], salinity: 'salt', waterBody: 'ocean', maxDepthM: 34, ...UNMARKED },
        'metric',
        VIEWER,
      ),
    ).toBe('Croatia · Boat · Salt · Ocean · 34.0 m');
  });

  // A site's entry is a set (#31): every way in it offers, each as the word a dive logged there
  // reads, and none when it records none.
  it('reads every way into the site', () => {
    expect(
      formatSiteFacts(
        { country: 'Croatia', entry: ['shore', 'boat'], salinity: 'salt', waterBody: null, maxDepthM: null, ...UNMARKED },
        'metric',
        VIEWER,
      ),
    ).toBe('Croatia · Shore · Boat · Salt');
  });

  // §5 asks a new site only for a name, so a row with nothing else is the expected shape rather
  // than a degraded one — null, so a caller draws no line at all rather than an empty one.
  it('says nothing at all about a site that carries nothing but a name', () => {
    expect(
      formatSiteFacts({ country: null, entry: [], salinity: null, waterBody: null, maxDepthM: null, ...UNMARKED }, 'metric', VIEWER),
    ).toBeNull();
    expect(
      formatSiteFacts({ country: '', entry: [], salinity: null, waterBody: null, maxDepthM: null, ...UNMARKED }, 'metric', VIEWER),
    ).toBeNull();
  });

  it('omits whichever facts are missing rather than reserving a slot for them', () => {
    expect(
      formatSiteFacts({ country: 'Croatia', entry: [], salinity: null, waterBody: null, maxDepthM: 34, ...UNMARKED }, 'metric', VIEWER),
    ).toBe('Croatia · 34.0 m');
  });

  it('converts the site depth to the diver’s own system', () => {
    expect(
      formatSiteFacts({ country: null, entry: [], salinity: null, waterBody: null, maxDepthM: 34, ...UNMARKED }, 'imperial', VIEWER),
    ).toBe('112 ft');
  });

  // #93, strip 5: the Map's sheet for a place the diver dived says research's mark too — first, as
  // the directory's row does — and a grave says nothing outside its page.
  it('leads with the mark word, and says none for a grave or a word it does not know', () => {
    const facts: Parameters<typeof formatSiteFacts>[0] = {
      country: 'GB',
      entry: [],
      salinity: null,
      waterBody: null,
      maxDepthM: null,
      ...UNMARKED,
    };
    expect(formatSiteFacts({ ...facts, research: 'unclear', notice: null }, 'metric', VIEWER)).toBe('unconfirmed · GB');
    expect(formatSiteFacts({ ...facts, research: null, notice: 'prohibited' }, 'metric', VIEWER)).toBe('diving prohibited · GB');
    expect(formatSiteFacts({ ...facts, country: null, research: 'unclear', notice: null }, 'metric', VIEWER)).toBe('unconfirmed');
    expect(formatSiteFacts({ ...facts, research: null, notice: 'sensitive' }, 'metric', VIEWER)).toBe('GB');
    expect(formatSiteFacts({ ...facts, research: null, notice: 'closed' as never }, 'metric', VIEWER)).toBe('GB');
  });
});

// The one line about a place on the Map's sheets (#158): where it is, how deep and what it is.
describe('formatSiteGlance', () => {
  const zenobia: Parameters<typeof formatSiteGlance>[0] = { country: 'CY', minDepthM: 16, maxDepthM: 42, siteTypes: ['wreck'], entry: ['boat'], ...UNMARKED };
  const bare: Parameters<typeof formatSiteGlance>[0] = { country: null, minDepthM: null, maxDepthM: null, siteTypes: [], entry: [], ...UNMARKED };

  it('says the country by name, the depth, the types and the ways in', () => {
    expect(formatSiteGlance(zenobia, 'metric', VIEWER)).toBe('Cyprus · 16–42 m · Wreck · Boat');
    expect(formatSiteGlance({ ...zenobia, minDepthM: null, siteTypes: ['reef', 'wall'], entry: [] }, 'metric', VIEWER)).toBe(
      'Cyprus · 42 m · Reef · Wall',
    );
    expect(formatSiteGlance({ ...zenobia, siteTypes: [], entry: [] }, 'imperial', VIEWER)).toBe('Cyprus · 52–138 ft');
  });

  it('is led by the word about its state or its mark', () => {
    expect(formatSiteGlance({ ...bare, country: 'HR', research: 'unclear' }, 'metric', VIEWER)).toBe('unconfirmed · Croatia');
    expect(formatSiteGlance({ ...bare, country: 'HR', notice: 'prohibited' }, 'metric', VIEWER)).toBe('diving prohibited · Croatia');
    expect(formatSiteGlance({ ...bare, country: 'CZ', status: 'pending', createdBy: 'me' }, 'metric', VIEWER)).toBe('in review · Czechia');
  });

  it('keeps a country it cannot name as stored, and says nothing when nothing is known', () => {
    expect(formatSiteGlance({ ...bare, country: 'Croatia' }, 'metric', VIEWER)).toBe('Croatia');
    expect(formatSiteGlance(bare, 'metric', VIEWER)).toBeNull();
    expect(formatSiteGlance({ ...bare, country: ' ' }, 'metric', VIEWER)).toBeNull();
  });

  it('reads in Czech', () => {
    setActiveLanguage('cs');
    try {
      expect(formatSiteGlance(zenobia, 'metric', VIEWER)).toBe('Kypr · 16–42 m · Vrak · Loď');
    } finally {
      setActiveLanguage('en');
    }
  });
});

describe('formatCenterGlance', () => {
  const center = { country: 'CY', address: 'Adonidos 13', ...PUBLIC };

  it('says the country by name and the address', () => {
    expect(formatCenterGlance(center, VIEWER)).toBe('Cyprus · Adonidos 13');
    expect(formatCenterGlance({ ...center, address: '  ' }, VIEWER)).toBe('Cyprus');
    expect(formatCenterGlance({ ...center, country: null, address: null }, VIEWER)).toBeNull();
  });

  it('is led by the word about its state', () => {
    expect(formatCenterGlance({ ...center, status: 'private', createdBy: 'me' }, VIEWER)).toBe('only yours · Cyprus · Adonidos 13');
  });
});

describe('the state word on a facts line (#54)', () => {
  const mine = { createdBy: 'me', dirty: false, rejectedAt: null };
  const site = { country: 'CZ', entry: [], salinity: null, waterBody: null, maxDepthM: null, research: null, notice: null };

  it('the state word leads a site\'s and a centre\'s facts line, before #93\'s mark', () => {
    const review = { ...site, ...mine, status: 'pending' as const };
    expect(formatSiteFacts({ ...review, research: 'unclear' }, 'metric', VIEWER)).toBe('in review · unconfirmed · CZ');
    expect(formatSiteRow({ ...review, research: 'unclear' }, 2, 'metric', VIEWER)).toBe(
      'in review · unconfirmed · CZ · 2 dives',
    );
    expect(formatCenterRow({ country: 'HR', ...mine, status: 'pending' }, 3, VIEWER)).toBe('in review · HR · 3 dives');
    expect(formatCenterRow({ country: null, ...mine, status: 'private' }, 0, VIEWER)).toBe('only yours');
    // Declined reads as private again on a list.
    expect(
      formatSiteFacts({ ...site, ...mine, status: 'private', rejectedAt: '2026-12-01T00:00:00Z' }, 'metric', VIEWER),
    ).toBe('only yours · CZ');
  });

  it('says nothing for a catalogue place or another diver\'s, and reads in Czech', () => {
    expect(formatSiteFacts({ ...site, ...mine, status: 'active' }, 'metric', VIEWER)).toBe('CZ');
    expect(formatSiteFacts({ ...site, ...mine, createdBy: 'other', status: 'pending' }, 'metric', VIEWER)).toBe('CZ');
    setActiveLanguage('cs');
    try {
      expect(formatSiteFacts({ ...site, ...mine, status: 'pending' }, 'metric', VIEWER)).toBe('v kontrole · CZ');
      expect(formatSiteFacts({ ...site, ...mine, status: 'private' }, 'metric', VIEWER)).toBe('jen vaše · CZ');
    } finally {
      setActiveLanguage('en');
    }
  });
});

/**
 * **A site's row in the sites directory** (M3f) — `formatCenterRow`'s deliberate near-duplicate,
 * differing on the one axis §6 gives the two tables: a centre has a country and a website, a site
 * has four facts more, and they are what a diver opens a catalogue of rocks to read.
 *
 * The facts half is `formatSiteFacts`' and is asserted here only where the two meet: that it is
 * *that* line and not a second listing of the same columns, and that the dive count joins it in
 * the same middot list.
 */
const KOTELNA: Parameters<typeof formatSiteRow>[0] = {
  country: 'CZ',
  entry: ['shore'],
  salinity: 'fresh',
  waterBody: 'quarry',
  maxDepthM: 42,
  ...UNMARKED,
};
const NAMELESS: Parameters<typeof formatSiteRow>[0] = {
  country: null,
  entry: [],
  salinity: null,
  waterBody: null,
  maxDepthM: null,
  ...UNMARKED,
};

describe('formatSiteRow', () => {
  it('joins what the catalogue knows to how many dives the diver has there', () => {
    expect(formatSiteRow(KOTELNA, 3, 'metric', VIEWER)).toBe('CZ · Shore · Fresh · Quarry · 42.0 m · 3 dives');
    expect(formatSiteRow(KOTELNA, 1, 'metric', VIEWER)).toBe('CZ · Shore · Fresh · Quarry · 42.0 m · 1 dive');
  });

  // It is `formatSiteFacts`' line and not a second listing of the same five columns — asserted as
  // an equality against that function, so a row that started spelling its own facts (a different
  // order, a raw `quarry`, a metric depth) fails here rather than drifting one screen away from
  // the Map's card about the same site.
  it('states the catalogue’s facts in exactly the words the map states them', () => {
    expect(formatSiteRow(KOTELNA, 0, 'imperial', VIEWER)).toBe(formatSiteFacts(KOTELNA, 'imperial', VIEWER));
    expect(formatSiteRow(KOTELNA, 0, 'imperial', VIEWER)).toContain('138 ft');
  });

  it('omits the half that has nothing behind it', () => {
    expect(formatSiteRow(NAMELESS, 2, 'metric', VIEWER)).toBe('2 dives');
    expect(formatSiteRow({ ...NAMELESS, country: 'CZ' }, 0, 'metric', VIEWER)).toBe('CZ');
  });

  /**
   * **A nought is omitted, not drawn**, for `formatCenterRow`'s reason: most rows in a community
   * catalogue are places the diver has never been, so a column of `0 dives` would say the same
   * nothing on every row. A site's own PAGE takes the other answer (`formatSiteSummary` always
   * states the count), because a page opened to ask "what have I done here" must answer.
   */
  it('answers null for a site with nothing to say', () => {
    expect(formatSiteRow(NAMELESS, 0, 'metric', VIEWER)).toBeNull();
  });

  // #93, strip 5: the directory's row has no provenance word, so research's mark leads its line.
  it('starts with the mark word', () => {
    expect(formatSiteRow({ ...KOTELNA, research: 'unclear' }, 3, 'metric', VIEWER)).toBe(
      'unconfirmed · CZ · Shore · Fresh · Quarry · 42.0 m · 3 dives',
    );
    expect(formatSiteRow({ ...NAMELESS, notice: 'prohibited' }, 0, 'metric', VIEWER)).toBe('diving prohibited');
    expect(formatSiteRow({ ...NAMELESS, notice: 'sensitive' }, 0, 'metric', VIEWER)).toBeNull();
    setActiveLanguage('cs');
    try {
      expect(formatSiteRow({ ...NAMELESS, research: 'unclear' }, 0, 'metric', VIEWER)).toBe('nepotvrzené');
      expect(formatSiteRow({ ...NAMELESS, notice: 'prohibited' }, 0, 'metric', VIEWER)).toBe('potápění zakázáno');
    } finally {
      setActiveLanguage('en');
    }
  });
});

// `formatDiveCount`'s sibling, exported since M3f for the sites directory's own count line. One
// comparison in English; Czech needs three forms (§0.5), which is why the plural is here and not
// in a template literal on a screen.
describe('formatSiteCount', () => {
  it('pluralises a single site', () => {
    expect(formatSiteCount(1)).toBe('1 site');
    expect(formatSiteCount(0)).toBe('0 sites');
    expect(formatSiteCount(12)).toBe('12 sites');
  });
});


/**
 * **§3's certification wallet, as a diver reads it** (M3b).
 *
 * Both of these fail quietly: a label that falls back too eagerly turns a real card into a
 * placeholder, and a summary that says "expires" over a date that has passed tells a diver
 * their O₂ card is still good. The judgement behind the second — whether the card has run out —
 * is `certificationExpiry`'s (domain/certifications.ts) and is tested there; what is tested
 * here is the wording it decides.
 */
describe('certificationLabel', () => {
  it('reads the agency and the course together, the way a diver says it', () => {
    expect(certificationLabel({ agency: 'PADI', course: 'Rescue Diver' })).toBe('PADI Rescue Diver');
  });

  it('takes whichever half the card has', () => {
    expect(certificationLabel({ agency: 'SSI', course: null })).toBe('SSI');
    expect(certificationLabel({ agency: null, course: 'Open Water' })).toBe('Open Water');
  });

  /**
   * Always a string, never null — `diveSiteLabel`'s contract, and the same reason: a row with
   * no heading is a blank line, which is the defect itself. §6 makes every column nullable, so
   * a card naming nothing can arrive from another client even though `certificationRefusal`
   * will not let a diver author one.
   */
  it('falls back for a card that names nothing, blanks included', () => {
    expect(certificationLabel({ agency: null, course: null })).toBe(untitledCertification());
    expect(certificationLabel({ agency: '   ', course: '' })).toBe(untitledCertification());
  });
});

describe('formatCertificationSummary', () => {
  const card = {
    cardNumber: '1234567',
    issuedOn: '2018-07-14',
    expiresOn: null as string | null,
    neverExpires: false,
  };

  it('lists the number and the issue date, middot-separated', () => {
    expect(formatCertificationSummary(card, null)).toBe('#1234567 · issued 14 Jul 2018');
  });

  it('says a card is still good in the present tense', () => {
    expect(formatCertificationSummary({ ...card, expiresOn: '2027-07-14' }, 'current')).toBe(
      '#1234567 · issued 14 Jul 2018 · expires 14 Jul 2027',
    );
  });

  /** The fact the diver would want to see, and nothing more: no colour (§0.1 spends hue on
   * depth alone), no icon, no nudge. §3 gives currency and its refresher sentence to the Stats
   * screen. */
  it('says a card has run out in the past tense, and nothing else happens', () => {
    expect(formatCertificationSummary({ ...card, expiresOn: '2024-07-14' }, 'expired')).toBe(
      '#1234567 · issued 14 Jul 2018 · expires 14 Jul 2024'.replace('expires', 'expired'),
    );
  });

  /** A date this build cannot judge is still the diver's, so it is shown as it stands rather
   * than judged — `certificationExpiry` answering null is the "we do not know" case. */
  it('keeps the present tense when the expiry could not be judged', () => {
    expect(formatCertificationSummary({ ...card, expiresOn: 'sometime' }, null)).toBe(
      '#1234567 · issued 14 Jul 2018 · expires sometime',
    );
  });

  /** #144: *Doesn't expire* is a fact the diver set, said where a date would go, and as plainly. */
  it('says a card that does not expire so, where the date would go', () => {
    expect(
      formatCertificationSummary({ cardNumber: '1702334', issuedOn: '2021-06-12', expiresOn: null, neverExpires: true }, null),
    ).toBe('#1702334 · issued 12 Jun 2021 · doesn’t expire');
  });

  /** A row holding both comes from no client of ours (the date wins everywhere it is written), so the
   * date, which is what the card is checked against, is what it shows. */
  it('shows the date over Doesn’t expire when a row holds both', () => {
    expect(formatCertificationSummary({ ...card, expiresOn: '2027-07-14', neverExpires: true }, 'current')).toBe(
      '#1234567 · issued 14 Jul 2018 · expires 14 Jul 2027',
    );
  });

  it('omits every part the card has nothing behind', () => {
    expect(formatCertificationSummary({ cardNumber: null, issuedOn: null, expiresOn: '2027-07-14', neverExpires: false }, 'current')).toBe(
      'expires 14 Jul 2027',
    );
    expect(formatCertificationSummary({ cardNumber: '  ', issuedOn: '2018-07-14', expiresOn: null, neverExpires: false }, null)).toBe(
      'issued 14 Jul 2018',
    );
  });

  /**
   * **Null rather than an em dash**, which is §3's own distinction rather than an
   * inconsistency with the Stats screen: M3a gives a dash to a screen with a fixed inventory,
   * and this is a list whose rows vary with what the diver recorded. An empty second line
   * under a name reads as a value that failed to load.
   */
  it('answers null when there is nothing to add beyond the card’s own name', () => {
    expect(formatCertificationSummary({ cardNumber: null, issuedOn: null, expiresOn: null, neverExpires: false }, null)).toBeNull();
  });
});

// ---------------------------------------------------------------------------------------
// Czech (M3g) — §4.1's owner still owns it, it just looks the word up
// ---------------------------------------------------------------------------------------
//
// What is asserted here is the part translation could break invisibly: a vocabulary value that
// resolves to its own KEY, a date whose whole shape changes, a figure whose separator does not,
// and the §10 case where a value from a newer client has no word in either language.

describe('in Czech', () => {
  beforeEach(() => {
    setActiveLanguage('cs');
  });
  afterEach(() => {
    setActiveLanguage('en');
  });

  it('reads the whole Dives header line in Czech, with a comma in the depth', () => {
    // §0.6's own example, translated: `128 ponorů · 96 h 12 min · nejhlubší 41,2 m`. The
    // non-breaking spaces M1m sets inside each figure survive, which is why this compares
    // against a string built from the same constant rather than a typed-out line.
    const line = formatLogbookSummary({ dives: 128, minutes: 5772, deepestM: 41.2 }, 'metric');
    expect(line.replace(new RegExp(NON_BREAKING_SPACE, 'gu'), ' ')).toBe(
      '128 ponorů · 96 h 12 min · nejhlubší 41,2 m',
    );
  });

  it('keeps the header’s one-dive case grammatical, which English gets for free', () => {
    const line = formatLogbookSummary({ dives: 1, minutes: 47, deepestM: 12 }, 'metric');
    expect(line.replace(new RegExp(NON_BREAKING_SPACE, 'gu'), ' ')).toBe(
      '1 ponor · 47 min · nejhlubší 12,0 m',
    );
  });

  it('writes a date the way Czech writes one, day and month as numerals', () => {
    expect(formatDiveDate('2026-08-16')).toBe('16. 8. 2026');
    expect(formatDiveDate('2026-01-01')).toBe('1. 1. 2026');
    // And still hands back an uninterpretable value unchanged — the never-invent rule is not
    // a property of the English pattern.
    expect(formatDiveDate('sometime')).toBe('sometime');
  });

  it('reads every vocabulary in Czech rather than as a key', () => {
    expect(formatEntry('shore')).toBe('Břeh');
    expect(formatSalinity('fresh')).toBe('Sladká');
    expect(formatWaterBody('quarry')).toBe('Lom');
    expect(formatTankMaterial('steel')).toBe('Ocel');
    expect(formatConfiguration('twinset')).toBe('Dvojče');
    expect(formatSuit('semidry')).toBe('Polosuchý');
    expect(formatWaves(0)).toBe('Klid');
    expect(formatCurrent(0)).toBe('Žádný');
    // The three scales disagree about gender where English repeats a word, which is the whole
    // reason they stayed three tables: *žádný proud*, *žádné vlnobití*.
    expect(formatSurge(0)).toBe('Žádné');
    expect(formatCurrent(3)).not.toBe(formatSurge(3));
  });

  it('capitalises a value neither language has a word for, rather than printing the key', () => {
    // §10: a value from a client this build does not know is stored and flagged, never
    // refused — so `dive.entry` is typed `Entry` and can hold this at runtime. A bare lookup
    // would put the literal text `vocabulary.entry.jetty` on a dive detail.
    expect(formatEntry('jetty' as Entry)).toBe('Jetty');
    expect(formatSuit('membrane' as Suit)).toBe('Membrane');
    // The same rule for the numeric scales, whose out-of-range value is shown as the number
    // it is — with a Czech decimal mark, because it is a figure.
    expect(formatWaves(7)).toBe('7');
    expect(formatWaves(1.5)).toBe('1,5');
  });

  it('names a place with no name of its own in Czech', () => {
    expect(unnamedSite()).toBe('Nepojmenovaná lokalita');
    expect(unnamedCenter()).toBe('Nepojmenované centrum');
    expect(diveSiteLabel({ siteName: null, centerName: null })).toBe('Nepojmenovaná lokalita');
    expect(untitledCertification()).toBe('Certifikace');
  });

  it('says what a card’s dates mean without a verb that has to agree with a noun', () => {
    expect(
      formatCertificationSummary({ cardNumber: '1234567', issuedOn: '2018-07-14', expiresOn: '2027-07-14', neverExpires: false }, 'current'),
    ).toBe('č. 1234567 · vydáno 14. 7. 2018 · platí do 14. 7. 2027');
    expect(
      formatCertificationSummary({ cardNumber: null, issuedOn: null, expiresOn: '2024-03-03', neverExpires: false }, 'expired'),
    ).toBe('platnost skončila 3. 3. 2024');
    expect(
      formatCertificationSummary({ cardNumber: '1702334', issuedOn: '2021-06-12', expiresOn: null, neverExpires: true }, null),
    ).toBe('č. 1702334 · vydáno 12. 6. 2021 · nevyprší');
  });

  it('declines the RMV window rather than interpolating a nominative count into it', () => {
    // The case English never has to think about: *z posledních 5 ponorů* governs the genitive,
    // so a sentence built by dropping `formatDiveCount`'s own phrase into it would read
    // *z posledních 3 ponory*. This key carries its own four forms.
    expect(formatRmvWindow(1)).toBe('Průměr z posledního 1 ponoru se zaznamenaným plynem.');
    expect(formatRmvWindow(3)).toBe('Průměr z posledních 3 ponorů se zaznamenaným plynem.');
    expect(formatRmvWindow(5)).toBe('Průměr z posledních 5 ponorů se zaznamenaným plynem.');
    expect(formatRmvWindow(1)).not.toBe(formatRmvWindow(3));
  });

  /**
   * **The Map summary's coverage clause — the composed count phrase M3g flagged and left here.**
   *
   * The defect was invisible in every sense that matters: English's *"1 of 2 sites"* is right,
   * every test was green, and the Czech it produced — *1 z 2 lokality* — is a phrase a Czech
   * reader trips over and no assertion asked about. `z` governs the genitive; `count.sites`'
   * phrase is nominative. So the clause is rebuilt with the noun on the FIRST number, which is
   * the nominative position it is already in, and the preposition left governing a bare numeral.
   *
   * Asserted at four counts because that is what makes it a test of the rule rather than of the
   * key: one clause in Czech proves nothing about the noun's case, and the `few` row is where
   * the `z`/`ze` alternation lives.
   */
  it('hangs the map’s coverage noun where Czech can take it, not after the preposition', () => {
    const words = (line: string | null) => (line === null ? null : line.replaceAll(NON_BREAKING_SPACE, ' '));
    expect(words(formatMapSummary({ onMap: 7, known: 24 }, null, null))).toBe('7 ponorů z 24');
    expect(words(formatMapSummary(null, { onMap: 1, known: 2 }, null))).toBe('1 lokalita ze 2');
    expect(words(formatMapSummary(null, null, { onMap: 2, known: 5 }))).toBe('2 centra z 5');
    expect(words(formatMapSummary(null, { onMap: 3, known: 30 }, null))).toBe('3 lokality z 30');

    // The defect itself, named: the old composition put the nominative phrase after `z`.
    expect(words(formatMapSummary(null, { onMap: 1, known: 2 }, null))).not.toContain('z 2 lokality');
  });

  /** The collapsed case is untouched by any of it — when everything is drawn there is no
   * comparison to make, so the clause is `formatSiteCount`'s own phrase and nothing else. */
  it('drops the coverage half in Czech too, when everything is on the map', () => {
    const words = (line: string | null) => (line === null ? null : line.replaceAll(NON_BREAKING_SPACE, ' '));
    expect(words(formatMapSummary({ onMap: 24, known: 24 }, { onMap: 2, known: 2 }, null))).toBe(
      '24 ponorů · 2 lokality',
    );
  });

  it('leaves a unit symbol alone — those are the same marks in both languages', () => {
    expect(formatDuration(72)).toBe('72 min');
    expect(formatVolume(11.1)).toBe('11,1 l');
    expect(formatSuitThickness(2.5)).toBe('2,5 mm');
    expect(formatRmv(18.4, 'metric')).toBe('18,4 l/min');
    // The gas pair added in M3 goes through `figureText` like every other convertible figure,
    // so a Czech imperial diver gets the comma and the same unit word — `cu ft` is a mark, not
    // a word, exactly as `ft` and `psi` are.
    expect(formatRmv(18.4, 'imperial')).toBe('0,65 cu ft/min');
    expect(formatDepth(41.2, 'metric')).toBe('41,2 m');
    expect(formatDepth(41.2, 'imperial')).toBe('135 ft');
  });

  /**
   * **The one figure deliberately left with a decimal point**, and it is not an oversight.
   * A pair of coordinates is already separated by a comma, so `50,12345, 14,56789` is four
   * numbers to anyone reading it quickly and two to nobody. Recorded here so the next reader
   * finds a decision rather than a gap.
   */
  it('keeps a decimal point in a coordinate pair, where a comma already separates the two', () => {
    expect(formatCoordinates(50.12345, 14.56789)).toBe('50.12345, 14.56789');
  });
});

// ---------------------------------------------------------------------------------------
// The suggestion row's words (2026-11-14, the design canvas)
// ---------------------------------------------------------------------------------------

describe('a suggestion row', () => {
  const visited = { dives: 4, lastDate: '2026-05-18', deepestM: 34.6, sites: 1 };

  it('says how many dives were done under the name, and when the last one was', () => {
    expect(formatSuggestionMeta(visited, 'siteName')).toBe(`4 dives · last ${formatDiveDate('2026-05-18')}`);
  });

  // The canvas's centre row: "12 dives · 5 sites · last …" — a centre is a relationship, and
  // how many places it took the diver to is half of it.
  it('adds how many places for a centre, and only for a centre', () => {
    const centre = { ...visited, dives: 12, sites: 5 };
    expect(formatSuggestionMeta(centre, 'centerName')).toBe(`12 dives · 5 sites · last ${formatDiveDate('2026-05-18')}`);
    expect(formatSuggestionMeta(centre, 'buddy')).toBe(`12 dives · last ${formatDiveDate('2026-05-18')}`);
  });

  // A name no dive carries has nothing done under it, and "0 dives" under a name the list is
  // offering reads as a contradiction. No line at all.
  it('says nothing about a name no logged dive carries', () => {
    expect(formatSuggestionMeta({ dives: 0, lastDate: null, deepestM: null, sites: 0 }, 'buddy')).toBeNull();
  });

  // A site's trailing figure is its deepest dive, in the diver's own units. Nothing trails a
  // centre (its heading already says what the canvas's `used` would) or a person, of whom no
  // figure is true.
  it('trails a site with its deepest dive in the diver’s units, and nothing else with anything', () => {
    expect(formatSuggestionFigure(visited, 'siteName', 'metric')).toBe(formatDepth(34.6, 'metric'));
    expect(formatSuggestionFigure(visited, 'siteName', 'imperial')).toBe(formatDepth(34.6, 'imperial'));
    expect(formatSuggestionFigure(visited, 'centerName', 'metric')).toBeNull();
    expect(formatSuggestionFigure({ ...visited, deepestM: null }, 'siteName', 'metric')).toBeNull();
  });

  // The cluster label over the diver's own history: "YOUR BUDDIES · 2" once the style uppercases it.
  it('heads the list with what kind of thing it is and how many are offered', () => {
    expect(formatSuggestionsTitle('buddy', 2)).toBe('Your buddies · 2');
    expect(formatSuggestionsTitle('guide', 2)).toBe('Your guides · 2');
  });
});

// ---------------------------------------------------------------------------------------
// The site and centre picker's words (issue #19)
// ---------------------------------------------------------------------------------------

describe('the place picker', () => {
  const row = (over: Partial<PickerRow> = {}): PickerRow => ({
    id: 'r',
    name: 'Vis',
    country: null,
    provenance: 'community',
    dived: null,
    distanceKm: null,
    selected: false,
    alsoCalled: null,
    mark: null,
    description: null,
    point: null,
    ...over,
  });
  const visited = { dives: 4, lastDate: '2026-05-18', deepestM: 34.6, sites: 2 };
  const wording = { siteName: 'Vrak Teti', nearRadiusKm: 50, system: 'metric' as const };

  // A distance on a list sorted by it: a tenth while a tenth is a real difference, whole once it
  // is not — `7.6 km`, `13 km` — and the same in miles.
  it('reads a distance to a tenth under ten and whole from ten, in the diver’s units', () => {
    expect(formatDistance(7.62, 'metric')).toBe('7.6 km');
    expect(formatDistance(13.2, 'metric')).toBe('13 km');
    expect(formatDistance(1, 'metric')).toBe('1.0 km');
    // Rounds before it decides, so 9.96 is not drawn as `10.0 km`.
    expect(formatDistance(9.96, 'metric')).toBe('10 km');
    expect(formatDistance(7.6, 'imperial')).toBe('4.7 mi');
    expect(formatDistance(50, 'imperial')).toBe('31 mi');
    expect(formatDistance(1, 'imperial')).toBe('0.6 mi');
    expect(formatDistance(0.95, 'imperial')).toBe('0.6 mi');
    expect(formatDistance(9.96, 'imperial')).toBe('6.2 mi');
  });

  // A diver standing at the site read `0.0 km` — a distance that says "nowhere". Under a kilometre
  // (half a mile) the figure is metres (feet) to the nearest ten, and never less than ten: the
  // fix is not good to a metre, and `0 m` would be the same false claim in a smaller unit.
  it('reads a short distance in metres or feet, to the nearest ten and never under ten', () => {
    expect(formatDistance(0.004, 'metric')).toBe('10 m');
    expect(formatDistance(0, 'metric')).toBe('10 m');
    expect(formatDistance(0.04, 'metric')).toBe('40 m');
    expect(formatDistance(0.95, 'metric')).toBe('950 m');
    // Decided on the rounded figure, so 996 m is not drawn as `1000 m`.
    expect(formatDistance(0.996, 'metric')).toBe('1.0 km');
    expect(formatDistance(0.004, 'imperial')).toBe('10 ft');
    expect(formatDistance(0.04, 'imperial')).toBe('130 ft');
    expect(formatDistance(0.8, 'imperial')).toBe('2620 ft');
    // Half a mile exactly is 2640 ft, which reads as the mile figure it rounds to.
    expect(formatDistance(0.5 * 1.609344, 'imperial')).toBe('0.5 mi');
  });

  it('writes a decimal comma in Czech, and the short figures the same', () => {
    setActiveLanguage('cs');
    try {
      expect(formatDistance(7.62, 'metric')).toBe('7,6 km');
      expect(formatDistance(0.04, 'metric')).toBe('40 m');
    } finally {
      setActiveLanguage('en');
    }
  });

  it('heads each group, and counts it while something is typed', () => {
    expect(formatPickerGroupTitle('dived', 'site', null, wording)).toBe('Dived here');
    expect(formatPickerGroupTitle('dived', 'site', 2, wording)).toBe('Dived here · 2');
    expect(formatPickerGroupTitle('dived', 'center', null, wording)).toBe('Dived with');
    expect(formatPickerGroupTitle('other', 'site', 3, wording)).toBe('Other sites · 3');
    expect(formatPickerGroupTitle('other', 'center', 1, wording)).toBe('Other centres · 1');
    expect(formatPickerGroupTitle('near', 'site', null, wording)).toBe('Near you · within 50 km');
    expect(formatPickerGroupTitle('near', 'site', null, { ...wording, system: 'imperial' })).toBe(
      'Near you · within 31 mi',
    );
    expect(formatPickerGroupTitle('nearSite', 'center', null, wording)).toBe('Near Vrak Teti');
  });

  // --- What the search page says of a place it found (#165) ---

  it('heads a search group with how many were found', () => {
    expect((['sites', 'dives', 'centres'] as const).map((group) => formatSearchGroupTitle(group, 38))).toEqual(['Sites · 38', 'Dives · 38', 'Centres · 38']);
  });

  const guest = { signedIn: false, userId: null };
  const reef = { country: 'EG', entry: ['shore'], salinity: null, waterBody: 'ocean', maxDepthM: 30, research: null, notice: null, status: 'active', rejectedAt: null, createdBy: null, dirty: false } as never;

  it('says of a dived place what the picker says, and of any other what its own list does', () => {
    const dived = { row: row({ dived: visited }), dived: true };
    const other = { row: row(), dived: false };
    expect(formatFoundSite(dived, reef, 4, 'metric', guest)).toBe('4 dives · last 18 May 2026');
    expect(formatFoundSite(other, reef, 0, 'metric', guest)).toBe('EG · Shore · Ocean · 30.0 m');
    expect(formatFoundSite(other, reef, 1, 'metric', guest)).toBe('EG · Shore · Ocean · 30.0 m · 1 dive');
    expect(formatFoundCenter(dived, reef, 4, 'metric', guest)).toBe('4 dives · 2 sites · last 18 May 2026');
    expect(formatFoundCenter(other, reef, 0, 'metric', guest)).toBe('EG');
  });

  it('says which other name found a place, dived or not', () => {
    expect(formatFoundSite({ row: row({ alsoCalled: 'Stone Gate' }), dived: false }, reef, 0, 'metric', guest)).toBe('also called Stone Gate · EG · Shore · Ocean · 30.0 m');
    expect(formatFoundSite({ row: row({ alsoCalled: 'Stone Gate', dived: visited }), dived: true }, reef, 0, 'metric', guest)).toBe(
      'also called Stone Gate · 4 dives · last 18 May 2026',
    );
  });

  it('trails a dived site with its deepest dive, and nothing else with anything', () => {
    expect(formatFoundFigure({ row: row({ dived: visited }), dived: true }, 'site', 'metric')).toBe('34.6 m');
    expect(formatFoundFigure({ row: row({ dived: visited }), dived: true }, 'center', 'metric')).toBeNull();
    expect(formatFoundFigure({ row: row(), dived: false }, 'site', 'metric')).toBeNull();
  });

  it('says what the diver has done at a dived row, the logbook’s way', () => {
    expect(formatPickerMeta(row({ dived: visited }), 'dived', 'site', wording)).toBe(
      `4 dives · last ${formatDiveDate('2026-05-18')}`,
    );
    expect(formatPickerMeta(row({ dived: visited }), 'dived', 'center', wording)).toBe(
      `4 dives · 2 sites · last ${formatDiveDate('2026-05-18')}`,
    );
  });

  it('a dived place of the diver\u2019s own says in review or only yours first, before the mark (#54)', () => {
    const last = `last ${formatDiveDate('2026-05-18')}`;
    expect(formatPickerMeta(row({ dived: visited, provenance: 'inReview' }), 'dived', 'site', wording)).toBe(
      `in review · 4 dives · ${last}`,
    );
    expect(formatPickerMeta(row({ dived: visited, provenance: 'onlyYours' }), 'dived', 'site', wording)).toBe(
      `only yours · 4 dives · ${last}`,
    );
    expect(formatPickerMeta(row({ dived: visited, provenance: 'onlyYours', mark: 'unclear' }), 'dived', 'site', wording)).toBe(
      `only yours · unconfirmed · 4 dives · ${last}`,
    );
    // Community and plain own public places say nothing, as before.
    expect(formatPickerMeta(row({ dived: visited, provenance: 'community' }), 'dived', 'site', wording)).toBe(
      `4 dives · ${last}`,
    );
    expect(formatPickerMeta(row({ dived: visited, provenance: 'yours' }), 'dived', 'site', wording)).toBe(
      `4 dives · ${last}`,
    );
    setActiveLanguage('cs');
    try {
      expect(formatPickerMeta(row({ dived: visited, provenance: 'inReview' }), 'dived', 'site', wording)).toMatch(
        /^v kontrole · /,
      );
    } finally {
      setActiveLanguage('en');
    }
  });

  it('says where any other row came from, in words, and its country when it has one', () => {
    expect(formatPickerMeta(row({ country: 'HR' }), 'other', 'site', wording)).toBe('community · HR');
    expect(formatPickerMeta(row({ provenance: 'yours', country: 'HR' }), 'other', 'site', wording)).toBe(
      'added by you · HR',
    );
    expect(formatPickerMeta(row({ provenance: 'yours' }), 'other', 'site', wording)).toBe('added by you');
    expect(formatPickerMeta(row({ provenance: 'phoneOnly' }), 'other', 'site', wording)).toBe(
      'on this phone only · not shared yet',
    );
  });

  it('says dived or where it came from near you, and where it came from near a site', () => {
    expect(formatPickerMeta(row({ dived: visited, distanceKm: 3 }), 'near', 'site', wording)).toBe('dived · 4 dives');
    expect(formatPickerMeta(row({ provenance: 'yours', distanceKm: 3 }), 'near', 'site', wording)).toBe(
      'added by you',
    );
    // The distance trails the row and the heading names the site, so the line says neither again.
    expect(formatPickerMeta(row({ distanceKm: 3.4 }), 'nearSite', 'center', wording)).toBe('community');
    expect(formatPickerMeta(row({ provenance: 'yours', distanceKm: 3.4 }), 'nearSite', 'center', wording)).toBe(
      'added by you',
    );
  });

  // #31: a row found by another name says so first, whatever its group would have said after it.
  it('says which other name a row was found by, ahead of whatever the group says', () => {
    const stone = { alsoCalled: 'Stone Gate' };
    expect(formatPickerMeta(row({ ...stone, country: 'HR' }), 'other', 'site', wording)).toBe(
      'also called Stone Gate · community · HR',
    );
    // A dived group with nothing to count has no line of its own; the other name stands alone.
    expect(formatPickerMeta(row({ ...stone, dived: null }), 'dived', 'site', wording)).toBe('also called Stone Gate');
    expect(formatPickerMeta(row({ ...stone, dived: visited }), 'dived', 'site', wording)).toBe(
      `also called Stone Gate · 4 dives · last ${formatDiveDate('2026-05-18')}`,
    );
    expect(formatPickerMeta(row({ ...stone, distanceKm: 3 }), 'near', 'site', wording)).toBe(
      'also called Stone Gate · community',
    );
    setActiveLanguage('cs');
    try {
      expect(formatPickerMeta(row({ ...stone, country: 'HR' }), 'other', 'site', wording)).toBe(
        'jiným názvem Stone Gate · komunitní · HR',
      );
    } finally {
      setActiveLanguage('en');
    }
  });

  // #93, strip 5: research's mark is one word where *community* / *added by you* sit — after
  // them on an undived row, and leading a dived row, which has neither. A grave says nothing here.
  it('says unconfirmed or diving prohibited on undived and dived rows alike', () => {
    const unclear = { mark: 'unclear' } as const;
    const banned = { mark: 'prohibited' } as const;
    expect(formatPickerMeta(row({ ...unclear, country: 'GB' }), 'other', 'site', wording)).toBe(
      'community · unconfirmed · GB',
    );
    expect(formatPickerMeta(row({ ...banned, provenance: 'yours', country: 'GB' }), 'other', 'site', wording)).toBe(
      'added by you · diving prohibited · GB',
    );
    expect(formatPickerMeta(row({ ...unclear, dived: visited }), 'dived', 'site', wording)).toBe(
      `unconfirmed · 4 dives · last ${formatDiveDate('2026-05-18')}`,
    );
    expect(formatPickerMeta(row({ ...banned, dived: null }), 'dived', 'site', wording)).toBe('diving prohibited');
    expect(formatPickerMeta(row({ ...unclear, distanceKm: 3 }), 'near', 'site', wording)).toBe('community · unconfirmed');
    expect(formatPickerMeta(row({ ...banned, dived: visited, distanceKm: 3 }), 'near', 'site', wording)).toBe(
      'diving prohibited · dived · 4 dives',
    );
    expect(formatPickerMeta(row({ ...unclear, alsoCalled: 'Berry Head Mewstone', country: 'GB' }), 'other', 'site', wording)).toBe(
      'also called Berry Head Mewstone · community · unconfirmed · GB',
    );
    const said = [
      formatPickerMeta(row({ country: 'GB' }), 'other', 'site', wording),
      formatPickerMeta(row({ dived: visited }), 'dived', 'site', wording),
    ].join(' ');
    expect(said).not.toContain('sensitive');
    expect(said).not.toContain('Grave');
    setActiveLanguage('cs');
    try {
      expect(formatPickerMeta(row({ ...unclear, country: 'GB' }), 'other', 'site', wording)).toBe(
        'komunitní · nepotvrzené · GB',
      );
      expect(formatPickerMeta(row({ ...banned, country: 'GB' }), 'other', 'site', wording)).toBe(
        'komunitní · potápění zakázáno · GB',
      );
    } finally {
      setActiveLanguage('en');
    }
  });

  it('prefixes a line with the other name, or lets the other name stand alone', () => {
    expect(withAlsoCalled('Stone Gate', 'HR · Shore')).toBe('also called Stone Gate · HR · Shore');
    expect(withAlsoCalled('Stone Gate', null)).toBe('also called Stone Gate');
    expect(withAlsoCalled(null, 'HR · Shore')).toBe('HR · Shore');
    expect(withAlsoCalled(null, null)).toBeNull();
  });

  // Deepest in the diver's units for a dived site, nothing for a centre (its heading says it),
  // a distance on either near list, and nothing on a row that is only a match.
  it('trails a dived site with its deepest dive and a near row with its distance', () => {
    expect(formatPickerFigure(row({ dived: visited }), 'dived', 'site', 'metric')).toBe('34.6 m');
    expect(formatPickerFigure(row({ dived: visited }), 'dived', 'site', 'imperial')).toBe('114 ft');
    expect(formatPickerFigure(row({ dived: visited }), 'dived', 'center', 'metric')).toBeNull();
    expect(formatPickerFigure(row({ dived: visited, distanceKm: 12.4 }), 'near', 'site', 'metric')).toBe('12 km');
    expect(formatPickerFigure(row({ distanceKm: 3.36 }), 'nearSite', 'center', 'metric')).toBe('3.4 km');
    expect(formatPickerFigure(row({ country: 'HR' }), 'other', 'site', 'metric')).toBeNull();
  });

  it('words the create row for a diver and for a guest', () => {
    expect(formatCreatePlaceMeta('site', true)).toBe('new site · details next');
    expect(formatCreatePlaceMeta('center', true)).toBe('new centre · details next');
    expect(formatCreatePlaceMeta('site', false)).toBe('new site · kept on this phone until you sign in');
    expect(formatCreatePlaceMeta('center', false)).toBe('new centre · kept on this phone until you sign in');
  });
});

describe('formatPlaceTokens', () => {
  it('reads each token as its word, in stored order, and keeps one this build does not know', () => {
    expect(formatPlaceTokens('services', ['nitrox', 'freediving'])).toBe('Nitrox · Freediving');
    expect(formatPlaceTokens('agencies', ['sdi_tdi', 'other'])).toBe('SDI/TDI · Other');
    expect(formatPlaceTokens('siteTypes', ['canyon', 'swim_through'])).toBe('Canyon · Swim-through');
    // A site's ways in (#31): the words a dive's entry reads, one owner for both.
    expect(formatPlaceTokens('entry', ['shore', 'boat', 'jetty'])).toBe('Shore · Boat · Jetty');
    expect(formatPlaceToken('entry', 'boat')).toBe(formatEntry('boat'));
  });
  it('skips what is not a string, and is null when nothing is left', () => {
    expect(formatPlaceTokens('siteTypes', [3, null, 'wall'])).toBe('Wall');
    expect(formatPlaceTokens('siteTypes', [])).toBeNull();
    expect(formatPlaceTokens('siteTypes', [3, null])).toBeNull();
  });
  // #69: a blank string passes a string check and is still not a word. It read as `''`, so
  // `Nitrox · ` ended on a separator and `['']` drew a labelled row with nothing in it.
  it('skips a blank token, which is not a word either', () => {
    expect(formatPlaceTokens('services', ['nitrox', '', '  '])).toBe('Nitrox');
    expect(formatPlaceTokens('services', [''])).toBeNull();
    expect(formatPlaceTokens('entry', ['  ', 'boat'])).toBe('Boat');
  });
  // PR #72's review, finding 2: a word with spaces around it is that word, known and translated,
  // not an unknown one read as ` nitrox`.
  it('reads a token stored with spaces around it as the word it is', () => {
    expect(formatPlaceTokens('services', [' nitrox', 'rental '])).toBe('Nitrox · Rental');
  });
  it('reads in Czech', () => {
    setActiveLanguage('cs');
    try {
      expect(formatPlaceTokens('services', ['boat', 'repair'])).toBe('Ponory z lodi · Servis');
      expect(formatPlaceTokens('siteTypes', ['swim_through'])).toBe('Průplav');
      expect(formatPlaceTokens('entry', ['shore', 'boat'])).toBe('Břeh · Loď');
    } finally {
      setActiveLanguage('en');
    }
  });
});

describe('formatSuitableFor', () => {
  it('names a level, capitalises one it does not know, and is null for none', () => {
    expect(formatSuitableFor('open_water')).toBe('Open Water');
    expect(formatSuitableFor('extreme' as never)).toBe('Extreme');
    expect(formatSuitableFor(null)).toBeNull();
  });
});

describe('formatWreck', () => {
  it('says the name and the year it sank, either alone, or nothing', () => {
    expect(formatWreck('Teti', 1930)).toBe('Teti · sunk 1930');
    expect(formatWreck('Teti', null)).toBe('Teti');
    expect(formatWreck(null, 1930)).toBe('sunk 1930');
    expect(formatWreck(null, null)).toBeNull();
  });
  it('reads in Czech, and never groups the year', () => {
    setActiveLanguage('cs');
    try {
      expect(formatWreck('Teti', 1930)).toBe('Teti · potopen roku 1930');
    } finally {
      setActiveLanguage('en');
    }
  });
});

describe('formatAltNames', () => {
  it('lists the names it can read, trimmed', () => {
    expect(formatAltNames(['Teti wreck', ' ', 4, 'Vrak Teti'])).toBe('Teti wreck · Vrak Teti');
    expect(formatAltNames([])).toBeNull();
    expect(formatAltNames([' ', null])).toBeNull();
  });
});

describe('countryName', () => {
  afterEach(() => {
    setActiveLanguage('en');
  });
  it('names a country in the active language', () => {
    expect(countryName('HR')).toBe('Croatia');
    expect(countryName('EG')).toBe('Egypt');
    setActiveLanguage('cs');
    expect(countryName('HR')).toBe('Chorvatsko');
    expect(countryName('EG')).toBe('Egypt');
  });
  it('reads a code with stray spaces or lower case', () => {
    expect(countryName(' hr ')).toBe('Croatia');
  });
  it('is null for no code, a blank one, or one that is not a country', () => {
    expect(countryName(null)).toBeNull();
    expect(countryName('')).toBeNull();
    expect(countryName('XX')).toBeNull();
  });
});

describe('formatFeature', () => {
  it('names a site type, Night and Training in English', () => {
    expect(formatFeature('blue_water')).toBe('Blue water');
    expect(formatFeature('night')).toBe('Night');
    expect(formatFeature('training')).toBe('Training');
  });

  it('names them in Czech', () => {
    setActiveLanguage('cs');
    try {
      expect(formatFeature('blue_water')).toBe('Modrá voda');
      expect(formatFeature('night')).toBe('Noc');
      expect(formatFeature('training')).toBe('Výcvik');
    } finally {
      setActiveLanguage('en');
    }
  });

  it('is null for a token this build does not know (store-and-flag: never drawn)', () => {
    expect(formatFeature('cavern')).toBeNull();
  });
});


// ---------------------------------------------------------------------------------------
// The site page's figures and words (#93)
// ---------------------------------------------------------------------------------------

describe('formatSiteRange', () => {
  it('reads a range of a site’s depth, visibility or water, the unit once after the pair', () => {
    expect(formatSiteRange(5, 30, 'depth', 'metric')).toBe('5–30 m');
    expect(formatSiteRange(10, 25, 'visibility', 'metric')).toBe('10–25 m');
    expect(formatSiteRange(23, 28, 'temperature', 'metric')).toBe('23–28 °C');
  });

  // A catalogue figure is no gauge reading: it keeps the decimal it has and is never padded to one.
  it('keeps a decimal the figure has, and adds none it lacks', () => {
    expect(formatSiteRange(null, 42, 'depth', 'metric')).toBe('42 m');
    expect(formatSiteRange(4.5, 27.4, 'depth', 'metric')).toBe('4.5–27.4 m');
  });

  it('reads one figure when only one end is known, or both read alike', () => {
    expect(formatSiteRange(5, null, 'depth', 'metric')).toBe('5 m');
    expect(formatSiteRange(null, 24, 'depth', 'metric')).toBe('24 m');
    expect(formatSiteRange(21.2, 21.4, 'temperature', 'metric')).toBe('21 °C');
  });

  it('is null when neither end is a figure it can show', () => {
    expect(formatSiteRange(null, null, 'depth', 'metric')).toBeNull();
    expect(formatSiteRange(Number.NaN, null, 'visibility', 'metric')).toBeNull();
    // A depth or a visibility below nothing is no reading; a water temperature below zero is.
    expect(formatSiteRange(-3, null, 'depth', 'metric')).toBeNull();
    expect(formatSiteRange(-1, 4, 'temperature', 'metric')).toBe('-1–4 °C');
  });

  it('puts the lower figure first whatever order the ends come in', () => {
    expect(formatSiteRange(30, 5, 'depth', 'metric')).toBe('5–30 m');
  });

  it('follows the diver’s units', () => {
    expect(formatSiteRange(5, 30, 'depth', 'imperial')).toBe('16–98 ft');
    expect(formatSiteRange(10, 25, 'visibility', 'imperial')).toBe('33–82 ft');
    expect(formatSiteRange(23, 28, 'temperature', 'imperial')).toBe('73–82 °F');
  });

  it('writes the language’s decimal separator', () => {
    setActiveLanguage('cs');
    try {
      expect(formatSiteRange(4.5, 27.4, 'depth', 'metric')).toBe('4,5–27,4 m');
    } finally {
      setActiveLanguage('en');
    }
  });
});

describe('formatVariants', () => {
  it('says a quantity’s spread from the lowest figure to the highest', () => {
    expect(formatVariants({ kind: 'spread', low: 10, high: 40 }, 'visibility', 'metric')).toBe('sources give 10–40 m');
    expect(formatVariants({ kind: 'spread', low: 23, high: 29 }, 'water', 'metric')).toBe('sources give 23–29 °C');
    expect(formatVariants({ kind: 'spread', low: 5, high: 35 }, 'siteDepth', 'metric')).toBe('sources give 5–35 m');
  });

  it('says a site depth’s two ends apart, an undisputed end as its one figure', () => {
    expect(formatVariants({ kind: 'ends', shallow: [5, 9], deep: [28, 35] }, 'siteDepth', 'metric')).toBe(
      'sources give 5–9 m … 28–35 m',
    );
    expect(formatVariants({ kind: 'ends', shallow: 5, deep: [28, 35] }, 'siteDepth', 'metric')).toBe(
      'sources give 5 m … 28–35 m',
    );
  });

  it('lists single values, a current in its words and a year as a year', () => {
    expect(formatVariants({ kind: 'list', values: ['mild', 'strong'] }, 'current', 'metric')).toBe(
      'sources give Mild, Strong',
    );
    expect(formatVariants({ kind: 'list', values: [1942, 1943] }, 'wreck', 'metric')).toBe('sources give 1942, 1943');
    expect(formatVariants({ kind: 'list', values: ['ocean', 'lake'] }, 'waterBody', 'metric')).toBe(
      'sources give Ocean, Lake',
    );
  });

  it('keeps a word it does not know as the word', () => {
    expect(formatVariants({ kind: 'list', values: ['tidal'] }, 'current', 'metric')).toBe('sources give Tidal');
  });

  it('converts and words it in Czech', () => {
    setActiveLanguage('cs');
    try {
      expect(formatVariants({ kind: 'ends', shallow: [5, 9], deep: [28, 35] }, 'siteDepth', 'imperial')).toBe(
        'zdroje uvádějí 16–30 ft … 92–115 ft',
      );
      expect(formatVariants({ kind: 'list', values: [1942, 1943] }, 'wreck', 'metric')).toBe('zdroje uvádějí 1942, 1943');
    } finally {
      setActiveLanguage('en');
    }
  });
});

describe('formatMonthsLabel', () => {
  it('names the months in the calendar’s order, each once', () => {
    expect(formatMonthsLabel([8, 6, 7, 6])).toBe('June, July, August');
  });

  it('skips what is not a month', () => {
    expect(formatMonthsLabel([0, 13, 4.5, 12])).toBe('December');
    expect(formatMonthsLabel([])).toBe('');
  });

  // Czech dates write the month as a numeral, so the strip has month names of its own to say.
  it('names the months in Czech, not as numerals', () => {
    setActiveLanguage('cs');
    try {
      expect(formatMonthsLabel([1, 6, 7, 12])).toBe('leden, červen, červenec, prosinec');
    } finally {
      setActiveLanguage('en');
    }
  });
});

describe('formatSiteCurrent', () => {
  it('names a current, and keeps an unknown word as the word', () => {
    expect(formatSiteCurrent('none')).toBe('None');
    expect(formatSiteCurrent('variable')).toBe('Variable');
    expect(formatSiteCurrent('tidal')).toBe('Tidal');
    setActiveLanguage('cs');
    try {
      expect(formatSiteCurrent('mild')).toBe('Slabý');
    } finally {
      setActiveLanguage('en');
    }
  });
});

describe('formatRegionLine', () => {
  afterEach(() => {
    setActiveLanguage('en');
  });

  it('names the country in the app’s language and the region as stored', () => {
    expect(formatRegionLine('ID', 'Bali')).toBe('Indonesia · Bali');
    setActiveLanguage('cs');
    expect(formatRegionLine('ID', 'Bali')).toBe('Indonésie · Bali');
  });

  it('says either alone, and nothing for neither', () => {
    expect(formatRegionLine('CZ', null)).toBe('Czechia');
    expect(formatRegionLine(null, 'Red Sea')).toBe('Red Sea');
    expect(formatRegionLine(null, null)).toBeNull();
    expect(formatRegionLine('  ', null)).toBeNull();
  });

  it('keeps a country it cannot name as it was stored', () => {
    expect(formatRegionLine('Czechia', null)).toBe('Czechia');
  });
});

describe('formatStampDate', () => {
  it('reads a calendar date as the app writes one', () => {
    expect(formatStampDate('2026-12-01')).toBe('1 Dec 2026');
  });

  it('reads a timestamp as the day it fell on', () => {
    expect(formatStampDate('2026-12-01T12:00:00.000Z')).toBe('1 Dec 2026');
  });

  it('hands back what it cannot read rather than inventing a date', () => {
    expect(formatStampDate('last winter')).toBe('last winter');
  });
});

describe('a source on the site page', () => {
  const source = { title: 'USAT Liberty', publisher: 'Wikipedia', url: 'https://en.wikipedia.org/wiki/USAT_Liberty', readAt: '2026-12-01' };

  it('is called by its title, its publisher under it with the day it was read', () => {
    expect(formatSourceTitle(source)).toBe('USAT Liberty');
    expect(formatSourceMeta(source)).toBe('Wikipedia · read 1 Dec 2026');
  });

  it('is called by its publisher when it has no title, which is then not said twice', () => {
    expect(formatSourceTitle({ ...source, title: null })).toBe('Wikipedia');
    expect(formatSourceMeta({ ...source, title: null })).toBe('read 1 Dec 2026');
  });

  it('is called by its address when it has neither', () => {
    expect(formatSourceTitle({ ...source, title: null, publisher: null })).toBe('en.wikipedia.org');
    expect(formatSourceTitle({ ...source, title: null, publisher: null, url: 'not a url' })).toBe('not a url');
    expect(formatSourceTitle({ title: null, publisher: null, url: null, readAt: null })).toBeNull();
  });

  it('has no meta line with nothing to say', () => {
    expect(formatSourceMeta({ title: 'X', publisher: null, url: null, readAt: null })).toBeNull();
  });

  it('says when it was read in Czech', () => {
    setActiveLanguage('cs');
    try {
      expect(formatSourceMeta(source)).toBe('Wikipedia · čteno 1. 12. 2026');
    } finally {
      setActiveLanguage('en');
    }
  });
});

describe('formatCreditLine', () => {
  afterEach(() => {
    setActiveLanguage('en');
  });

  it('says where the page’s words came from, and that the copy is the phone’s', () => {
    expect(formatCreditLine({ kind: 'researched', at: '2026-12-01T09:00:00Z', count: 7 })).toBe(
      'Researched 1 Dec 2026 from 7 sources. The texts are Ponor\'s own words.',
    );
    expect(formatCreditLine({ kind: 'researched', at: '2026-12-01', count: 1 })).toBe(
      'Researched 1 Dec 2026 from 1 source. The texts are Ponor\'s own words.',
    );
    expect(formatCreditLine({ kind: 'osm' })).toBe('Place data © OpenStreetMap contributors, ODbL.');
    expect(formatCreditLine({ kind: 'saved', at: '2026-12-04' })).toBe("Saved on this phone 4 Dec 2026 · couldn't be refreshed");
  });

  it('declines the count of sources through Czech’s forms', () => {
    setActiveLanguage('cs');
    const line = (count: number) => formatCreditLine({ kind: 'researched', at: '2026-12-01', count });
    expect(line(1)).toBe('Prozkoumáno 1. 12. 2026 · 1 zdroj. Texty jsou vlastními slovy Ponoru.');
    expect(line(3)).toBe('Prozkoumáno 1. 12. 2026 · 3 zdroje. Texty jsou vlastními slovy Ponoru.');
    expect(line(7)).toBe('Prozkoumáno 1. 12. 2026 · 7 zdrojů. Texty jsou vlastními slovy Ponoru.');
  });
});

// The words of the Stats screen (#4): the line under the title, the split time figure, a country
// row's muted part and the two sentences that say what a list leaves out.
describe('formatStatsLine', () => {
  it('joins the first dive and the days since the last with the middot', () => {
    expect(formatStatsLine('2019-06-14', 12)).toBe('since 14 Jun 2019 · last dive 12 days ago');
  });
  it('gives today and yesterday words', () => {
    expect(formatStatsLine('2019-06-14', 0)).toBe('since 14 Jun 2019 · last dive today');
    expect(formatStatsLine('2019-06-14', 1)).toBe('since 14 Jun 2019 · last dive yesterday');
  });
  it('keeps whichever half it has, and is null with neither', () => {
    expect(formatStatsLine(null, 3)).toBe('last dive 3 days ago');
    expect(formatStatsLine('2019-06-14', null)).toBe('since 14 Jun 2019');
    expect(formatStatsLine(null, null)).toBeNull();
  });
  it('counts days all the way up rather than switching to months', () => {
    expect(formatStatsLine(null, 412)).toBe('last dive 412 days ago');
  });
  // A negative span is refused rather than drawn: `currency` cannot produce one — it passes over
  // a dive dated ahead of today — and "last dive in 3 days ago" is worse than no half at all.
  it('refuses a span that has not happened, and anything unreadable', () => {
    for (const days of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(formatStatsLine('2019-06-14', days)).toBe('since 14 Jun 2019');
      expect(formatStatsLine(null, days)).toBeNull();
    }
  });
  it('reads in Czech', () => {
    setActiveLanguage('cs');
    try {
      expect(formatStatsLine('2019-06-14', 12)).toBe('od 14. 6. 2019 · poslední ponor před 12 dny');
    } finally {
      setActiveLanguage('en');
    }
  });
});

describe('formatTimeUnderwaterParts', () => {
  it('splits a career total into value and unit', () => {
    expect(formatTimeUnderwaterParts(5772)).toEqual([
      { value: '96', unit: 'h' },
      { value: '12', unit: 'min' },
    ]);
    expect(formatTimeUnderwaterParts(47)).toEqual([{ value: '47', unit: 'min' }]);
    expect(formatTimeUnderwaterParts(120)).toEqual([{ value: '2', unit: 'h' }]);
  });
  it('is null for nothing, a negative or NaN', () => {
    expect(formatTimeUnderwaterParts(null)).toBeNull();
    expect(formatTimeUnderwaterParts(-1)).toBeNull();
    expect(formatTimeUnderwaterParts(Number.NaN)).toBeNull();
  });
  it('joins back into exactly what formatTimeUnderwater says', () => {
    for (const minutes of [0, 1, 47, 59, 60, 61, 120, 1340, 5772]) {
      const parts = formatTimeUnderwaterParts(minutes) ?? [];
      expect(parts.map((p) => `${p.value} ${p.unit}`).join(' ')).toBe(formatTimeUnderwater(minutes));
    }
  });
});

describe('formatCountryRest', () => {
  const row = (dives: number, deepestM: number | null) => ({ code: 'CZ', dives, deepestM });
  it('says the noun and the deepest depth', () => {
    expect(formatCountryRest(row(68, 41.2), 'metric')).toBe('dives · deepest 41.2 m');
    expect(formatCountryRest(row(1, 41.2), 'metric')).toBe('dive · deepest 41.2 m');
  });
  it('drops the depth when none was recorded', () => {
    expect(formatCountryRest(row(68, null), 'metric')).toBe('dives');
  });
  it('declines the noun in Czech', () => {
    setActiveLanguage('cs');
    try {
      expect(formatCountryRest(row(3, 41.2), 'metric')).toBe('ponory · nejhlubší 41,2 m');
      expect(formatCountryRest(row(5, 41.2), 'metric')).toBe('ponorů · nejhlubší 41,2 m');
    } finally {
      setActiveLanguage('en');
    }
  });
});

describe('formatNoMaxDepth and formatNoCountry', () => {
  it('say what a list leaves out in English', () => {
    expect(formatNoMaxDepth(1)).toBe('1 dive records no max depth.');
    expect(formatNoMaxDepth(2)).toBe('2 dives record no max depth.');
    expect(formatNoCountry(1)).toBe(
      '1 dive has no country yet. Countries come from sites in the shared catalogue.',
    );
    expect(formatNoCountry(8)).toBe(
      '8 dives have no country yet. Countries come from sites in the shared catalogue.',
    );
  });
  it('decline in Czech', () => {
    setActiveLanguage('cs');
    try {
      expect(formatNoMaxDepth(1)).toBe('1 ponor nemá zapsanou max. hloubku.');
      expect(formatNoMaxDepth(3)).toBe('3 ponory nemají zapsanou max. hloubku.');
      expect(formatNoMaxDepth(5)).toBe('5 ponorů nemá zapsanou max. hloubku.');
      expect(formatNoCountry(1)).toBe('1 ponor zatím nemá zemi. Země pocházejí z lokalit ve sdíleném katalogu.');
      expect(formatNoCountry(3)).toBe('3 ponory zatím nemají zemi. Země pocházejí z lokalit ve sdíleném katalogu.');
      expect(formatNoCountry(5)).toBe('5 ponorů zatím nemá zemi. Země pocházejí z lokalit ve sdíleném katalogu.');
    } finally {
      setActiveLanguage('en');
    }
  });
});

describe('formatCreditLine for a place OpenStreetMap does not have (#236)', () => {
  // The licence is Submersion's in all three: Wikidata and the buoys came through its catalogue.
  it.each([
    ['submersion', 'Place data © Submersion contributors, ODbL.', 'Data o místě © přispěvatelé Submersion, ODbL.'],
    ['wikidata', 'Place data from Wikidata, through the Submersion catalogue, ODbL.', 'Data o místě z Wikidat, přes katalog Submersion, ODbL.'],
    [
      'fknms',
      'Place data from NOAA’s Florida Keys buoys, through the Submersion catalogue, ODbL.',
      'Data o místě z bójí NOAA na Florida Keys, přes katalog Submersion, ODbL.',
    ],
  ] as const)('names %s in both languages', (kind, english, czech) => {
    expect(formatCreditLine({ kind })).toBe(english);
    setActiveLanguage('cs');
    try {
      expect(formatCreditLine({ kind })).toBe(czech);
    } finally {
      setActiveLanguage('en');
    }
  });
});
