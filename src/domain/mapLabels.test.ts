import { estimateLabelWidth, LABEL_GAP, placeLabels, projectPoint, type LabelCandidate } from './mapLabels';

// A camera over a small square of sea: one degree of longitude is 400 pt across a 400 pt map.
const region = { latitude: 43, longitude: 16, latitudeDelta: 1, longitudeDelta: 1 };
const size = { width: 400, height: 400 };

const mark = (id: string, latitude: number, longitude: number, over: Partial<LabelCandidate> = {}): LabelCandidate => ({
  id,
  point: { latitude, longitude },
  markRadius: 8,
  labelWidth: 80,
  priority: 0,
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
    expect(placeLabels([mark('a', 43, 16)], region, size)).toEqual(new Map([['a', 'right']]));
  });

  it('moves a label to the left when the right would run off the map', () => {
    // 16.45 is 380 pt across: a label to the right would end near 474 pt.
    expect(placeLabels([mark('a', 43, 16.45)], region, size).get('a')).toBe('left');
  });

  it('draws no label where neither side fits, and keeps the mark itself out of the answer', () => {
    const narrow = { width: 60, height: 400 };
    expect(placeLabels([mark('a', 43, 16)], region, narrow).size).toBe(0);
  });

  it('gives the room to the mark that says the most, and moves or drops the other', () => {
    // Two marks 20 pt apart on one line: the first label to the right covers the second mark.
    const yours = mark('yours', 43, 16, { priority: 3 });
    const community = mark('community', 43, 16.05, { priority: 1 });
    const placed = placeLabels([community, yours], region, size);
    expect(placed.get('yours')).toBe('left');
    expect(placed.get('community')).toBe('right');
  });

  it('places the chosen mark first, whatever its kind', () => {
    // Three marks in a tight row, 40 pt apart: an 80 pt label either side of the middle one
    // covers a neighbour, which would drop it — unless it is the chosen one.
    const left = mark('left', 43, 15.9, { priority: 3 });
    const middle = mark('middle', 43, 16, { priority: 1, chosen: true });
    const right = mark('right', 43, 16.1, { priority: 3 });
    const placed = placeLabels([left, middle, right], region, size);
    expect(placed.has('middle')).toBe(true);
    expect(placeLabels([left, { ...middle, chosen: false }, right], region, size).has('middle')).toBe(false);
  });

  it('never lets two labels overlap', () => {
    // A column of marks 10 pt apart vertically: labels are 22 pt tall, so at most every other
    // one fits on each side.
    const column = Array.from({ length: 8 }, (_, i) => mark(`m${i}`, 43.1 - i * 0.025, 16));
    const placed = placeLabels(column, region, size);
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
    const blocker = mark('b', 43, 16 + (8 + LABEL_GAP + 40) / 400, { priority: 1 });
    expect(placeLabels([a, blocker], region, size).get('a')).toBe('left');
  });

  it('skips a mark that is off the map', () => {
    expect(placeLabels([mark('far', 50, 16)], region, size).size).toBe(0);
  });

  it('places nothing before the map has a size', () => {
    expect(placeLabels([mark('a', 43, 16)], region, { width: 0, height: 0 }).size).toBe(0);
  });
});

describe('estimateLabelWidth', () => {
  it('grows with the name and leaves room for the padding and the pointer', () => {
    expect(estimateLabelWidth('Kanjon')).toBeLessThan(estimateLabelWidth('Blue Bay Diving'));
    expect(estimateLabelWidth('')).toBe(20);
  });
});
