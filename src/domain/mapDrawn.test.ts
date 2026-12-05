import { appearSteps, DRAW_MARGIN, halfOverlap, inDrawnArea, LAST_STEP, stepLadder, stepLadderFor, zoomStep, type SpacedMark } from './mapDrawn';
import { mercatorY, projectPoint } from './mapLabels';

// A camera over a degree of sea at 43° N on a phone-shaped map: MapKit fits the longitude span to
// the width, so the map shows more latitude than the region asked for (`projectPoint`'s note).
const region = { latitude: 43, longitude: 16, latitudeDelta: 1, longitudeDelta: 1 };
const tall = { width: 400, height: 800 };
const unknown = { width: 0, height: 0 };

/** The latitude on the region's meridian that `projectPoint` draws `y` points from the map's top. */
function latitudeAt(y: number, size = tall): number {
  // Bisection on the projection itself, so the test and the code share one idea of the map.
  let south = -85;
  let north = 85;
  for (let i = 0; i < 60; i += 1) {
    const mid = (south + north) / 2;
    if (projectPoint({ latitude: mid, longitude: region.longitude }, region, size).y > y) south = mid;
    else north = mid;
  }
  return (south + north) / 2;
}

describe('inDrawnArea', () => {
  it('draws half a map beyond each edge — a pan that short finds its marks already there', () => {
    expect(DRAW_MARGIN).toBe(0.5);
  });

  it('draws a mark on the map', () => {
    expect(inDrawnArea(region, tall)({ latitude: 43, longitude: 16 })).toBe(true);
  });

  it('draws a mark up to half a map west or east of the edge, and none further', () => {
    const drawn = inDrawnArea(region, tall);
    // The map is one degree of longitude wide, so half a map past an edge is a degree from the middle.
    expect(drawn({ latitude: 43, longitude: 16.95 })).toBe(true);
    expect(drawn({ latitude: 43, longitude: 17.05 })).toBe(false);
    expect(drawn({ latitude: 43, longitude: 15.05 })).toBe(true);
    expect(drawn({ latitude: 43, longitude: 14.95 })).toBe(false);
  });

  it('draws a mark up to half a map north or south of the edge, and none further', () => {
    const drawn = inDrawnArea(region, tall);
    const at = (y: number) => ({ latitude: latitudeAt(y), longitude: 16 });
    expect(drawn(at(-0.45 * tall.height))).toBe(true);
    expect(drawn(at(-0.55 * tall.height))).toBe(false);
    expect(drawn(at(1.45 * tall.height))).toBe(true);
    expect(drawn(at(1.55 * tall.height))).toBe(false);
  });

  it('counts the latitude a tall map shows beyond the region it was asked for', () => {
    // 1.2° north is past the region asked for and its margin (0.5° + 0.5°), and within half a map
    // of the top of the map that really shows: about ±0.73° here, so ±1.46° with the margin.
    const north = { latitude: 44.2, longitude: 16 };
    expect(projectPoint(north, region, tall).y).toBeGreaterThan(-0.5 * tall.height);
    expect(inDrawnArea(region, tall)(north)).toBe(true);
  });

  it('judges by the region asked for until the map has a size', () => {
    const drawn = inDrawnArea(region, unknown);
    expect(drawn({ latitude: 43.95, longitude: 16 })).toBe(true);
    expect(drawn({ latitude: 44.2, longitude: 16 })).toBe(false);
    expect(drawn({ latitude: 43, longitude: 17.05 })).toBe(false);
  });

  it('reaches across the antimeridian', () => {
    const fiji = { latitude: -17, longitude: 179.8, latitudeDelta: 1, longitudeDelta: 1 };
    expect(inDrawnArea(fiji, tall)({ latitude: -17, longitude: -179.9 })).toBe(true);
    expect(inDrawnArea(fiji, tall)({ latitude: -17, longitude: -178 })).toBe(false);
  });

  it('draws every mark on a map of the whole world', () => {
    const world = { latitude: 20, longitude: 10, latitudeDelta: 170, longitudeDelta: 360 };
    const drawn = inDrawnArea(world, tall);
    expect(drawn({ latitude: -60, longitude: -170 })).toBe(true);
    expect(drawn({ latitude: 70, longitude: 179 })).toBe(true);
  });
});

const WORLD = { latitude: 0, longitude: 0, latitudeDelta: 170, longitudeDelta: 360 };

describe('zoomStep', () => {
  const square = { width: 256, height: 256 };

  it('is 0 where the whole world is 256 points wide', () => {
    expect(zoomStep(WORLD, square)).toBe(0);
  });

  it('goes up two steps each time the map shows half as much', () => {
    expect(zoomStep({ ...WORLD, latitudeDelta: 10, longitudeDelta: 180 }, square)).toBe(2);
    expect(zoomStep({ ...WORLD, latitudeDelta: 10, longitudeDelta: 90 }, square)).toBe(4);
    expect(zoomStep({ ...WORLD, latitudeDelta: 10, longitudeDelta: 254 }, square)).toBe(1);
  });

  it('counts a wider map as closer in', () => {
    expect(zoomStep(WORLD, { width: 512, height: 512 })).toBe(2);
  });

  it('never goes below step 0, however narrow the map or before it has a size', () => {
    expect(zoomStep(WORLD, { width: 128, height: 128 })).toBe(0);
    expect(zoomStep(WORLD, { width: 0, height: 0 })).toBe(0);
  });

  it('reads the zoom the map really shows, fitted as MapKit fits a tall region', () => {
    // 40° of latitude and 10° of longitude on a square map: MapKit shows the whole 40° north to
    // south and so about 40° east to west as well — the zoom of a square 40° region, not of 10°.
    const tallRegion = { latitude: 0, longitude: 0, latitudeDelta: 40, longitudeDelta: 10 };
    const squareMap = { width: 400, height: 400 };
    expect(zoomStep(tallRegion, squareMap)).toBe(zoomStep({ ...tallRegion, longitudeDelta: 40 }, squareMap));
    expect(zoomStep(tallRegion, squareMap)).toBeLessThan(zoomStep(tallRegion, { width: 400, height: 0 }));
  });
});

const mark = (id: string, latitude: number, longitude: number, over: Partial<SpacedMark> = {}): SpacedMark => ({
  id,
  point: { latitude, longitude },
  radius: 8,
  always: false,
  ...over,
});

/** Where a mark is at a step, in points — the world 256 points wide at step 0, as `zoomStep` counts. */
function at(m: SpacedMark, step: number): { x: number; y: number } {
  const scale = 256 * 2 ** (step / 2);
  return {
    x: ((m.point.longitude + 180) / 360) * scale,
    y: ((Math.PI - mercatorY(m.point.latitude)) / (2 * Math.PI)) * scale,
  };
}

const apart = (a: SpacedMark, b: SpacedMark, step: number) => {
  const p = at(a, step);
  const q = at(b, step);
  return Math.hypot(p.x - q.x, p.y - q.y);
};

describe('halfOverlap', () => {
  it('lets two marks cover each other by half and no more', () => {
    expect(halfOverlap(mark('a', 0, 0, { radius: 7.5 }), mark('b', 0, 0, { radius: 10 }))).toBe(8.75);
  });
});

describe('appearSteps', () => {
  it('draws a lone mark at every zoom', () => {
    expect(appearSteps([mark('a', 43, 16)], halfOverlap).get('a')).toBe(0);
  });

  it('draws marks far apart at every zoom', () => {
    const steps = appearSteps([mark('a', 43, 16), mark('b', -20, 120)], halfOverlap);
    expect([steps.get('a'), steps.get('b')]).toEqual([0, 0]);
  });

  it('holds back the later of two marks until they cover each other by half at most', () => {
    const a = mark('a', 0, 0);
    const b = mark('b', 0, 0.01);
    const steps = appearSteps([a, b], halfOverlap);
    expect(steps.get('a')).toBe(0);
    const k = steps.get('b') as number;
    expect(apart(a, b, k)).toBeGreaterThanOrEqual(halfOverlap(a, b));
    expect(apart(a, b, k - 1)).toBeLessThan(halfOverlap(a, b));
  });

  it('gives the room to the mark that comes first', () => {
    const steps = appearSteps([mark('b', 0, 0.01), mark('a', 0, 0)], halfOverlap);
    expect(steps.get('b')).toBe(0);
    expect(steps.get('a')).toBeGreaterThan(0);
  });

  it('draws a mark that is always drawn at every zoom, and holds the others back from it', () => {
    const steps = appearSteps(
      [mark('mine', 0, 0, { always: true }), mark('mine too', 0, 0.00001, { always: true }), mark('site', 0, 0.00002)],
      halfOverlap,
    );
    expect([steps.get('mine'), steps.get('mine too')]).toEqual([0, 0]);
    expect(steps.get('site')).toBeGreaterThan(0);
  });

  it('holds back a mark across the antimeridian from its neighbour', () => {
    // Taveuni's reefs straddle 180°: a few hundred metres apart, at either end of the map's x.
    const a = mark('a', -16.8, 179.99);
    const b = mark('b', -16.8, -179.99);
    const steps = appearSteps([a, b], halfOverlap);
    expect(steps.get('a')).toBe(0);
    expect(steps.get('b')).toBeGreaterThan(5);
  });

  it('measures across the antimeridian however the columns of its grid fall', () => {
    // At step 0 a 10 pt mark's cell is 10 of the world's 256 points. 249 and 1 are 8 points apart
    // across the seam, and would sit two columns apart if the last column were the 6 points left
    // over (review of PR #124).
    const longitudeAt = (x: number) => (x / 256) * 360 - 180;
    const a = mark('a', 0, longitudeAt(249), { radius: 10 });
    const b = mark('b', 0, longitudeAt(1), { radius: 10 });
    expect(appearSteps([a, b], halfOverlap).get('b')).toBeGreaterThan(0);
  });

  it('draws a mark that is always drawn even when asked about a step below 0', () => {
    expect(stepLadder([mark('mine', 0, 0, { always: true })], halfOverlap).drawnAt('mine', -3)).toBe(true);
  });

  it('draws a mark on top of another only at the closest zoom', () => {
    const steps = appearSteps([mark('a', 43, 16), mark('b', 43, 16)], halfOverlap);
    expect(steps.get('b')).toBe(LAST_STEP);
  });

  it('never draws two marks closer than their spacing, at any zoom', () => {
    // A crowded coast: 400 marks in a quarter of a degree, of two sizes, some of them the diver's.
    let seed = 7;
    const random = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    const marks = Array.from({ length: 400 }, (_, i) =>
      mark(`m${i}`, 43 + random() * 0.25, 16 + random() * 0.25, { radius: i % 3 === 0 ? 10 : 7.5, always: i % 50 === 0 }),
    );
    const steps = appearSteps(marks, halfOverlap);
    for (let k = 0; k < LAST_STEP; k += 1) {
      const drawn = marks.filter((m) => (steps.get(m.id) as number) <= k);
      for (let i = 0; i < drawn.length; i += 1) {
        for (let j = i + 1; j < drawn.length; j += 1) {
          const a = drawn[i] as SpacedMark;
          const b = drawn[j] as SpacedMark;
          if (a.always && b.always) continue;
          expect(apart(a, b, k)).toBeGreaterThanOrEqual(halfOverlap(a, b) - 1e-9);
        }
      }
    }
    // ...and zoomed in far enough, every one of them is drawn.
    expect(marks.every((m) => (steps.get(m.id) as number) < LAST_STEP)).toBe(true);
  });
});

describe('stepLadder', () => {
  // A crowded coast with a few of the diver's own places, as in `appearSteps`' own test.
  let seed = 11;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const coast = Array.from({ length: 300 }, (_, i) =>
    mark(`m${i}`, 43 + random() * 0.4, 16 + random() * 0.4, { radius: i % 3 === 0 ? 10 : 7.5, always: i % 60 === 0 }),
  );
  const whole = appearSteps(coast, halfOverlap);

  it('answers each step as the whole ladder does, worked out only that far', () => {
    for (const k of [0, 3, 8, 14, 20, LAST_STEP - 1, LAST_STEP]) {
      const ladder = stepLadder(coast, halfOverlap);
      expect(coast.filter((m) => ladder.drawnAt(m.id, k)).map((m) => m.id)).toEqual(
        coast.filter((m) => (whole.get(m.id) as number) <= k).map((m) => m.id),
      );
    }
  });

  it('answers the same whichever order the steps are asked in', () => {
    const ladder = stepLadder(coast, halfOverlap);
    for (const k of [12, 2, 30, 5, 12]) {
      expect(coast.filter((m) => ladder.drawnAt(m.id, k)).length).toBe(coast.filter((m) => (whole.get(m.id) as number) <= k).length);
    }
  });
});

describe('stepLadderFor', () => {
  const marks = [mark('a', 43, 16), mark('b', 43, 16.001)];

  it('reuses the ladder for the same marks, though the array is new', () => {
    expect(stepLadderFor([...marks], halfOverlap)).toBe(stepLadderFor([...marks], halfOverlap));
  });

  it('starts a new ladder when a mark moves', () => {
    const before = stepLadderFor(marks, halfOverlap);
    expect(stepLadderFor([marks[0] as SpacedMark, mark('b', 43, 16.002)], halfOverlap)).not.toBe(before);
  });
});
