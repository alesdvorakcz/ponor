import { dive } from '../domain/diveFixture';
import { type PlaceKind } from '../domain/placePicker';
import { type Dive } from '../domain/types';

/**
 * **A logbook that counts how often its pairing is read** (#36): `size` dives, each counting the
 * reads of its `siteId` or `centerId`. It is how a suite holds "one pass over the logbook" without
 * a clock, since a timing test would be flaky.
 *
 * Every dive points at an id no catalogue row has, so nothing but the pairing ever reads that
 * column, and no row gains a dive from it.
 */
export function countedLogbook(kind: PlaceKind, size: number): { dives: Dive[]; reads: () => number } {
  let reads = 0;
  const column = kind === 'site' ? 'siteId' : 'centerId';
  const dives = Array.from({ length: size }, (_, i) => {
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
