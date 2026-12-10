import { dive } from './diveFixture';
import { assignDiveNumbers } from './diveNumber';
import {
  averageDepth,
  countryRows,
  currency,
  depthBandCounts,
  diveYears,
  divesIn,
  firstDiveDate,
  logbookStats,
  rmvTrend,
  sitesVisited,
  type SiteCountry,
} from './logbookStats';
import { type Dive, type Tank } from './types';

/** A fixed "today" for the figures that skip a dive dated after it (#40). */
const TODAY = '2026-09-04';

/**
 * §3's three Stats figures, computed once for both callers — the summary line under the Dives
 * title (M1l) and M3's Stats screen. What these tests are about is the three ways this figure
 * set can be wrong while looking perfectly plausible: a dive left out of the count, a missing reading
 * treated as a zero, and a corrupt value poisoning the whole total.
 */

describe('logbookStats', () => {
  // **#40: every dive counts.** A dive written before diving is an ordinary dive, so the title
  // line counts it, adds its time and lets its depth stand as the deepest — even one dated after
  // today, which only the "where have you been / how recently" figures below skip.
  it('counts every dive in all three figures, one dated ahead included', () => {
    const stats = logbookStats([
      dive({ durationMin: 40, maxDepthM: 18, date: '2026-08-31' }),
      dive({ durationMin: 60, maxDepthM: 45, date: '2099-01-01' }),
    ]);
    expect(stats).toEqual({ dives: 2, minutes: 100, deepestM: 45 });
  });

  // A dive written before diving usually has no time and no depth yet: it is counted and adds
  // nothing to the two figures it has no reading for.
  it('counts a dive that records nothing without inventing a reading', () => {
    expect(logbookStats([dive({ date: '2099-01-01' })])).toEqual({ dives: 1, minutes: null, deepestM: null });
  });

  it('adds up the durations and takes the deepest depth', () => {
    expect(
      logbookStats([
        dive({ durationMin: 44, maxDepthM: 12.2 }),
        dive({ durationMin: 51, maxDepthM: 41.2 }),
        dive({ durationMin: 37, maxDepthM: 31.4 }),
      ]),
    ).toEqual({ dives: 3, minutes: 132, deepestM: 41.2 });
  });

  // Order must not decide the answer: this is called during render, on a list whose order is
  // `compareDiveOrder`'s and not this module's, and a maximum written as "the last one that was
  // bigger" would already be right — a maximum written as "the last one" would not.
  it('gives the same answer whatever order the dives arrive in', () => {
    const dives = [
      dive({ durationMin: 44, maxDepthM: 41.2 }),
      dive({ durationMin: 51, maxDepthM: 12.2 }),
      dive({ durationMin: 37, maxDepthM: 31.4 }),
    ];
    expect(logbookStats([...dives].reverse())).toEqual(logbookStats(dives));
  });

  // **Nothing recorded is not zero.** All of a dive's fields except its date are nullable (§6)
  // and §1 never asks a diver to fill one in, so a logbook of real dives with no durations
  // written down is ordinary. `0 h` under it would be a claim that they were instantaneous;
  // null is what lets the caller omit the figure instead.
  it('reports no total at all when nothing recorded one', () => {
    expect(logbookStats([dive({ maxDepthM: 18 }), dive({ maxDepthM: 22 })])).toEqual({
      dives: 2,
      minutes: null,
      deepestM: 22,
    });
    expect(logbookStats([dive({ durationMin: 40 }), dive({ durationMin: 35 })])).toEqual({
      dives: 2,
      minutes: 75,
      deepestM: null,
    });
  });

  // ...and the other side of that distinction: a dive that genuinely records a zero contributes
  // it, and the total is a real `0` rather than "nothing recorded". The app shows what was
  // written down.
  it('treats a recorded zero as a reading, not as an absence', () => {
    expect(logbookStats([dive({ durationMin: 0 })]).minutes).toBe(0);
  });

  it('has nothing to say about an empty logbook', () => {
    expect(logbookStats([])).toEqual({ dives: 0, minutes: null, deepestM: null });
  });

  it('reports one dive as one dive', () => {
    expect(logbookStats([dive({ durationMin: 47, maxDepthM: 18.4 })])).toEqual({
      dives: 1,
      minutes: 47,
      deepestM: 18.4,
    });
  });

  // **One corrupt value must not delete the figure for every other dive.** NaN propagates
  // through `+`, so a single unreadable duration in a hundred would make the whole total NaN
  // and blank a line that is otherwise perfectly true. The dive is still counted — it happened
  // — and only the reading it could not supply is skipped, which is the same "degrade the field,
  // never the dive" stance `composeDives` takes about a corrupt `dives_before`.
  it.each([
    ['NaN', NaN],
    ['Infinity', Infinity],
    ['negative', -30],
    ['a string', '40' as unknown as number],
  ])('ignores a %s duration without losing the rest of the total', (_label, bad) => {
    const stats = logbookStats([dive({ durationMin: 40 }), dive({ durationMin: bad })]);
    expect(stats.dives).toBe(2);
    expect(stats.minutes).toBe(40);
  });

  // Depth goes through `isDisplayableDepth` (format/display.ts) rather than a second
  // finite-and-not-negative check written here, so the deepest figure this reports is always a
  // depth the screen can actually draw. A negative is the case those two answers once differed
  // on, and the one a `Math.max` would have got wrong in the other direction as well.
  //
  // **Both orders, and a corrupt depth on its own.** A running maximum only ever compares
  // against what it already holds, so a bad value arriving SECOND is rejected by the
  // comparison whether or not the predicate is there — `NaN > 18.4` is false and so is
  // `-12 > 18.4`. Only the value arriving first, into an empty maximum, actually asks the
  // predicate anything. A one-order test here would have passed with the guard weakened to a
  // bare `typeof === 'number'`, which is the mutation that found this.
  it.each([
    ['NaN', NaN],
    ['Infinity', Infinity],
    ['negative', -12],
  ])('ignores a %s depth rather than reporting it as the deepest', (_label, bad) => {
    for (const dives of [
      [dive({ maxDepthM: 18.4 }), dive({ maxDepthM: bad })],
      [dive({ maxDepthM: bad }), dive({ maxDepthM: 18.4 })],
    ]) {
      const stats = logbookStats(dives);
      expect(stats.dives).toBe(2);
      expect(stats.deepestM).toBe(18.4);
    }
    // ...and alone, it leaves the figure with nothing behind it rather than becoming it.
    expect(logbookStats([dive({ maxDepthM: bad })]).deepestM).toBeNull();
  });

  // Called during render, so it may not throw on the shapes a bad join or a partially-hydrated
  // row can produce — `assignDiveNumbers` records the same three, for the same reason.
  it('survives what a corrupt read can hand it', () => {
    expect(logbookStats(null as unknown as [])).toEqual({ dives: 0, minutes: null, deepestM: null });
    const holed = [dive({ durationMin: 20 }), null, undefined] as unknown as ReturnType<typeof dive>[];
    expect(logbookStats(holed)).toEqual({ dives: 1, minutes: 20, deepestM: null });
  });
});

/**
 * A cylinder that produces an exact RMV, so a test can name the figure it expects instead of
 * asserting its own arithmetic back at itself.
 *
 * `rmv` (domain/derived.ts) is `litres / ata / minutes`, where litres is `usedBar × sizeL ×
 * cylinders`. With a 10 l single, an average depth of 10 m (2 ata) and a 50-minute dive, a used
 * pressure of `10 × R` bar gives exactly `R` l/min — so `gasDive(12)` really is a 12 l/min dive
 * and the means below are readable rather than derived.
 */
const gasDive = (litresPerMin: number, over: Partial<Dive> = {}): Dive => {
  const tank: Tank = {
    role: null, sizeBasis: null, material: null,
    configuration: 'single',
    sizeL: 10,
    workingBar: null,
    o2Pct: null,
    hePct: null,
    startBar: 200,
    endBar: 200 - litresPerMin * 10,
  };
  return dive({ avgDepthM: 10, durationMin: 50, tanks: [tank], ...over });
};

/** The two catalogue columns a country count reads (§6), and nothing else. */
const site = (id: string, country: string | null): SiteCountry => ({ id, country });

// #40: the test that ties the figures together — a dive dated after today is a dive in the title
// line and the numbering, and not yet a visit, a day since, or a breath of gas.
describe('a dive dated after today', () => {
  it('is numbered and counted in the title figures but not in days-since, sites or countries visited, or RMV', () => {
    const ahead = gasDive(30, {
      id: 'ahead',
      date: '2026-09-20',
      durationMin: 50,
      maxDepthM: 40,
      siteId: 'site-eg',
      siteName: 'Blue Hole',
    });
    const done = gasDive(10, {
      id: 'done',
      date: '2026-08-31',
      maxDepthM: 18,
      siteId: 'site-hr',
      siteName: 'Kotelna',
    });
    const logbook = [ahead, done];
    const catalogue = [site('site-hr', 'HR'), site('site-eg', 'EG')];

    expect(assignDiveNumbers(logbook, 0)).toEqual(
      new Map([
        ['done', 1],
        ['ahead', 2],
      ]),
    );
    expect(logbookStats(logbook)).toEqual({ dives: 2, minutes: 100, deepestM: 40 });

    expect(currency(logbook, TODAY)).toEqual({ lastDate: '2026-08-31', days: 4, refresher: false });
    expect(sitesVisited(logbook, TODAY)).toBe(1);
    expect(countryRows(logbook, catalogue, TODAY).rows).toHaveLength(1);
    expect(rmvTrend(logbook, TODAY)).toEqual({ recent: 10, recentValues: [10], previous: null });
  });
});

/**
 * §3's *"sites visited"*. Identity itself is `siteIdentityOf`'s and is pinned in
 * `siteIdentity.test.ts`; what is asserted here is that this figure reads it, applies the same
 * population rule as every other figure in this module, and counts a set rather than a list.
 */
describe('sitesVisited', () => {
  it('counts each place once however many dives are at it', () => {
    expect(
      sitesVisited(
        [dive({ siteName: 'Kotelna' }), dive({ siteName: 'Kotelna' }), dive({ siteName: 'Divoká Šárka' })],
        TODAY,
      ),
    ).toBe(2);
  });

  // The fold (§2.3) reaches this figure because it reads `siteIdentityOf` rather than the raw
  // snapshot. Without it a diver who typed `kotelna` once has been to one more place.
  it('reads two spellings of one name as one site', () => {
    expect(sitesVisited([dive({ siteName: 'Kotelna' }), dive({ siteName: 'kotelna' })], TODAY)).toBe(1);
  });

  // **The one figure on this screen that is a claim about the diver's life** rather than about
  // their arithmetic: a site you are going to dive next week is not a site visited. Seeded with
  // a dive dated ahead at a place no earlier dive names, so the date rule is what the number
  // depends on.
  it('leaves a dive dated after today out', () => {
    expect(
      sitesVisited(
        [
          dive({ date: '2026-08-31', siteName: 'Kotelna' }),
          dive({ date: '2026-09-05', siteName: 'Blue Hole' }),
        ],
        TODAY,
      ),
    ).toBe(1);
  });

  it('counts a dive dated today', () => {
    expect(sitesVisited([dive({ date: TODAY, siteName: 'Kotelna' })], TODAY)).toBe(1);
  });

  // A dive that names no place is nowhere, and — the half a sentinel key would get wrong —
  // several of them are not one place either.
  it('counts no site for dives that name none', () => {
    expect(sitesVisited([dive(), dive(), dive()], TODAY)).toBe(0);
    expect(sitesVisited([dive({ siteName: 'Kotelna' }), dive(), dive()], TODAY)).toBe(1);
  });

  it('has nothing to count in an empty logbook, and survives a corrupt read', () => {
    expect(sitesVisited([], TODAY)).toBe(0);
    expect(sitesVisited(null as unknown as [], TODAY)).toBe(0);
    expect(sitesVisited([dive({ siteName: 'Kotelna' }), null, undefined] as unknown as Dive[], TODAY)).toBe(1);
  });
});

/**
 * §3's *"countries visited"* — the figure whose honest answer is usually **none known**, and
 * whose whole risk is inventing one. Every test below is about the app declining to guess.
 */
describe('countryRows', () => {
  const sites = [site('site-hr', 'HR'), site('site-eg', 'EG'), site('site-hr2', 'HR')];

  it('counts each country once however many of its sites were dived', () => {
    expect(
      countryRows(
        [dive({ siteId: 'site-hr' }), dive({ siteId: 'site-hr2' }), dive({ siteId: 'site-eg' })],
        sites,
        TODAY,
      ).rows,
    ).toHaveLength(2);
  });

  // §2.3 stores ISO 3166-1 alpha-2, and a code is a code: `hr` and `HR` name one country. This
  // deliberately does NOT go through `foldForMatching`, which is the fold for names a diver
  // typed — see `countryRows`'s own docblock.
  it('reads one country code spelled two ways as one country', () => {
    expect(
      countryRows([dive({ siteId: 'a' }), dive({ siteId: 'b' })], [site('a', 'hr'), site('b', ' HR ')], TODAY).rows,
    ).toHaveLength(1);
  });

  // **The state this figure will be in for most divers** (§2.3: the country is derived from the
  // site's own pin and from nothing else, so a site created out of signal has `null` by design).
  // A site with no country is not a country; the screen turns the nought into a dash and says
  // where countries come from.
  it('learns no country from a site that does not know its own', () => {
    expect(countryRows([dive({ siteId: 'a' }), dive({ siteId: 'b' })], [site('a', null), site('b', '')], TODAY).rows).toHaveLength(0);
  });

  // A dive with only a name — every dive in a logbook that has never synced — reaches no
  // catalogue row, so it contributes nothing. Nothing here reads a site NAME or the dive's own
  // pin: a name is not a place on the earth, and `platform/geocode.ts` owns turning a pin into
  // a country (§4.1).
  it('infers nothing from a dive that names no catalogue site', () => {
    expect(countryRows([dive({ siteName: 'Kotelna' }), dive({ centerName: 'Nautica' })], sites, TODAY).rows).toHaveLength(0);
  });

  // A dive pointing at a site this device has not pulled yet is not an error and not a country:
  // the app simply does not know that site.
  it('counts nothing for a site the device does not hold', () => {
    expect(countryRows([dive({ siteId: 'site-unknown' })], sites, TODAY).rows).toHaveLength(0);
  });

  // #40 again, and here it would be the app claiming the diver has been to a country they have
  // only booked a trip to.
  it('leaves a dive dated after today out', () => {
    expect(
      countryRows(
        [dive({ date: '2026-08-31', siteId: 'site-hr' }), dive({ date: '2026-09-05', siteId: 'site-eg' })],
        sites,
        TODAY,
      ).rows,
    ).toHaveLength(1);
  });

  it('survives an empty or corrupt read of either side', () => {
    expect(countryRows([], sites, TODAY).rows).toHaveLength(0);
    expect(countryRows([dive({ siteId: 'site-hr' })], [], TODAY).rows).toHaveLength(0);
    expect(countryRows(null as unknown as [], sites, TODAY)).toEqual({ rows: [], unknown: 0 });
    expect(countryRows([dive({ siteId: 'site-hr' })], null as unknown as [], TODAY).rows).toHaveLength(0);
    expect(
      countryRows(
        [dive({ siteId: 'site-hr' }), null] as unknown as Dive[],
        [site('site-hr', 'HR'), null] as unknown as SiteCountry[],
        TODAY,
      ).rows,
    ).toHaveLength(1);
  });

  it('lists each country with its dives and deepest, and counts the dives it cannot place', () => {
    const cz = [site('site-hr', 'HR'), site('site-cz', 'CZ'), site('site-none', null)];
    expect(
      countryRows(
        [
          dive({ siteId: 'site-hr', maxDepthM: 30 }),
          dive({ siteId: 'site-hr', maxDepthM: 34.6 }),
          dive({ siteId: 'site-cz', maxDepthM: null }),
          dive({}),
          dive({ siteId: 'site-none' }),
          dive({ date: '2026-09-05', siteId: 'site-hr', maxDepthM: 90 }),
        ],
        cz,
        TODAY,
      ),
    ).toEqual({
      rows: [
        { code: 'HR', dives: 2, deepestM: 34.6 },
        { code: 'CZ', dives: 1, deepestM: null },
      ],
      unknown: 2,
    });
  });

  it('orders equal counts by code, whatever order the dives came in', () => {
    const three = [site('a', 'PL'), site('b', 'EG'), site('c', 'HR')];
    const rows = countryRows([dive({ siteId: 'a' }), dive({ siteId: 'b' }), dive({ siteId: 'c' })], three, TODAY).rows;
    expect(rows.map((r) => r.code)).toEqual(['EG', 'HR', 'PL']);
  });

  it('reports every dive as unknown when the catalogue is empty or corrupt', () => {
    expect(countryRows([dive({ siteId: 'x' })], null as unknown as [], TODAY)).toEqual({ rows: [], unknown: 1 });
  });
});

describe('diveYears', () => {
  it('lists each year once, newest first, a dive dated ahead included', () => {
    expect(diveYears([dive({ date: '2024-05-01' }), dive({ date: '2026-01-02' }), dive({ date: '2024-09-09' })])).toEqual([2026, 2024]);
    expect(diveYears([dive({ date: '2027-01-01' }), dive({ date: '2026-01-02' })])).toEqual([2027, 2026]);
  });

  it('ignores a date it cannot read and an entry that is not there', () => {
    expect(diveYears([dive({ date: '2026-02-30' }), null, dive({ date: '2025-03-01' })] as unknown as Dive[])).toEqual([2025]);
  });

  it('answers an empty list for nothing or a non-array', () => {
    expect(diveYears([])).toEqual([]);
    expect(diveYears(null as unknown as [])).toEqual([]);
  });
});

describe('divesIn', () => {
  const a = dive({ id: 'a', date: '2024-05-01' });
  const b = dive({ id: 'b', date: '2026-01-02' });
  const bad = dive({ id: 'bad', date: '2026-02-30' });

  it("keeps every dive for 'all', one with an unreadable date included", () => {
    expect(divesIn([a, b, bad, null] as unknown as Dive[], 'all')).toEqual([a, b, bad]);
  });

  it('keeps only the dives of that year', () => {
    expect(divesIn([a, b, bad], 2024)).toEqual([a]);
  });

  it('answers an empty list for a non-array', () => {
    expect(divesIn(null as unknown as Dive[], 2024)).toEqual([]);
  });
});

describe('averageDepth', () => {
  it('averages the depths that can be shown', () => {
    const dives = [10, 20, null, NaN, -3].map((avgDepthM) => dive({ avgDepthM }));
    expect(averageDepth(dives)).toBe(15);
  });

  it('is null when no dive has one', () => {
    expect(averageDepth([dive({ avgDepthM: null }), dive({ avgDepthM: NaN })])).toBeNull();
    expect(averageDepth([])).toBeNull();
    expect(averageDepth(null as unknown as [])).toBeNull();
  });
});

describe('depthBandCounts', () => {
  it('counts every dive into its band and the depthless ones apart', () => {
    const dives = [3, 6, 6.1, 25, 41, null].map((maxDepthM) => dive({ maxDepthM }));
    expect(depthBandCounts(dives)).toEqual({ counts: { 1: 2, 2: 1, 3: 0, 4: 1, 5: 0, 6: 1 }, unknown: 1 });
  });

  it('counts a dive dated ahead', () => {
    expect(depthBandCounts([dive({ date: '2027-01-01', maxDepthM: 3 })]).counts[1]).toBe(1);
  });

  it('has all six bands for nothing at all', () => {
    expect(depthBandCounts(null as unknown as [])).toEqual({ counts: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 }, unknown: 0 });
  });
});

describe('firstDiveDate', () => {
  it('is the earliest readable date of any dive', () => {
    expect(firstDiveDate([dive({ date: '2025-03-01' }), dive({ date: '2019-06-14' }), dive({ date: 'bad' })])).toBe('2019-06-14');
  });

  it('is null when none is readable', () => {
    expect(firstDiveDate([dive({ date: 'bad' })])).toBeNull();
    expect(firstDiveDate(null as unknown as [])).toBeNull();
  });
});

/**
 * §3's *"RMV trend"*, read as §3's own *"counters first"*: a recent mean and the mean before it.
 * The three ways this goes wrong quietly are a dive that has not happened in the window, a dive with no gas
 * counted as a zero, and — the one no other figure in this module can have — the answer
 * depending on the order the caller happened to hand the dives in.
 */
describe('rmvTrend', () => {
  /** Ten dives, oldest first, breathing 20 l/min for five dives and then 10. */
  const improving = [20, 20, 20, 20, 20, 10, 10, 10, 10, 10].map((value, index) =>
    gasDive(value, { date: `2026-08-${String(index + 1).padStart(2, '0')}` }),
  );

  it('averages the recent window and the window before it', () => {
    expect(rmvTrend(improving, TODAY)).toEqual({ recent: 10, recentValues: [10, 10, 10, 10, 10], previous: 20 });
  });

  // **The window's own dives, oldest first** (M3d). The figure is a mean and a mean survives a
  // reversed array; the sparkline drawn from these values does not, so the direction is part of
  // the answer rather than a detail of the slice. Five distinct values, because `improving`'s
  // recent window is five identical ones and would read the same drawn backwards — which is
  // exactly the assertion that would pass while the row showed a diver their trip in reverse.
  it('hands back the dives that mean is over, oldest first', () => {
    const trip = [18, 17, 15, 14, 12].map((value, index) =>
      gasDive(value, { date: `2026-08-${String(index + 1).padStart(2, '0')}` }),
    );
    expect(rmvTrend([...trip].reverse(), TODAY)?.recentValues).toEqual([18, 17, 15, 14, 12]);
  });

  // **The guard the rest of this block rests on.** Every other figure in this module is
  // order-independent and says so; a trend cannot be, so it sorts by `compareDiveOrder` itself
  // rather than trusting the array. `useDives` hands back newest-first today and `MapScreen`
  // hands one site's dives, so a function reading the ends of the array would report the trend
  // backwards on one caller and correctly on the other.
  it('gives the same answer whatever order the dives arrive in', () => {
    const answer = rmvTrend(improving, TODAY);
    expect(rmvTrend([...improving].reverse(), TODAY)).toEqual(answer);
    expect(rmvTrend([improving[3]!, improving[9]!, improving[0]!, ...improving.slice(4, 9), improving[1]!, improving[2]!], TODAY)).toEqual(
      answer,
    );
  });

  // The window is five, and a longer history does not widen it — otherwise "recent" would drift
  // toward "ever" as a logbook grows, and the caption under the figure would be false.
  it('never averages more than the window, however long the logbook', () => {
    const many = Array.from({ length: 30 }, (_, index) =>
      gasDive(index < 25 ? 20 : 10, { date: `2026-08-${String(index + 1).padStart(2, '0')}` }),
    );
    expect(rmvTrend(many, TODAY)).toEqual({ recent: 10, recentValues: [10, 10, 10, 10, 10], previous: 20 });
  });

  // **A dive with no gas recorded is skipped, never counted as zero** — RMV needs an average
  // depth, a duration and a cylinder size together and §1 asks for none of them, so most dives
  // have none. A zero in the mean would report a breathing rate no diver has ever had, in the
  // unsafe direction for gas planning.
  it('skips dives with no RMV rather than averaging a zero into the figure', () => {
    const dives = [
      gasDive(10, { date: '2026-08-01' }),
      dive({ date: '2026-08-02' }),
      dive({ date: '2026-08-03', durationMin: 40, maxDepthM: 18 }),
    ];
    expect(rmvTrend(dives, TODAY)).toEqual({ recent: 10, recentValues: [10], previous: null });
  });

  // No earlier window means no trend — a direction stated from one figure is a direction made
  // up. The caller draws the recent figure and nothing beside it.
  it('reports no previous window when nothing precedes the recent one', () => {
    expect(rmvTrend([gasDive(14, { date: '2026-08-01' })], TODAY)).toEqual({
      recent: 14,
      recentValues: [14],
      previous: null,
    });
  });

  // #40, on the figure where a dive written before diving can carry a full cylinder spec: a
  // trend is about gas the diver has breathed, so a dive dated after today is not in the window.
  it('leaves a dive dated after today out', () => {
    expect(
      rmvTrend([gasDive(10, { date: '2026-08-01' }), gasDive(20, { date: '2026-09-05' })], TODAY),
    ).toEqual({ recent: 10, recentValues: [10], previous: null });
  });

  it('has nothing to say about a logbook with no gas in it, and survives a corrupt read', () => {
    expect(rmvTrend([], TODAY)).toBeNull();
    expect(rmvTrend([dive(), dive({ durationMin: 40 })], TODAY)).toBeNull();
    expect(rmvTrend(null as unknown as [], TODAY)).toBeNull();
    expect(rmvTrend([gasDive(12), null, undefined] as unknown as Dive[], TODAY)).toEqual({
      recent: 12,
      recentValues: [12],
      previous: null,
    });
  });
});

/**
 * §3's *currency* — *"days since your last dive, refresher nudge after 6 months"*. The failure
 * this block exists for is the one the brief names: a dive written for next week's trip answering "when
 * did you last dive", which is the difference between "you dived yesterday" and "you have a
 * dive booked".
 */
describe('currency', () => {
  const today = '2026-09-04';

  it('counts the days since the most recent logged dive', () => {
    const since = currency([dive({ date: '2026-08-25' }), dive({ date: '2026-08-31' })], today);
    expect(since).toEqual({ lastDate: '2026-08-31', days: 4, refresher: false });
  });

  it('calls a dive logged today nought days ago', () => {
    expect(currency([dive({ date: today })], today)?.days).toBe(0);
  });

  // **The figure a dive written before diving matters most on** (#40). One dated after today over
  // a dive from last winter would tell a diver they are current when they have not been wet in
  // months — which is exactly the reading a refresher nudge exists to prevent.
  it('answers from the last dive that happened, not from the next one booked', () => {
    const since = currency([dive({ date: '2026-09-10' }), dive({ date: '2026-01-15' })], today);
    expect(since?.lastDate).toBe('2026-01-15');
    expect(since?.days).toBe(232);
  });

  // §10's own ruling for carry-over, applied to the question it was written about: a dive that
  // has not happened yet is not recent. A dive dated ahead of today is a typo or a dive written
  // before diving, and either way it cannot say how long since the diver was in the water — so
  // it is passed over rather than producing a negative count.
  it('ignores a dive dated ahead of today', () => {
    const since = currency([dive({ date: '2026-09-20' }), dive({ date: '2026-08-31' })], today);
    expect(since).toEqual({ lastDate: '2026-08-31', days: 4, refresher: false });
  });

  // The boundary, both sides of it, because "after 6 months" is a threshold and an off-by-one
  // here is a nudge that fires a day early for ever or never fires at all.
  it.each([
    [179, false],
    [180, true],
    [400, true],
  ])('sets the refresher nudge at %i days to %s', (days, expected) => {
    // 4 September 2026 minus `days`, computed rather than typed so the two never disagree.
    const last = new Date(Date.UTC(2026, 8, 4) - days * 86_400_000).toISOString().slice(0, 10);
    expect(currency([dive({ date: last })], today)).toEqual({ lastDate: last, days, refresher: true === expected });
  });

  // A logbook of dives all dated ahead has been used and still has no currency to report.
  it('has no answer for a logbook holding nothing that has happened', () => {
    expect(currency([], today)).toBeNull();
    expect(currency([dive({ date: '2026-09-20' })], today)).toBeNull();
  });

  // A date this build cannot read is skipped rather than guessed at — `'2026-02-30'` is the one
  // that matters, since `Date.parse` accepts it two days late.
  it('passes over a date it cannot read rather than counting from it', () => {
    expect(currency([dive({ date: '2026-02-30' }), dive({ date: '2026-08-31' })], today)?.lastDate).toBe('2026-08-31');
    expect(currency([dive({ date: 'someday' })], today)).toBeNull();
    expect(currency([dive({ date: '2026-08-31' })], 'not a date')).toBeNull();
  });

  it('survives a corrupt read', () => {
    expect(currency(null as unknown as [], today)).toBeNull();
    expect(currency([dive({ date: '2026-08-31' }), null, undefined] as unknown as Dive[], today)?.days).toBe(4);
  });
});
