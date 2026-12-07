import { dive } from './diveFixture';
import { pickerGroups, type PickerInput, type PickerPlace, type PlaceKind } from './placePicker';
import { foldedRegionNames } from './regions';
import { type Dive } from './types';

/**
 * **What the picker costs per keystroke, as a count rather than a clock** (#36).
 *
 * The picker pairs catalogue rows with the logbook on every keystroke. It used to walk the whole
 * logbook once per row — 5,000 sites and 1,000 dives measured 5.4 s per update on a simulator —
 * and now sorts the logbook once into a lookup and reuses it while the query changes. A timing
 * test would be flaky, so this counts how often each dive's pairing column is read instead: the
 * dives below point at ids no row has, so nothing but pairing ever reads them.
 *
 * Which rows land in which group is `placePicker.test.ts`' claim, and that file is unchanged by
 * #36 on purpose.
 */

const PLACES = 50;
const DIVES = 20;

const places: PickerPlace[] = Array.from({ length: PLACES }, (_, i) => ({
  id: `p${i}`,
  name: `Place ${i}`,
  country: 'CZ',
  latitude: null,
  longitude: null,
  createdBy: null,
  dirty: false,
  status: 'active',
  rejectedAt: null,
}));

/** Dives paired to ids the catalogue lacks, each counting reads of the kind's id column. */
function countedLogbook(kind: PlaceKind): { dives: Dive[]; reads: () => number } {
  let reads = 0;
  const column = kind === 'site' ? 'siteId' : 'centerId';
  const dives = Array.from({ length: DIVES }, (_, i) => {
    const d = dive();
    Object.defineProperty(d, column, {
      get() {
        reads += 1;
        return `absent-${i}`;
      },
    });
    return d;
  });
  return { dives, reads: () => reads };
}

const base = (kind: PlaceKind, dives: readonly Dive[]): PickerInput => ({
  kind,
  places,
  dives,
  query: '',
  selectedId: null,
  near: null,
  nearSite: null,
  viewer: { signedIn: false, userId: null },
  today: '2026-12-01',
  foldedRegionNames: new Map(),
});

it.each(['site', 'center'] as const)('reads each dive’s pairing once per logbook, not once per %s row', (kind) => {
  const { dives, reads } = countedLogbook(kind);
  pickerGroups(base(kind, dives));
  expect(reads()).toBeLessThanOrEqual(DIVES);
});

it.each(['site', 'center'] as const)('reuses the pairing while the %s query changes', (kind) => {
  const { dives, reads } = countedLogbook(kind);
  pickerGroups(base(kind, dives));
  const after = reads();
  pickerGroups({ ...base(kind, dives), query: 'pl' });
  pickerGroups({ ...base(kind, dives), query: 'place 1' });
  expect(reads()).toBe(after);
});

// Review Focus 1: a dive saved while the picker is open arrives as a new logbook array, and the
// pairing kept for the old one must not answer for it.
it.each(['site', 'center'] as const)('sees a dive logged while the %s picker is open', (kind) => {
  const { dives } = countedLogbook(kind);
  expect(pickerGroups(base(kind, dives)).find((g) => g.key === 'dived')).toBeUndefined();
  const there = kind === 'site' ? dive({ siteId: 'p0' }) : dive({ centerId: 'p0' });
  const groups = pickerGroups(base(kind, [...dives, there]));
  expect(groups.find((g) => g.key === 'dived')?.rows.map((r) => r.id)).toEqual(['p0']);
});

/**
 * **A region's name is folded once per region list, never per row or per keystroke** (#93's review).
 * Every place below is in the Red Sea and none is named after it, so a search that folded the region
 * name for each row whose own names miss would fold it once per place per keystroke — the repeated
 * fold #36 removed for the rows' own names. Counted on `normalize`, which `foldForMatching` calls
 * once per fold, for the one receiver only that region's name produces.
 */
it('folds a region’s name once, however many places and keystrokes search it', () => {
  const regionPlaces = places.map((p) => ({ ...p, regionId: 'r-red' }));
  const normalize = jest.spyOn(String.prototype, 'normalize');
  try {
    const folded = foldedRegionNames([
      {
        id: 'r-red',
        name: 'Red Sea',
        countries: [],
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-01T00:00:00.000Z',
        deletedAt: null,
      },
    ]);
    const input = { ...base('site', []), places: regionPlaces, foldedRegionNames: folded };
    // Queries that are not the region's name itself, so the one receiver counted below is the
    // region's own fold and never the query's.
    expect(pickerGroups({ ...input, query: 'red' })[0]?.rows).toHaveLength(PLACES);
    pickerGroups({ ...input, query: 'red s' });
    pickerGroups({ ...input, query: 'sea' });
    const regionFolds = normalize.mock.contexts.filter((receiver) => String(receiver) === 'red sea');
    expect(regionFolds).toHaveLength(1);
  } finally {
    normalize.mockRestore();
  }
});
