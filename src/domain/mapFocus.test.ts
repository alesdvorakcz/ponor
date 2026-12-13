import { dive } from './diveFixture';
import { cameraRise, clearOf, focusRegion, focusTarget, riseFor, type FocusSources } from './mapFocus';
import { projectPoint } from './mapLabels';
import { groupDivesByPlace, regionContains, sitesWithoutYourMark } from './mapSites';
import { type DiveCenter, type DiveSite } from './types';

/**
 * **Which mark a focused map selects, and where it opens** (issue #21).
 *
 * The keys, points and regions below are written out by hand — `site:<id>`, the coordinates and
 * a quarter of 0.02° — rather than read back off `groupDivesByPlace` or
 * `regionFor`, so a change to either of those that moved a focus is red here instead of carried
 * along. The one place another module is asked is the agreement with `sitesWithoutYourMark`,
 * which is a witness rather than the subject: the focus must select the diver's mark exactly when
 * that function takes the catalogue's dot off the map.
 */

const BLUE_HOLE = { latitude: 43.0378, longitude: 16.1489 };
const SPLIT = { latitude: 43.5081, longitude: 16.4402 };

let rowSeq = 0;
const site = (over: Partial<DiveSite> = {}): DiveSite => ({
  id: `site-${String(rowSeq++).padStart(4, '0')}`,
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

const centre = (over: Partial<DiveCenter> = {}): DiveCenter => ({
  id: `centre-${String(rowSeq++).padStart(4, '0')}`,
  name: 'Ponorka',
  country: null,
  latitude: null,
  longitude: null,
  website: null,
  address: null,
  phone: null,
  email: null,
  openingHours: null,
  services: [],
  agencies: [],
  description: null,
  source: null,
  rejectedAt: null,
  rejectionNote: null,
  createdBy: null,
  status: 'active',
  mergedInto: null,
  createdAt: '2026-08-16T00:00:00.000Z',
  updatedAt: '2026-08-16T00:00:00.000Z',
  deletedAt: null,
  dirty: false,
  ...over,
});

/** Every read answered, with nothing in it — each test fills in what it is about. */
const answered = (over: Partial<FocusSources> = {}): FocusSources => ({
  dives: [],
  sites: [],
  centers: [],
  ...over,
});

describe('focusTarget — a dive', () => {
  // A dive's place is its site (#39): its mark is the site's, standing on the site's own position.
  const blueSite = site({ id: 'blue', name: 'Blue Hole', ...BLUE_HOLE });

  it('is its site’s mark, at the site’s own position', () => {
    const blue = dive({ id: 'd1', siteId: 'blue', siteName: 'Blue Hole' });
    const target = focusTarget({ kind: 'dive', id: 'd1' }, answered({ dives: [blue], sites: [blueSite] }));
    expect(target).toMatchObject({ kind: 'dive', point: BLUE_HOLE, mark: { kind: 'mine', key: 'site:blue' } });
  });

  // §3 groups by site identity, so the mark a dive is drawn under is shared with every dive at
  // that site — and any of them focuses it, at the one position the site has.
  it('selects the shared mark of a site, whichever of its dives is focused', () => {
    const newer = dive({ id: 'newer', siteId: 'blue', siteName: 'Blue Hole' });
    const older = dive({ id: 'older', siteId: 'blue', siteName: 'Blue Hole' });
    const target = focusTarget({ kind: 'dive', id: 'older' }, answered({ dives: [newer, older], sites: [blueSite] }));
    expect(target).toMatchObject({ point: BLUE_HOLE, mark: { kind: 'mine', key: 'site:blue' } });
  });

  // #39: no site, a site this device holds no row for, a site with no position or one no map can
  // draw — the dive is in no place the map draws, and its page shows no card to open it from.
  it('finds nothing for a dive whose site the map cannot draw', () => {
    const loose = dive({ id: 'loose', centerName: 'Ponorka' });
    const unheld = dive({ id: 'unheld', siteId: 'elsewhere', siteName: 'Elsewhere' });
    const pinless = dive({ id: 'pinless', siteId: 'lom', siteName: 'Lom' });
    const off = dive({ id: 'off', siteId: 'off', siteName: 'Off' });
    const sources = answered({
      dives: [loose, unheld, pinless, off],
      sites: [site({ id: 'lom', name: 'Lom' }), site({ id: 'off', latitude: 91, longitude: 16 })],
    });
    for (const id of ['loose', 'unheld', 'pinless', 'off']) expect(focusTarget({ kind: 'dive', id }, sources)).toBeNull();
  });

  // Its mark stands on its site's position, which only the catalogue holds — so a dive waits for
  // the sites as well as for the logbook, and for nothing else.
  it('waits for the logbook and for the sites', () => {
    expect(focusTarget({ kind: 'dive', id: 'd1' }, answered({ dives: null }))).toBe('pending');
    expect(focusTarget({ kind: 'dive', id: 'd1' }, answered({ sites: null }))).toBe('pending');
  });

  it('waits for nothing else', () => {
    const blue = dive({ id: 'd1', siteId: 'blue' });
    expect(focusTarget({ kind: 'dive', id: 'd1' }, { dives: [blue], sites: [blueSite], centers: null })).not.toBe('pending');
  });

  it('finds nothing for a dive that is gone', () => {
    expect(focusTarget({ kind: 'dive', id: 'gone' }, answered({ dives: [dive({ siteId: 'blue' })], sites: [blueSite] }))).toBeNull();
  });

  // #40: a dive written before diving is an ordinary dive, so it is on the map and has a mark to
  // select.
  it('finds the mark of a dive dated ahead', () => {
    const ahead = dive({ id: 'ahead', date: '2099-01-01', siteId: 'blue', siteName: 'Blue Hole' });
    expect(focusTarget({ kind: 'dive', id: 'ahead' }, answered({ dives: [ahead], sites: [blueSite] }))).toMatchObject({
      kind: 'dive',
      mark: { kind: 'mine', key: 'site:blue' },
    });
  });
});

describe('focusTarget — a site', () => {
  it('is the community’s mark for a site the diver has not dived', () => {
    const row = site({ id: 'blue', name: 'Blue Hole', ...BLUE_HOLE });
    expect(focusTarget({ kind: 'site', id: 'blue' }, answered({ sites: [row] }))).toMatchObject({
      kind: 'site',
      point: BLUE_HOLE,
      mark: { kind: 'community', key: 'blue' },
    });
  });

  // M3e takes the catalogue's dot off the map where the diver's own mark stands on that site, so
  // the dot is not there to select — the mark standing there is the diver's, on the same point.
  it('is the diver’s own mark for a site they have dived', () => {
    const row = site({ id: 'blue', name: 'Blue Hole', ...BLUE_HOLE });
    const been = dive({ siteId: 'blue', siteName: 'Blue Hole' });
    expect(focusTarget({ kind: 'site', id: 'blue' }, answered({ dives: [been], sites: [row] }))).toMatchObject({
      point: BLUE_HOLE,
      mark: { kind: 'mine', key: 'site:blue' },
    });
  });

  // Until #39 a dived site needed no position of its own: the diver's mark stood at their dives'
  // pin. The mark stands on the site's position now, so a site with none is on no map, dived or
  // not.
  it('finds nothing for a dived site with no position', () => {
    const row = site({ id: 'blue', name: 'Blue Hole' });
    const been = dive({ siteId: 'blue', siteName: 'Blue Hole' });
    expect(focusTarget({ kind: 'site', id: 'blue' }, answered({ dives: [been], sites: [row] }))).toBeNull();
  });

  // The witness: the dot is dropped by `sitesWithoutYourMark`, and the focus has to land on the
  // diver's mark in exactly the cases where it is. Three dives, three answers — paired by id
  // (absorbed), typed by the same name with no id (NOT absorbed: §3 never matches by folded name),
  // and paired but dated ahead (drawn like any other, so absorbed).
  it('selects the diver’s mark exactly when the map has taken the dot away', () => {
    const row = site({ id: 'blue', name: 'Blue Hole', ...BLUE_HOLE });
    for (const been of [
      dive({ siteId: 'blue', siteName: 'Blue Hole' }),
      dive({ siteId: null, siteName: 'Blue Hole' }),
      dive({ date: '2099-01-01', siteId: 'blue', siteName: 'Blue Hole' }),
    ]) {
      const dotDrawn = sitesWithoutYourMark([{ row, point: BLUE_HOLE }], groupDivesByPlace([been], [row])).length === 1;
      const target = focusTarget({ kind: 'site', id: 'blue' }, answered({ dives: [been], sites: [row] }));
      expect(target === null || target === 'pending' ? null : target.mark.kind).toBe(dotDrawn ? 'community' : 'mine');
    }
  });

  // Which of the two marks a site is depends on the logbook, so answering from the catalogue alone
  // would select the dot and then, a frame later, a different mark.
  it('waits for the logbook as well as for the catalogue', () => {
    const row = site({ id: 'blue', ...BLUE_HOLE });
    expect(focusTarget({ kind: 'site', id: 'blue' }, answered({ sites: null }))).toBe('pending');
    expect(focusTarget({ kind: 'site', id: 'blue' }, answered({ sites: [row], dives: null }))).toBe('pending');
  });

  it('finds nothing for a site that is gone or has no position', () => {
    const pinless = site({ id: 'pinless', name: 'Lom' });
    expect(focusTarget({ kind: 'site', id: 'gone' }, answered({ sites: [pinless] }))).toBeNull();
    expect(focusTarget({ kind: 'site', id: 'pinless' }, answered({ sites: [pinless] }))).toBeNull();
  });
});

describe('focusTarget — a centre', () => {
  it('is its own mark', () => {
    const row = centre({ id: 'ponorka', ...SPLIT });
    expect(focusTarget({ kind: 'center', id: 'ponorka' }, answered({ centers: [row] }))).toMatchObject({
      kind: 'center',
      point: SPLIT,
      mark: { kind: 'centers', key: 'ponorka' },
    });
  });

  it('waits for the centres and for nothing else', () => {
    const row = centre({ id: 'ponorka', ...SPLIT });
    expect(focusTarget({ kind: 'center', id: 'ponorka' }, answered({ centers: null }))).toBe('pending');
    expect(focusTarget({ kind: 'center', id: 'ponorka' }, { dives: null, sites: null, centers: [row] })).not.toBe(
      'pending',
    );
  });

  // §2.3: a centre this app creates has its name alone, so this is the ordinary centre.
  it('finds nothing for a centre with no position', () => {
    expect(focusTarget({ kind: 'center', id: 'c' }, answered({ centers: [centre({ id: 'c' })] }))).toBeNull();
  });
});

describe('focusRegion', () => {
  // The sheet covers up to the bottom half of the map, so the place goes to the middle of the top
  // half: the camera sits a quarter of the span (0.005°) south of it.
  // To ten places rather than exactly: `regionFor` carries a longitude through the antimeridian
  // arithmetic, which hands 16.1489 back as 16.148900000000026.
  it('frames the place at the zoom a single mark gets, in the top half, above its sheet', () => {
    const region = focusRegion(BLUE_HOLE);
    expect(region.latitude).toBeCloseTo(43.0328, 10);
    expect(region.longitude).toBeCloseTo(16.1489, 10);
    expect(region.latitudeDelta).toBe(0.02);
    expect(region.longitudeDelta).toBe(0.02);
  });

  it('keeps the place on the map', () => {
    expect(regionContains(focusRegion(BLUE_HOLE), BLUE_HOLE)).toBe(true);
  });

  // A quarter-span south of a place this close to the South Pole is below −90°, which MapKit
  // rejects as an invalid region — a crash rather than a bad frame (#27's review).
  it('never moves the camera south of the South Pole', () => {
    const region = focusRegion({ latitude: -89.999, longitude: 0 });
    expect(region.latitude).toBeGreaterThanOrEqual(-90);
    expect(region.latitude).toBe(-90);
  });
});

/**
 * **A pressed mark comes out from under the sheet it opened** (#158). Every claim is read through
 * `projectPoint`, the same projection the names are placed with: where the mark stands on the map
 * afterwards, not which numbers the region holds.
 */
describe('clearOf', () => {
  const SIZE = { width: 393, height: 691 };
  const CAMERA = { latitude: 43, longitude: 16, latitudeDelta: 0.25, longitudeDelta: 0.2 };
  /** The phone's sheet: the whole width, 300 up from the map's bottom edge. */
  const SHEET = { height: 300, left: 0, right: 393 };
  const LOW = { latitude: 42.9, longitude: 16.03 };

  it('moves nothing for a mark that already stands clear', () => {
    expect(projectPoint({ latitude: 43.02, longitude: 16 }, CAMERA, SIZE).y).toBeLessThan(345);
    expect(clearOf({ latitude: 43.02, longitude: 16 }, CAMERA, SIZE, SHEET)).toBeNull();
  });

  it('brings a covered mark just clear, and moves the map straight up', () => {
    const before = projectPoint(LOW, CAMERA, SIZE);
    expect(before.y).toBeGreaterThan(691 - 300);
    const moved = clearOf(LOW, CAMERA, SIZE, SHEET);
    if (moved === null) throw new Error('clearOf moved nothing');
    const after = projectPoint(LOW, moved, SIZE);
    expect(after.y).toBeCloseTo(691 - 300 - 44, 0);
    expect(after.x).toBeCloseTo(before.x, 6);
    expect(moved.longitudeDelta).toBe(CAMERA.longitudeDelta);
  });

  it('counts a mark whose halo is under the sheet as covered', () => {
    const edge = { latitude: 42.991, longitude: 16 };
    const y = projectPoint(edge, CAMERA, SIZE).y;
    expect(y).toBeLessThan(391);
    expect(y).toBeGreaterThan(391 - 44);
    expect(clearOf(edge, CAMERA, SIZE, SHEET)).not.toBeNull();
  });

  it('leaves a mark beside a card alone, and frees one behind it', () => {
    const wide = { width: 1060, height: 690 };
    const camera = { latitude: 43, longitude: 16, latitudeDelta: 0.3, longitudeDelta: 0.6 };
    const card = { height: 324, left: 24, right: 396 };
    expect(clearOf({ latitude: 42.9, longitude: 16.1 }, camera, wide, card)).toBeNull();
    const behind = { latitude: 42.9, longitude: 15.85 };
    const moved = clearOf(behind, camera, wide, card);
    if (moved === null) throw new Error('clearOf moved nothing');
    expect(projectPoint(behind, moved, wide).y).toBeLessThan(690 - 324 - 40);
  });

  it('finds a mark on the other side of 180°', () => {
    const camera = { latitude: -16.8, longitude: 179.95, latitudeDelta: 0.5, longitudeDelta: 0.4 };
    const taveuni = { latitude: -16.95, longitude: -179.98 };
    const moved = clearOf(taveuni, camera, SIZE, SHEET);
    if (moved === null) throw new Error('clearOf moved nothing');
    expect(moved.latitude).toBeLessThan(camera.latitude);
    expect(moved.longitude).toBe(camera.longitude);
  });

  it('says nothing about a map that has not been laid out', () => {
    expect(clearOf(LOW, CAMERA, { width: 0, height: 0 }, SHEET)).toBeNull();
  });
});

// Measured on the simulator: under the tab bar (83) a mark came out 42 pt further than it had to.
describe('cameraRise', () => {
  it('is half the bottom inset on Apple Maps, and nothing elsewhere', () => {
    expect(cameraRise('ios', 83)).toBe(41.5);
    expect(cameraRise('android', 24)).toBe(0);
    expect(cameraRise('web', 0)).toBe(0);
  });
});

/** The arithmetic both maps share: the browser's is asked in its own pixels (review of #158), because
 * the region it reports has the middle of its latitudes in it and not the latitude of its middle. */
describe('riseFor', () => {
  const SIZE = { width: 390, height: 560 };
  const SHEET = { height: 210, left: 0, right: 390 };

  it('is how far up a covered mark has to go to stand 44 clear', () => {
    expect(riseFor({ x: 200, y: 364 }, SIZE, SHEET)).toBe(364 - (560 - 210 - 44));
    expect(riseFor({ x: 200, y: 310 }, SIZE, SHEET)).toBe(4);
  });

  it('is nothing for a mark that is clear, beside a card, or on a map with no size', () => {
    expect(riseFor({ x: 200, y: 306 }, SIZE, SHEET)).toBe(0);
    expect(riseFor({ x: 700, y: 600 }, { width: 1060, height: 690 }, { height: 324, left: 24, right: 396 })).toBe(0);
    expect(riseFor({ x: 200, y: 364 }, { width: 0, height: 0 }, SHEET)).toBe(0);
  });
});
