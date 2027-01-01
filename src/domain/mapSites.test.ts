import { dive } from './diveFixture';
import {
  groupDivesByPlace,
  pointOf,
  refitRegion,
  regionContains,
  regionFor,
  settledRegion,
  sitesWithoutYourMark,
  withPoints,
  waterTempRange,
  type MapPoint,
  type MapRegion,
} from './mapSites';
import { type DiveSite } from './types';

/**
 * **The half of the Map tab a test can actually settle.**
 *
 * `react-native-maps` is mocked under Jest, so nothing about the drawn map is checkable here or
 * in `DiveMap.test.tsx` — see that file and `components/DiveMap.tsx` for the exact split. What
 * IS checkable is every rule the screen applies before the map is handed anything, and that is
 * all of it: which dives are on the map, which of them share a mark, where that mark goes, what
 * the badge counts, and what rectangle frames the lot. Those are this module.
 */

/** A catalogue row with only the fields these tests read. `dive_sites` is nullable almost
 * everywhere (§6), so the base is the shape most likely to break a caller. */
let siteSeq = 0;
const site = (over: Partial<DiveSite> = {}): DiveSite => ({
  id: `site-${String(siteSeq++).padStart(4, '0')}`,
  name: null,
  country: null,
  latitude: null,
  longitude: null,
  salinity: null,
  waterBody: null,
  entry: [],
  maxDepthM: null,
  siteTypes: [],
  suitableFor: null,
  altNames: [],
  description: null,
  wreckName: null,
  wreckSunkYear: null,
  regionId: null,
  minDepthM: null,
  research: null,
  notice: null,
  source: null,
  pictures: [],
  rejectedAt: null,
  rejectionNote: null,
  altitudeM: null,
  createdBy: null,
  status: 'active',
  mergedInto: null,
  createdAt: '2026-08-16T00:00:00.000Z',
  updatedAt: '2026-08-16T00:00:00.000Z',
  deletedAt: null,
  dirty: false,
  ...over,
});

describe('pointOf', () => {
  it('reads a pair the device stored', () => {
    expect(pointOf({ latitude: 43.5081, longitude: 16.4402 })).toEqual({
      latitude: 43.5081,
      longitude: 16.4402,
    });
    // Null Island is a legal fix and this module has no business calling it implausible — see
    // the function's own docblock.
    expect(pointOf({ latitude: 0, longitude: 0 })).toEqual({ latitude: 0, longitude: 0 });
  });

  // Half a point is not a point, which is the same rule `formatCoordinates` (format/display.ts)
  // already applies to the same pair one screen over.
  it.each([
    ['no latitude', { latitude: null, longitude: 16.44 }],
    ['no longitude', { latitude: 43.5, longitude: null }],
    ['neither', { latitude: null, longitude: null }],
  ])('refuses %s', (_label, source) => {
    expect(pointOf(source)).toBeNull();
  });

  // §1's write boundary stores what it is handed and §7 applies rows this build never composed,
  // so an off-the-earth value can arrive. Handed to a map it drags the whole region with it.
  it.each([
    ['a latitude past the pole', { latitude: 91, longitude: 0 }],
    ['a latitude past the south pole', { latitude: -90.5, longitude: 0 }],
    ['a longitude past the antimeridian', { latitude: 0, longitude: 181 }],
    ['NaN', { latitude: Number.NaN, longitude: 0 }],
    ['Infinity', { latitude: 0, longitude: Number.POSITIVE_INFINITY }],
  ])('refuses %s', (_label, source) => {
    expect(pointOf(source)).toBeNull();
  });

  // The poles and the antimeridian themselves are real places, so the bound is inclusive.
  it('keeps the extremes, which are places rather than errors', () => {
    expect(pointOf({ latitude: 90, longitude: 180 })).toEqual({ latitude: 90, longitude: 180 });
    expect(pointOf({ latitude: -90, longitude: -180 })).toEqual({ latitude: -90, longitude: -180 });
  });
});

describe('groupDivesByPlace', () => {
  // Since #39 a mark stands on its site's own position, so every place here is a catalogue row
  // with one. `at` is where these sites are unless a test says otherwise.
  const at = { latitude: 43.5, longitude: 16.4 };
  const s1 = site({ id: 's1', name: 'Blue Hole', ...at });

  // §3's clustering, in its ordinary case: three dives at one site are one mark badged 3.
  it('puts every dive sharing a site id under one mark', () => {
    const places = groupDivesByPlace(
      [
        dive({ siteId: 's1', siteName: 'Blue Hole' }),
        dive({ siteId: 's1', siteName: 'Blue Hole' }),
        dive({ siteId: 's1', siteName: 'Blue Hole' }),
      ],
      [s1],
    );
    expect(places).toHaveLength(1);
    expect(places[0]?.key).toBe('site:s1');
    expect(places[0]?.dives).toHaveLength(3);
    expect(places[0]?.label).toBe('Blue Hole');
  });

  // **#39's own case**: a site dived ten times with no phone fix had no mark of the diver's at
  // all, because a mark stood on a dive's own pin. It stands on the site's position now, and no
  // dive carries one.
  it('draws a dived site at the site’s own position', () => {
    const places = groupDivesByPlace([dive({ siteId: 's1', siteName: 'Blue Hole' })], [s1]);
    expect(places).toHaveLength(1);
    expect(places[0]?.point).toEqual(at);
  });

  // ...and a dive with no site at all is not on the map: a dive's place is its site (#39). Until
  // then it stood alone as an *Unnamed site* mark at its own pin — the only mark with no name.
  it('draws no mark for a dive with no site', () => {
    expect(groupDivesByPlace([dive(), dive({ centerName: 'Dive Centre Split' })], [s1])).toEqual([]);
  });

  // A site this device holds no row for, or whose row has no position a map can draw, has
  // nowhere to stand. Not an error: a new site needs nothing but a name (§5), and the screen
  // counts the dives on the map against the logbook.
  it.each([
    ['a site this device holds no row for', [] as DiveSite[]],
    ['a site with no position', [site({ id: 's1', name: 'Blue Hole' })]],
    ['a site with half a position', [site({ id: 's1', name: 'Blue Hole', latitude: 43.5 })]],
    ['a site off the globe', [site({ id: 's1', name: 'Blue Hole', latitude: 91, longitude: 16.4 })]],
  ])('draws no mark for %s', (_case, sites) => {
    expect(groupDivesByPlace([dive({ siteId: 's1', siteName: 'Blue Hole' })], sites)).toEqual([]);
  });

  // A site renamed by an admin (§5) leaves old dives holding the name they were logged with, so
  // the snapshots disagree while the id does not. One rock, one mark — called by the first dive's
  // own recorded spelling, the order the caller handed in (newest first on a real screen).
  it('keeps dives together under one site id even when their name snapshots differ', () => {
    const places = groupDivesByPlace(
      [dive({ siteId: 's1', siteName: 'Blue Hole (north)' }), dive({ siteId: 's1', siteName: 'Blue Hole' })],
      [s1],
    );
    expect(places).toHaveLength(1);
    expect(places[0]?.dives).toHaveLength(2);
    expect(places[0]?.label).toBe('Blue Hole (north)');
  });

  /**
   * **A name is never matched against the catalogue** — a dive that names its site by hand and
   * never published it has no row, so it is not on the map, even beside a row of the same name.
   * Folding names here would put a Croatian `Blue Hole` dive on Egypt's rock
   * (`catalogueSiteIdentity`, domain/siteIdentity.ts). Until #39 such dives grouped by their folded
   * name at their own pin.
   */
  it('never puts a dive on a catalogue site by its name alone', () => {
    expect(groupDivesByPlace([dive({ siteName: 'Blue Hole' }), dive({ siteName: 'blue hole' })], [s1])).toEqual([]);
  });

  // **A centre is a shop, not a place you dived** — the one axis on which this differs from
  // `tripKeyOf` (domain/trips.ts), which groups a trip centre-first. Two dives at two sites through
  // one shop are two marks at their two sites.
  it('never groups by dive centre, however tempting the shared name looks', () => {
    const s2 = site({ id: 's2', name: 'Kamena vrata', latitude: 43.9, longitude: 15.2 });
    const places = groupDivesByPlace(
      [
        dive({ siteId: 's1', siteName: 'Blue Hole', centerName: 'Dive Centre Split' }),
        dive({ siteId: 's2', siteName: 'Kamena vrata', centerName: 'Dive Centre Split' }),
      ],
      [s1, s2],
    );
    expect(places.map((place) => place.key)).toEqual(['site:s1', 'site:s2']);
  });

  // #40: a dive written before diving is an ordinary dive, so it is on the map, in the badge and
  // in the sheet — the badge and `logbookStats`' count describe the same dives.
  it('puts a dive dated ahead on the map, badge and sheet alike', () => {
    const places = groupDivesByPlace(
      [
        dive({ date: '2099-01-01', siteId: 's1', siteName: 'Blue Hole' }),
        dive({ siteId: 's1', siteName: 'Blue Hole' }),
      ],
      [s1],
    );
    expect(places[0]?.dives).toHaveLength(2);
  });

  // ...and a site whose ONLY dive is one written before diving is a place of the diver's.
  it('draws a mark for a site holding nothing but a dive dated ahead', () => {
    const places = groupDivesByPlace([dive({ date: '2099-01-01', siteId: 's1', siteName: 'Blue Hole' })], [s1]);
    expect(places.map((place) => place.key)).toEqual(['site:s1']);
  });

  // The order the caller hands in is the order back out — groups by their first dive, and each
  // group's dives as handed. Pinned so a "tidy" sort inside the grouping shows up.
  it('keeps the order it was handed, for the groups and for the dives in each', () => {
    const s2 = site({ id: 's2', name: 'Kamena vrata', latitude: 43.9, longitude: 15.2 });
    const a = dive({ siteId: 's2' });
    const b = dive({ siteId: 's1' });
    const c = dive({ siteId: 's2' });
    const places = groupDivesByPlace([a, b, c], [s1, s2]);
    expect(places.map((place) => place.key)).toEqual(['site:s2', 'site:s1']);
    expect(places[0]?.dives).toEqual([a, c]);
  });

  it('has nothing to say about an empty logbook or an empty catalogue', () => {
    expect(groupDivesByPlace([], [s1])).toEqual([]);
    expect(groupDivesByPlace([dive({ siteId: 's1' })], [])).toEqual([]);
  });
});

describe('withPoints', () => {
  it('keeps the catalogue rows that carry a position', () => {
    const placed = site({ name: 'Blue Hole', latitude: 43.5, longitude: 16.4 });
    expect(withPoints([placed, site({ name: 'Nowhere' })])).toEqual([
      { row: placed, point: { latitude: 43.5, longitude: 16.4 } },
    ]);
  });

  // The state of the catalogue today: `dive_sites` reaches the device only through a pull and
  // nothing creates a site yet, so this is the branch the community layer's empty screen is for.
  it('answers an empty layer for a catalogue that has none', () => {
    expect(withPoints([])).toEqual([]);
    expect(withPoints([site(), site()])).toEqual([]);
  });

  // **The centres half, and it is the same function on purpose** (M3c). `dive_sites` and
  // `dive_centers` are one shape under two names (§5 covers them in one sentence), so "can this
  // row be drawn" has one answer — a `centersWithPoints` beside this would be six identical
  // lines rather than a deliberate near-duplicate. The row comes back untouched, which is what
  // lets the Map label a centre by its own rule.
  it('answers the same question about a centre, and hands the row back unchanged', () => {
    const shop = { id: 'c1', name: 'Ponorka', latitude: 43.5, longitude: 16.4 };
    expect(withPoints([shop, { id: 'c2', name: 'Aqua', latitude: null, longitude: null }])).toEqual([
      { row: shop, point: { latitude: 43.5, longitude: 16.4 } },
    ]);
  });
});

/**
 * **The rule that stops one place being drawn twice** (M3e), now that §3's layers are a filter
 * and the diver's dives and the community catalogue are on the map together.
 *
 * The case it exists for is not "two marks near each other": since #39 the diver's mark for a
 * site stands on **exactly** the site's own position, so its community dot would sit under it and
 * one mark would simply cover the other.
 */
describe('sitesWithoutYourMark', () => {
  const placed = (row: DiveSite) => ({ row, point: { latitude: 43.5, longitude: 16.4 } });
  const at = (row: DiveSite, over: Parameters<typeof dive>[0] = {}) =>
    dive({ siteId: row.id, siteName: row.name, ...over });

  // **#39's third case**: a dived site is not drawn twice with the community layer on — the dot
  // goes, and the diver's own mark stands on the very same point.
  it('drops a catalogue site the diver has a mark on already', () => {
    const row = site({ id: 's1', name: 'Kotelna', latitude: 43.5, longitude: 16.4 });
    const places = groupDivesByPlace([at(row)], [row]);
    expect(sitesWithoutYourMark(withPoints([row]), places)).toEqual([]);
    expect(places.map((place) => place.point)).toEqual([{ latitude: 43.5, longitude: 16.4 }]);
  });

  // The other half, and it is what makes the first one a rule rather than a filter that empties
  // the catalogue: a row nobody has dived keeps its dot.
  it('keeps a catalogue site the diver has never dived', () => {
    const dived = site({ id: 's1', name: 'Kotelna', latitude: 43.5, longitude: 16.4 });
    const unknown = site({ id: 's2', name: 'Vis', latitude: 43.06, longitude: 16.18 });
    const kept = sitesWithoutYourMark([placed(dived), placed(unknown)], groupDivesByPlace([at(dived)], [dived, unknown]));
    expect(kept.map(({ row }) => row.id)).toEqual(['s2']);
  });

  // Nothing of the diver's own on the map — the filter is off, or no dived site has a position —
  // leaves the catalogue exactly as it arrived.
  it('drops nothing when there are no places to absorb into', () => {
    const rows = [placed(site({ id: 's1' })), placed(site({ id: 's2' }))];
    expect(sitesWithoutYourMark(rows, [])).toEqual(rows);
  });

  /**
   * **By identity, and only by the id tier** — a place keyed by a hand-typed NAME never absorbs
   * a catalogue row, however that row is spelled.
   *
   * This is the decision `catalogueSiteIdentity` (domain/siteIdentity.ts) records, and the cost
   * runs the other way from the usual one: folding names here would let one diver's `Blue Hole`
   * take Egypt's, Malta's and Croatia's rows off the map at once. Two marks a few metres apart
   * is the honest answer, and it is the same trade-off `siteIdentity.ts` already accepts for
   * Stats' "sites visited".
   */
  it('never absorbs a row on the strength of its name', () => {
    const row = site({ id: 's1', name: 'Kotelna', latitude: 43.5, longitude: 16.4 });
    const typed = dive({ siteName: 'Kotelna' });
    expect(sitesWithoutYourMark([placed(row)], groupDivesByPlace([typed], [row]))).toEqual([placed(row)]);
  });

  // A dive that names no place has no mark at all, and a catalogue row must not vanish because a
  // dive id happened to equal a site id.
  it('never absorbs a row into a dive that names no place', () => {
    const row = site({ id: 'd1', latitude: 43.5, longitude: 16.4 });
    const nameless = dive({ id: 'd1' });
    expect(sitesWithoutYourMark([placed(row)], groupDivesByPlace([nameless], [row]))).toEqual([placed(row)]);
  });

  /**
   * **A row this build cannot identify keeps its mark**, which is the `identity === null` half of
   * the condition and was measured to be load-bearing rather than assumed: without this test,
   * flipping that half to drop such a row left every other assertion here green.
   *
   * The direction is the point. An unidentifiable row is not "already drawn" — it is a row with
   * nothing to compare — so absorbing it would take a mark off the map on the strength of a
   * missing id, which is the one failure a map may not have. This module's standing stance
   * (`groupDivesByPlace`, `withPoints`, and `siteIdentityOf` next door) is that a corrupt row
   * costs its own column's opinion and never the gesture.
   */
  it('keeps a catalogue row it cannot identify at all', () => {
    const nameless = { ...site({ name: 'Vis' }), id: '' };
    const dived = site({ id: 's1', name: 'Kotelna', latitude: 43.5, longitude: 16.4 });
    const kept = sitesWithoutYourMark(
      [placed(nameless), placed(dived)],
      groupDivesByPlace([at(dived)], [dived]),
    );
    expect(kept.map(({ row }) => row.id)).toEqual(['']);
  });

  // Order is the catalogue's own, unchanged — the marks are drawn in it and `regionFor` frames
  // them in it, so a filter that reordered would move the map for no reason.
  it('hands back what is left in the order it was given', () => {
    const rows = [placed(site({ id: 'a' })), placed(site({ id: 'b' })), placed(site({ id: 'c' }))];
    expect(sitesWithoutYourMark(rows, []).map(({ row }) => row.id)).toEqual(['a', 'b', 'c']);
  });
});

describe('waterTempRange', () => {
  it('reports the coldest and the warmest water recorded', () => {
    expect(
      waterTempRange([dive({ waterTempC: 21 }), dive({ waterTempC: 9 }), dive({ waterTempC: 24 })]),
    ).toEqual({ coldestC: 9, warmestC: 24 });
  });

  it('reports one reading as a range of itself, so a caller needs no second shape', () => {
    expect(waterTempRange([dive({ waterTempC: 18 }), dive()])).toEqual({ coldestC: 18, warmestC: 18 });
  });

  // Sea water freezes below zero, and `formatTemperature` prints the sign for exactly this.
  it('keeps sub-zero water', () => {
    expect(waterTempRange([dive({ waterTempC: -1.5 }), dive({ waterTempC: 4 })])).toEqual({
      coldestC: -1.5,
      warmestC: 4,
    });
  });

  // Null when nothing recorded, never `0` — a site nobody took a temperature at is not a site
  // at freezing point, which is this module's standing rule and `logbookStats`' too.
  it('says nothing at all when no dive recorded a temperature', () => {
    expect(waterTempRange([dive(), dive()])).toBeNull();
    expect(waterTempRange([])).toBeNull();
  });

  // A corrupt reading collapses into "no reading here" rather than poisoning the pair — the
  // same treatment `logbookStats` gives a corrupt duration, and for the same reason: one bad
  // row must not blank a figure the diver's other dives earned.
  it('ignores a reading that is not a number', () => {
    expect(
      waterTempRange([dive({ waterTempC: Number.NaN }), dive({ waterTempC: 20 })]),
    ).toEqual({ coldestC: 20, warmestC: 20 });
  });

  // #40: every dive counts, exactly as the badge and the depth summary do.
  it('includes a dive dated ahead, exactly as the badge and the depth summary do', () => {
    expect(waterTempRange([dive({ date: '2099-01-01', waterTempC: 30 }), dive({ waterTempC: 12 })])).toEqual({
      coldestC: 12,
      warmestC: 30,
    });
  });
});

describe('regionFor', () => {
  // §1: a map opened at an invented centre is a screen showing a place the diver has never
  // been, drawn exactly like a screen showing places they have.
  it('frames nothing, so the screen can say something true instead', () => {
    expect(regionFor([])).toBeNull();
  });

  it('centres on the pins and leaves air around them', () => {
    const region = regionFor([
      { latitude: 43.0, longitude: 16.0 },
      { latitude: 44.0, longitude: 17.0 },
    ]);
    expect(region?.latitude).toBeCloseTo(43.5, 10);
    expect(region?.longitude).toBeCloseTo(16.5, 10);
    // Wider than the span itself, or the outermost pins sit on the screen's own edge.
    expect(region?.latitudeDelta).toBeGreaterThan(1);
    expect(region?.longitudeDelta).toBeGreaterThan(1);
  });

  // One pin has a bounding box of zero, and any multiple of zero is zero: a region with a zero
  // delta renders at maximum zoom, which is a view of the sea floor from six inches.
  it('gives a single pin a region a diver can recognise', () => {
    const region = regionFor([{ latitude: 43.5081, longitude: 16.4402 }]);
    expect(region?.latitude).toBeCloseTo(43.5081, 10);
    expect(region?.longitude).toBeCloseTo(16.4402, 10);
    expect(region?.latitudeDelta).toBeGreaterThan(0);
    expect(region?.longitudeDelta).toBeGreaterThan(0);
  });

  // The floor is on both axes, not only on the degenerate case: two pins 50 m apart would
  // otherwise be framed as tightly as one pin is not.
  it('floors the zoom for pins that are merely very close together', () => {
    const tight = regionFor([
      { latitude: 43.5, longitude: 16.4 },
      { latitude: 43.5004, longitude: 16.4004 },
    ]);
    const single = regionFor([{ latitude: 43.5, longitude: 16.4 }]);
    expect(tight?.latitudeDelta).toBe(single?.latitudeDelta);
    expect(tight?.longitudeDelta).toBe(single?.longitudeDelta);
  });

  // **The antimeridian, which is the only interesting line in the function.** A logbook holding
  // Fiji and Samoa spans two degrees the short way and 358 the long way; naive `max − min` reads
  // the long way and frames the Atlantic. Mutating `longitudeArc` back to `last - first` makes
  // this red and leaves every other assertion in this file green.
  it('frames pins across the antimeridian the short way round', () => {
    const region = regionFor([
      { latitude: -18, longitude: 179 },
      { latitude: -14, longitude: -179 },
    ]);
    expect(region?.longitudeDelta).toBeLessThan(10);
    // The midpoint of 179°E and 179°W is the antimeridian itself, reported in the [−180, 180)
    // a map region expects.
    expect(Math.abs(region?.longitude ?? 0)).toBeCloseTo(180, 6);
  });

  // ...and the ordinary case is the same arithmetic, which is what makes the wrap-aware version
  // safe to have: there is no second code path for a normal logbook to drift away from.
  it('still frames an ordinary spread the obvious way', () => {
    const region = regionFor([
      { latitude: 20, longitude: -87 },
      { latitude: 43, longitude: 16 },
    ]);
    expect(region?.longitude).toBeCloseTo(-35.5, 10);
    expect(region?.longitudeDelta).toBeCloseTo(103 * 1.4, 6);
  });

  // A region wider than the earth is not a region. The padding multiplier alone would produce
  // one for a logbook spanning most of the globe.
  it('never asks for more of the earth than there is', () => {
    const points: MapPoint[] = [
      { latitude: -80, longitude: -179 },
      { latitude: 80, longitude: 0 },
      { latitude: 0, longitude: 179 },
    ];
    const region = regionFor(points);
    expect(region?.latitudeDelta).toBeLessThanOrEqual(180);
    expect(region?.longitudeDelta).toBeLessThanOrEqual(360);
  });
});

// ---------------------------------------------------------------------------------------
// The refit (M3l) — switching a kind on must not leave it off-frame
// ---------------------------------------------------------------------------------------

/** A frame around Split, about 2 km on a side — the region `regionFor` gives one pin, which is
 * the state the reported defect happened in. */
const SPLIT: MapRegion = { latitude: 43.5081, longitude: 16.4402, latitudeDelta: 0.02, longitudeDelta: 0.02 };

describe('regionContains', () => {
  it('holds a point inside the rectangle and refuses one outside it', () => {
    expect(regionContains(SPLIT, { latitude: 43.5081, longitude: 16.4402 })).toBe(true);
    // Hvar, 37 km south: the seeded case that reproduced the defect on the device.
    expect(regionContains(SPLIT, { latitude: 43.17, longitude: 16.44 })).toBe(false);
  });

  // **Both axes, each on its own.** A containment test written on latitude alone — or on a
  // distance that mixed the two — would call a pin due east of the frame visible, and a map is
  // wider than it is tall exactly where that matters.
  it.each([
    ['north of it', { latitude: 43.53, longitude: 16.4402 }],
    ['south of it', { latitude: 43.48, longitude: 16.4402 }],
    ['east of it', { latitude: 43.5081, longitude: 16.47 }],
    ['west of it', { latitude: 43.5081, longitude: 16.41 }],
  ] as const)('refuses a point %s', (_where, point) => {
    expect(regionContains(SPLIT, point)).toBe(false);
  });

  /**
   * **The edge, taken exactly and inclusively — the decision `regionContains` is written to
   * make.** A `MapView` reports the region it is showing, so the rectangle is the screen; a
   * generous version would call the mark one pixel outside it visible, which is the defect
   * restated as a tolerance, and a stingy one would move a camera the diver placed to show them
   * something already on it.
   *
   * Inclusive rather than exclusive, because `regionFor` frames a single pin with a region
   * centred on it: an exclusive edge is a rectangle disagreeing with the function that drew it.
   */
  it.each([
    ['top', { latitude: 0.5, longitude: 0 }, { latitude: 0.5 + 1e-9, longitude: 0 }],
    ['right-hand', { latitude: 0, longitude: 0.5 }, { latitude: 0, longitude: 0.5 + 1e-9 }],
  ] as const)('counts the frame’s own %s edge as inside it, and a hair past it as outside', (_edge, on, past) => {
    // **A frame whose edge is exactly representable, and that is the whole reason it is not
    // `SPLIT`.** Written against a real coordinate this test was green with the comparison mutated
    // to exclusive, because `43.5081 + 0.02 / 2 − 43.5081` is 0.00999999999999801 rather than
    // 0.01 — the "edge" point lands a hair INSIDE the frame and the inclusivity it claims to pin
    // is never exercised. At the origin with a delta of 1 the arithmetic is exact in binary on
    // both axes, so the point really is on the boundary.
    const frame: MapRegion = { latitude: 0, longitude: 0, latitudeDelta: 1, longitudeDelta: 1 };
    expect(regionContains(frame, on)).toBe(true);
    expect(regionContains(frame, past)).toBe(false);
  });

  /**
   * **The antimeridian, the same wrap `regionFor` is built around and for the same reason.** A
   * region centred on 179.5°E reaches past the line; a pin at 179.9°W is 0.6° away the short way
   * and 359.4° away the way arithmetic takes if nobody wraps the difference. Read naively, every
   * pin around the dateline is "off-frame" and the map refits on every switch forever.
   */
  it('measures longitude the short way round the antimeridian', () => {
    const region: MapRegion = { latitude: -18, longitude: 179.5, latitudeDelta: 2, longitudeDelta: 2 };
    expect(regionContains(region, { latitude: -18, longitude: -179.9 })).toBe(true);
    expect(regionContains(region, { latitude: -18, longitude: 178 })).toBe(false);
  });
});

describe('refitRegion', () => {
  const dive: MapPoint = { latitude: 43.5081, longitude: 16.4402 };
  const hvar: MapPoint = { latitude: 43.17, longitude: 16.44 };
  const vis: MapPoint = { latitude: 43.06, longitude: 16.18 };

  /**
   * **The reported defect, as an assertion about a rectangle** — and it is stated as containment
   * rather than as equality to some expected region, because what was broken is that the arriving
   * marks were not on screen, not that any particular numbers were computed.
   */
  it('reaches the arriving kind when it is nowhere in view, and keeps where the map was', () => {
    const target = refitRegion(SPLIT, [hvar, vis]);
    expect(target).not.toBeNull();
    for (const point of [dive, hvar, vis]) {
      expect(regionContains(target as MapRegion, point)).toBe(true);
    }
    // And it really moved: the frame it came from held none of the arrivals.
    expect(regionContains(SPLIT, hvar)).toBe(false);
  });

  // **Half of §1's judgement: not on every switch.** A diver who has panned somewhere and can
  // already see part of what they just turned on keeps their camera — the arrival is doing its
  // job without help.
  it('leaves the camera alone when the arriving kind is already in view', () => {
    const nearby: MapPoint = { latitude: 43.51, longitude: 16.441 };
    expect(refitRegion(SPLIT, [nearby, hvar])).toBeNull();
  });

  // **The other half: not only on "empty".** The map was full of the diver's own dives the whole
  // time the defect was happening, so a rule that waited for an empty map would never have fired.
  it('refits even though the map is full of another kind’s marks', () => {
    const target = refitRegion(SPLIT, [hvar]);
    expect(target).not.toBeNull();
    expect(regionContains(target as MapRegion, hvar)).toBe(true);
  });

  // **Switching a kind OFF refits nothing**, which the caller says by handing no arrivals: there
  // is nothing new to bring into view, and moving the map because something disappeared would be
  // gratuitous.
  // §1's never-block: a kind switched on with no rows, or with rows that carry no pins, has its
  // own sentence on the screen. Refitting there would be a camera framing nothing.
  it('never moves for a kind that was switched off, or arrived with no marks at all', () => {
    expect(refitRegion(SPLIT, [])).toBeNull();
  });

  // Review of PR #187: with the whole catalogue on, a frame around everything drawn was the world at
  // every such switch.
  it('reaches the ten nearest of them, and none of the rest', () => {
    const near = Array.from({ length: 10 }, (_, i) => ({ latitude: 43.2, longitude: 16 + i / 10 }));
    const maldives = { latitude: 4.2, longitude: 73.5 };
    const target = refitRegion(SPLIT, [maldives, ...near]) as MapRegion;
    for (const point of near) expect(regionContains(target, point)).toBe(true);
    expect(regionContains(target, maldives)).toBe(false);
  });

  // Round 2 of the same review: marks just past the edge of a wide view framed a narrower one.
  it('never comes closer than the map already was, nor asks for a view past a pole', () => {
    const wide: MapRegion = { latitude: 30, longitude: 10, latitudeDelta: 50, longitudeDelta: 40 };
    const row = Array.from({ length: 10 }, (_, i) => ({ latitude: 28 + i / 2, longitude: 30.5 }));
    const target = refitRegion(wide, row) as MapRegion;
    expect(target.longitudeDelta).toBe(40);
    expect(target.latitudeDelta).toBe(50);
    for (const point of row) expect(regionContains(target, point)).toBe(true);

    const north = refitRegion({ latitude: 70, longitude: 10, latitudeDelta: 38, longitudeDelta: 40 }, [{ latitude: 78, longitude: 40 }]) as MapRegion;
    expect(north.latitude + north.latitudeDelta / 2).toBeLessThanOrEqual(90);
  });

  it('reaches across 180°', () => {
    const fiji: MapRegion = { latitude: -16.8, longitude: 179.95, latitudeDelta: 0.1, longitudeDelta: 0.1 };
    const target = refitRegion(fiji, [{ latitude: -16.9, longitude: -179.6 }]) as MapRegion;
    expect(regionContains(target, { latitude: -16.9, longitude: -179.6 })).toBe(true);
    expect(target.longitudeDelta).toBeLessThan(2);
  });

  // A map that has not reported a region yet has just opened where it was told to.
  it('never moves a map that has not said where it is', () => {
    expect(refitRegion(null, [hvar])).toBeNull();
  });
});

describe('settledRegion', () => {
  // Android reports a region's width as its north-east corner's longitude less its south-west
  // corner's (react-native-maps' RegionChangeEvent), which goes negative across 180° (review of PR
  // #124): a camera over Fiji 4° wide arrives as −356°.
  it('turns a width measured the wrong way across 180° into the width the map shows', () => {
    const fiji: MapRegion = { latitude: -16.8, longitude: 180, latitudeDelta: 4, longitudeDelta: -356 };
    expect(settledRegion(fiji)).toEqual({ ...fiji, longitudeDelta: 4 });
  });

  it('leaves an ordinary region as it is, and never makes one wider than the world', () => {
    expect(settledRegion(SPLIT)).toBe(SPLIT);
    expect(settledRegion({ ...SPLIT, longitudeDelta: 0 }).longitudeDelta).toBe(360);
    expect(settledRegion({ ...SPLIT, longitudeDelta: 400 }).longitudeDelta).toBe(360);
  });
});
