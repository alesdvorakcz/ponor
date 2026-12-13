import { estimateLabelWidth, markAtPress, markMeant, placeLabels, projectPoint, type LabelCandidate, type LabelMetrics } from './mapLabels';

// A camera over a small square of sea on a 400 pt map. At 43° a degree of latitude is drawn
// taller than a degree of longitude is wide, so the latitude span decides the scale and a degree
// of longitude comes to about 293 pt (`projectPoint`'s fit).
const region = { latitude: 43, longitude: 16, latitudeDelta: 1, longitudeDelta: 1 };
const size = { width: 400, height: 400 };
/** The longitude `x` points across the map lands at, on the region's middle row. */
const lonAt = (x: number): number => {
  const perDegree = projectPoint({ latitude: 43, longitude: 17 }, region, size).x - projectPoint({ latitude: 43, longitude: 16 }, region, size).x;
  return 16 + (x - 200) / perDegree;
};
// The pill's sizes, as theme/styles.ts' `MAP_LABEL_METRICS` gives them — a fixture here, so these
// rules are pinned whatever the drawing settles on.
const METRICS: LabelMetrics = { height: 22, gap: 6, padding: 8, maxWidth: 142 };
const place = (candidates: LabelCandidate[], at = region, on = size) => placeLabels(candidates, at, on, METRICS);

const mark = (id: string, latitude: number, longitude: number, over: Partial<LabelCandidate> = {}): LabelCandidate => ({
  id,
  point: { latitude, longitude },
  markRadius: 8,
  clearRadius: 8,
  labelWidth: 80,
  priority: 0,
  layer: 1,
  chosen: false,
  ...over,
});

describe('projectPoint', () => {
  it('puts the region’s centre in the middle of the map', () => {
    const at = projectPoint({ latitude: 43, longitude: 16 }, region, size);
    expect(at.x).toBeCloseTo(200);
    expect(at.y).toBeCloseTo(200);
  });

  it('fills the width with the longitude span on a map taller than the region is', () => {
    // A phone-shaped map: MapKit shows the whole longitude span across the width, and more
    // latitude than was asked for above and below.
    const tall = { width: 400, height: 800 };
    expect(projectPoint({ latitude: 43, longitude: 15.5 }, region, tall).x).toBeCloseTo(0);
    expect(projectPoint({ latitude: 43, longitude: 16.5 }, region, tall).x).toBeCloseTo(400);
    // The region's north edge is inside the map, not on its top edge: half a degree of latitude
    // at 43° is about 1.37 × 200 pt ≈ 274 pt above the centre, of the 400 pt there is.
    const north = projectPoint({ latitude: 43.5, longitude: 16 }, region, tall).y;
    expect(north).toBeCloseTo(400 - 200 / Math.cos((43 * Math.PI) / 180), -1);
    expect(north).toBeGreaterThan(0);
  });

  it('uses one scale for both axes, so a degree east and a degree north keep their ratio', () => {
    const tall = { width: 400, height: 800 };
    const centre = projectPoint({ latitude: 43, longitude: 16 }, region, tall);
    const east = projectPoint({ latitude: 43, longitude: 16.1 }, region, tall);
    const north = projectPoint({ latitude: 43.1, longitude: 16 }, region, tall);
    // At 43° a degree of latitude is about 1/cos(43°) ≈ 1.37 times as tall as a degree of
    // longitude is wide, on any Mercator map at any zoom.
    expect((centre.y - north.y) / (east.x - centre.x)).toBeCloseTo(1 / Math.cos((43 * Math.PI) / 180), 1);
  });
});

describe('placeLabels', () => {
  it('names a lone mark on its right', () => {
    expect(place([mark('a', 43, 16)])).toEqual(new Map([['a', 'right']]));
  });

  it('names a mark on the far side of 180°, and keeps the name off one on the near side', () => {
    const fiji = { latitude: -16.8, longitude: 179.95, latitudeDelta: 1, longitudeDelta: 1 };
    expect(place([mark('a', -16.8, -179.98)], fiji).get('a')).toBe('right');
    const crowd = [mark('a', -16.8, 179.97), mark('b', -16.8, -179.9, { labelWidth: 10, priority: -1 })];
    expect(place(crowd, fiji).get('a')).toBe('left');
  });

  it('moves a label to the left when the right would run off the map', () => {
    // 16.45 is about 332 pt across: a label to the right would end near 426 pt.
    expect(place([mark('a', 43, 16.45)]).get('a')).toBe('left');
  });

  it('draws no label where neither side fits, and keeps the mark itself out of the answer', () => {
    const narrow = { width: 60, height: 400 };
    expect(place([mark('a', 43, 16)], region, narrow).size).toBe(0);
  });

  it('gives the room to the mark that says the most, and moves or drops the other', () => {
    // Two marks 15 pt apart on one line: the first label to the right covers the second mark.
    const yours = mark('yours', 43, 16, { priority: 3 });
    const community = mark('community', 43, 16.05, { priority: 1 });
    const placed = place([community, yours]);
    expect(placed.get('yours')).toBe('left');
    expect(placed.get('community')).toBe('right');
  });

  it('places the chosen mark first, whatever its kind', () => {
    // Three marks in a tight row, 29 pt apart: an 80 pt label either side of the middle one
    // covers a neighbour, which would drop it — unless it is the chosen one, drawn above them.
    const left = mark('left', 43, 15.9, { priority: 3 });
    const middle = mark('middle', 43, 16, { priority: 1, chosen: true, layer: 2 });
    const right = mark('right', 43, 16.1, { priority: 3 });
    const placed = place([left, middle, right]);
    expect(placed.has('middle')).toBe(true);
    expect(place([left, { ...middle, chosen: false }, right]).has('middle')).toBe(false);
  });

  it('lets a chosen name cover only the marks drawn beneath it', () => {
    // A chosen community site (layer 1) between two of the diver's own pills (layer 3): MapKit
    // draws the pills over it, so a name laid across either would be drawn under it — no name.
    const yours = (id: string, longitude: number) => mark(id, 43, longitude, { priority: 3, layer: 3 });
    const chosen = mark('chosen', 43, 16, { priority: 1, layer: 1, chosen: true });
    expect(place([yours('w', 15.9), chosen, yours('e', 16.1)]).has('chosen')).toBe(false);
    // The same neighbours on the chosen mark's own level are not beneath it either.
    const level = (id: string, longitude: number) => mark(id, 43, longitude, { priority: 1, layer: 1 });
    expect(place([level('w', 15.9), chosen, level('e', 16.1)]).has('chosen')).toBe(false);
    // Beneath it, they are covered.
    expect(place([level('w', 15.9), { ...chosen, layer: 2 }, level('e', 16.1)]).get('chosen')).toBe('right');
  });

  it('keeps every other name off a chosen mark’s halo, and starts its own at the grown mark', () => {
    // A's name to its right runs from 214 to 294 pt. A chosen mark at 306 pt is 20 pt across,
    // clear of it, but its halo reaches back to 285.
    const a = mark('a', 43, lonAt(200), { priority: 3 });
    const chosen = (clearRadius: number) =>
      mark('c', 43, lonAt(306), { chosen: true, markRadius: 10, clearRadius, labelWidth: 30 });
    expect(place([a, chosen(10)]).get('a')).toBe('right');
    expect(place([a, chosen(21)]).get('a')).toBe('left');
    // Its own name starts at the grown mark's edge, across its own halo: 322 to 352 pt, which a
    // mark at 360 leaves room for. Started at the halo's edge it would reach 363 and go left.
    const beyond = mark('beyond', 43, lonAt(360), { markRadius: 4, clearRadius: 4 });
    expect(place([chosen(21), beyond]).get('c')).toBe('right');
  });

  it('never lets two labels overlap', () => {
    // A column of marks 10 pt apart vertically: labels are 22 pt tall, so at most every other
    // one fits on each side.
    const column = Array.from({ length: 8 }, (_, i) => mark(`m${i}`, 43.1 - i * 0.025, 16));
    const placed = place(column);
    const rows = [...placed.entries()].map(([id, side]) => ({
      side,
      y: projectPoint(column.find((c) => c.id === id)!.point, region, size).y,
    }));
    for (const side of ['right', 'left'] as const) {
      const ys = rows.filter((r) => r.side === side).map((r) => r.y).sort((a, b) => a - b);
      for (let i = 1; i < ys.length; i++) expect(ys[i]! - ys[i - 1]!).toBeGreaterThanOrEqual(22);
    }
    expect(placed.size).toBeGreaterThan(1);
  });

  it('never covers another mark with a label', () => {
    // A mark sitting exactly where the first mark's right label would go.
    const a = mark('a', 43, 16, { priority: 2 });
    const blocker = mark('b', 43, lonAt(200 + 8 + METRICS.gap + 40), { priority: 1 });
    expect(place([a, blocker]).get('a')).toBe('left');
  });

  it('keeps a name off a mark whose middle is just past the map’s edge but whose edge shows', () => {
    // Marks wholly off the map are left out of the comparison, since no name on the map can reach
    // them. One whose middle is 3 pt past the right edge still shows 5 pt of itself, and A's name
    // to the right (318 to 398 pt) would cover that.
    const a = mark('a', 43, lonAt(304), { priority: 1 });
    const past = mark('past', 43, lonAt(403), { priority: 3 });
    expect(place([a, past]).get('a')).toBe('left');
    expect(place([a]).get('a')).toBe('right');
  });

  it('skips a mark that is off the map', () => {
    expect(place([mark('far', 50, 16)]).size).toBe(0);
  });

  it('places nothing before the map has a size', () => {
    expect(place([mark('a', 43, 16)], region, { width: 0, height: 0 }).size).toBe(0);
  });
});

describe('estimateLabelWidth', () => {
  it('grows with the name and leaves room for the padding', () => {
    expect(estimateLabelWidth('Kanjon', METRICS)).toBeLessThan(estimateLabelWidth('Blue Bay Diving', METRICS));
    // Padding either side and the estimate's slack.
    expect(estimateLabelWidth('', METRICS)).toBe(8 * 2 + 4);
  });

  it('is never wider than the pill is drawn, since a long name is cut inside it', () => {
    const long = 'Potopljeni brod Baron Gautsch kod Rovinja';
    expect(estimateLabelWidth(long, METRICS)).toBe(METRICS.maxWidth + 4);
    // Placed as wide as it is drawn: a 146 pt label fits right of a mark 200 pt from the edge,
    // where an unbounded estimate (about 315 pt) fitted on neither side.
    const named = mark('long', 43, 16, { labelWidth: estimateLabelWidth(long, METRICS) });
    expect(place([named]).get('long')).toBe('right');
    expect(place([{ ...named, labelWidth: Math.ceil(long.length * 7.2) + 20 }]).size).toBe(0);
  });
});

describe('markAtPress', () => {
  const at = (x: number) => ({ latitude: 43, longitude: lonAt(x) });
  const press = (x: number, candidates: LabelCandidate[]) =>
    markAtPress(at(x), candidates, place(candidates), region, size, METRICS);

  it('finds the mark whose drawn mark or placed name the press lands on', () => {
    const vis = mark('vis', 43, 16);
    // The mark is 8 either side of 200; its name runs from 214 (8 + the 6 gap) for 80.
    expect(press(205, [vis])).toBe('vis');
    expect(press(250, [vis])).toBe('vis');
    expect(press(300, [vis])).toBeNull();
    expect(press(150, [vis])).toBeNull();
  });

  it('finds no name a mark was not given', () => {
    const vis = mark('vis', 43, 16);
    expect(markAtPress(at(250), [vis], new Map(), region, size, METRICS)).toBeNull();
  });

  it('gives an overlap to the chosen mark, then to the one drawn on top', () => {
    const low = mark('low', 43, 16, { layer: 1 });
    const high = mark('high', 43, lonAt(204), { layer: 2 });
    expect(press(202, [low, high])).toBe('high');
    expect(press(202, [low, { ...high, chosen: false }, { ...low, id: 'chosen', chosen: true }])).toBe('chosen');
  });

  // Review of PR #187: Taveuni and Rainbow Reef lie there. A map over 180° holds marks named from both
  // sides of it, and a press comes back named from either.
  it('finds a mark across 180° from the press', () => {
    const fiji = { latitude: -16.8, longitude: 179.95, latitudeDelta: 0.4, longitudeDelta: 0.4 };
    const reef = mark('reef', -16.8, 179.997);
    const away = mark('away', -16.8, -179.9);
    const pressed = { latitude: -16.8, longitude: -179.998 };
    expect(markAtPress(pressed, [away, reef], new Map(), fiji, size, METRICS)).toBe('reef');
    expect(markMeant({ latitude: -16.8, longitude: -179.99 }, [away, reef], new Map(), fiji, size, METRICS)).toBe('reef');
  });

  it('finds nothing on a map not laid out yet', () => {
    expect(markAtPress(at(200), [mark('vis', 43, 16)], new Map(), region, { width: 0, height: 0 }, METRICS)).toBeNull();
  });
});

/** In a browser a mark answers over the whole square it is drawn in, so two marks close together both
 * lie under one press, and the one on top took it (#158, seen on the first view at ponor.app). */
describe('markMeant', () => {
  const at = (x: number) => ({ latitude: 43, longitude: lonAt(x) });
  const meant = (x: number, candidates: LabelCandidate[]) =>
    markMeant(at(x), candidates, place(candidates), region, size, METRICS);
  const blue = mark('blue', 43, 16);
  const moucha = mark('moucha', 43, lonAt(220));

  it('is the mark the press is on, whichever is drawn on top', () => {
    expect(meant(200, [blue, moucha])).toBe('blue');
    expect(meant(200, [blue, { ...moucha, layer: 2 }])).toBe('blue');
    expect(meant(220, [blue, moucha])).toBe('moucha');
  });

  it('is the nearest one for a press between them', () => {
    const apart = mark('apart', 43, lonAt(230));
    expect(meant(211, [blue, apart])).toBe('blue');
    expect(meant(219, [blue, apart])).toBe('apart');
  });

  it('is the mark whose name the press is on, though another is nearer', () => {
    // A name on the left of its mark ends 14 short of it, and 80 further on is another mark.
    const named = mark('named', 43, 16, { labelWidth: 80 });
    const beside = mark('beside', 43, lonAt(96), { labelWidth: 10 });
    const sides = new Map([['named', 'left' as const]]);
    expect(markMeant(at(120), [named, beside], sides, region, size, METRICS)).toBe('named');
  });

  it('is nobody on a map with no marks or not laid out yet', () => {
    expect(meant(200, [])).toBeNull();
    expect(markMeant(at(200), [blue], new Map(), region, { width: 0, height: 0 }, METRICS)).toBeNull();
  });
});
