import Database from 'better-sqlite3';
import { eq } from 'drizzle-orm';
import fs from 'node:fs';
import path from 'node:path';

import * as catalogueModule from './catalogue';
import * as certificationsModule from './certifications';
import {
  adoptCertifications,
  applyPulledCertifications,
  clearCertificationDirtyFlags,
  createCertification,
  softDeleteCertification,
  tombstoneAllCertifications,
  updateCertification,
  wipeCertifications,
} from './certifications';
import {
  applyPulledDiveCenters,
  applyPulledDiveSites,
  clearDiveCenterDirtyFlags,
  clearDiveSiteDirtyFlags,
  createDiveCenter,
  createDiveSite,
  pendingDiveSites,
  wipeDiveCenters,
  wipeDiveSites,
} from './catalogue';
import {
  applyPulledRows,
  applyPushedRows,
  clearDirtyFlags,
  countPendingRows,
  onLocalWrite,
  pendingPage,
  stampLocalWrite,
  type PushableTable,
  type PushPage,
} from './dirty';
import * as diveSamplesModule from './diveSamples';
import {
  adoptDiveSamples,
  applyPulledDiveSamples,
  clearDiveSampleDirtyFlags,
  putDiveSamples,
  tombstoneAllDiveSamples,
  tombstoneDiveSamples,
  tombstoneSamplesOfDeletedDives,
  wipeDiveSamples,
} from './diveSamples';
import * as divesModule from './dives';
import {
  adoptDives,
  applyPulledDives,
  clearDiveDirtyFlags,
  createDive,
  getDive,
  pendingDives,
  reorderDivesForDate,
  repointDivesToSurvivors,
  softDeleteDive,
  tombstoneAllDives,
  updateDive,
  wipeDives,
} from './dives';
import * as gearItemsModule from './gearItems';
import * as placeVersionsModule from './placeVersions';
import {
  adoptGearItems,
  applyPulledGearItems,
  clearGearItemDirtyFlags,
  createGearItem,
  softDeleteGearItem,
  tombstoneAllGearItems,
  updateGearItem,
  wipeGearItems,
} from './gearItems';
import { certifications, diveCenters, diveSamples, diveSites, dives, gearItems, placeVersions } from './schema';
import { createTestDb, type TestDb } from './testDb';

/**
 * DESIGN.md §7.1's dirty flag, and the one property that matters about it: **you cannot write
 * without setting it, and you cannot set it without writing.**
 *
 * Every failure this file is aimed at is silent. A write path that forgets the flag is a row
 * that never reaches the server, on one device, raising nothing, possibly for months — the
 * dive is on screen, the save succeeded, the app says nothing is wrong. A no-op write that
 * *sets* it pushes an unchanged row and lets the server restamp `updated_at`, which under
 * §7's whole-row last-write-wins is the device that did nothing beating the device that did
 * something. A pulled row that arrives flagged pushes itself straight back. None of the three
 * is visible in a diff, a screen, a log or a lint.
 *
 * So this file does three things a review cannot:
 *
 *   1. **Enumerates every write path from the module's own exports** and requires each to be
 *      classified — a write that flags, a write that clears, or neither with a reason. A new
 *      export is red until somebody says which it is, so M2e adding a writer to one of these
 *      owners cannot quietly add an unflagged one.
 *   2. **Exercises each classified write against a real database**, from a row the harness
 *      has itself put into the opposite state — so "it ended up dirty" can only be the write
 *      under test, never left over from the create that set it up.
 *   3. **Holds the two halves of "every write sets it" structurally**: an INSERT that omits
 *      the flag does not compile (the column is NOT NULL with no Drizzle default, and the
 *      `@ts-expect-error` block below is what makes that falsifiable), and every UPDATE an
 *      owner issues is swept out of its source and required to carry the stamp — which is
 *      what catches a second write inside a function whose first write is the one an exercise
 *      looks at.
 */

let db: TestDb;
beforeEach(() => {
  db = createTestDb();
});

/** Long enough for `new Date().toISOString()` to move — the repositories' own `tick`. */
const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

/** The flag as the column actually holds it, read past every repository that might mask it. */
async function isDirty(table: PushableTable, id: string): Promise<boolean> {
  const rows = await db.select({ dirty: table.dirty }).from(table).where(eq(table.id, id));
  const row = rows.at(0);
  if (row === undefined) throw new Error(`no row ${id}`);
  return row.dirty === true;
}

/** Puts a row into a state by hand, bypassing every rule this file is testing. */
async function setFlag(table: PushableTable, id: string, dirty: boolean): Promise<void> {
  await db
    .update(table)
    .set({ dirty } as Record<string, unknown>)
    .where(eq(table.id, id));
}

interface Subject {
  readonly table: PushableTable;
  readonly id: string;
  /** The clock as it stood when the subject was prepared — what a flag-clearing write needs. */
  readonly updatedAt?: string;
}

/**
 * How one export of an owner module treats the flag.
 *
 * `leaves: 'dirty'` is a write a diver made and the server has not seen. `leaves: 'clean'` is
 * the other direction — the flag coming off a row that has been sent, or a row that arrived
 * from the server and was never this device's to send. `reads` is everything that is not a
 * write at all, and it carries a reason so that reclassifying a writer as a reader is a
 * sentence somebody has to write rather than a line somebody deletes.
 *
 * `erases` is M2g's third answer, and it is a write with no flag to have an opinion about:
 * §7.4's sign-out takes the row away entirely. It carries a reason for `reads`' reason, and
 * it is **exercised** rather than merely declared — the block at the bottom of this file
 * requires each one to leave its table empty, so filing a writer as an erase does not buy
 * anybody a free pass.
 */
type WritePath =
  | {
      readonly leaves: 'dirty' | 'clean';
      /** Prepares the row the write acts on. Omitted where the write creates its own. */
      readonly given?: (database: TestDb) => Promise<Subject>;
      readonly when: (database: TestDb, given: Subject | null) => Promise<Subject>;
    }
  | {
      readonly erases: string;
      readonly table: PushableTable;
      readonly seed: (database: TestDb) => Promise<unknown>;
      /** Named `erase` rather than `when` so the three arms stay tellable apart by their keys:
       * two arms with a `when` of different shapes leaves an object literal with nothing to
       * pick an arm by, and every callback in the file loses its parameter types. */
      readonly erase: (database: TestDb) => Promise<void>;
    }
  | { readonly reads: string };

const aDive = async (database: TestDb): Promise<Subject> => {
  const dive = await createDive(database, { date: '2026-08-16' });
  return { table: dives, id: dive.id, updatedAt: dive.updatedAt };
};

const aSite = async (database: TestDb): Promise<Subject> => {
  const site = await createDiveSite(database, { name: 'Blue Hole' }, 'pending');
  return { table: diveSites, id: site.id, updatedAt: site.updatedAt };
};

const aCard = async (database: TestDb): Promise<Subject> => {
  const card = await createCertification(database, { agency: 'PADI', course: 'Rescue Diver' });
  return { table: certifications, id: card.id, updatedAt: card.updatedAt };
};

const aGearItem = async (database: TestDb): Promise<Subject> => {
  const item = await createGearItem(database, { name: 'Big Blue', type: 'torch' });
  return { table: gearItems, id: item.id, updatedAt: item.updatedAt };
};

const aPlaceVersion = async (database: TestDb): Promise<Subject> => {
  await placeVersionsModule.saveOwnChanges(database, 'site', 'place-1', { name: 'Mine' }, { name: 'Blue Hole' } as never);
  const [row] = await database.select().from(placeVersions);
  if (row === undefined) throw new Error('the version was not written');
  return { table: placeVersions, id: row.id, updatedAt: row.updatedAt };
};

const aCenter = async (database: TestDb): Promise<Subject> => {
  const centre = await createDiveCenter(database, { name: 'Aquarius' }, 'pending');
  return { table: diveCenters, id: centre.id, updatedAt: centre.updatedAt };
};

/** The subject as the harness prepared it, or a loud failure — never a silently skipped case. */
function required(given: Subject | null): Subject {
  if (given === null) throw new Error('this write path declares a `given` and did not get one');
  return given;
}

/**
 * A dive as a pull would deliver it, built out of a real row so that every column is present
 * and the shape cannot drift from the schema — and given an id this database has never seen,
 * because the insert branch is where the flag has to be written explicitly. On an UPDATE a
 * forgotten `dirty` would inherit whatever the row already held; on an INSERT it falls back to
 * the SQL column default, which is `1` (see the 0001 migration), so a pull that stopped saying
 * `false` would arrive dirty and push itself straight back.
 */
async function pulledDive(database: TestDb, id: string) {
  const seed = await createDive(database, { date: '2026-08-16', maxDepthM: 18 });
  const { dirty: _flag, ...row } = seed;
  return { ...row, id, updatedAt: '2099-01-01T00:00:00.000Z' };
}

const DIVES: Record<keyof typeof divesModule, WritePath> = {
  createDive: {
    leaves: 'dirty',
    when: async (database) => {
      const dive = await createDive(database, { date: '2026-08-16', maxDepthM: 18 });
      return { table: dives, id: dive.id };
    },
  },
  updateDive: {
    leaves: 'dirty',
    given: aDive,
    when: async (database, given) => {
      const subject = required(given);
      await updateDive(database, subject.id, { notes: 'thermocline at 14 m' });
      return subject;
    },
  },
  reorderDivesForDate: {
    leaves: 'dirty',
    given: aDive,
    when: async (database, given) => {
      const subject = required(given);
      // A second untimed dive on the same date, so the reorder has two ids to renumber. Only
      // the first is the subject; the harness cleaned it, and this write has to flag it again.
      const second = await createDive(database, { date: '2026-08-16' });
      await setFlag(dives, second.id, false);
      await reorderDivesForDate(database, '2026-08-16', [second.id, subject.id]);
      return subject;
    },
  },
  softDeleteDive: {
    leaves: 'dirty',
    given: aDive,
    when: async (database, given) => {
      const subject = required(given);
      await softDeleteDive(database, subject.id);
      return subject;
    },
  },
  clearDiveDirtyFlags: {
    leaves: 'clean',
    given: aDive,
    when: async (database, given) => {
      const subject = required(given);
      await clearDiveDirtyFlags(database, [{ id: subject.id, updatedAt: subject.updatedAt ?? '' }]);
      return subject;
    },
  },
  tombstoneAllDives: {
    // §7.4's start over. It is a soft delete of every live dive at once, so it leaves the row
    // exactly where `softDeleteDive` leaves one — dirty, because the deletion has to reach the
    // account or the next pull hands the logbook straight back.
    leaves: 'dirty',
    given: aDive,
    when: async (database, given) => {
      const subject = required(given);
      await tombstoneAllDives(database, stampLocalWrite());
      return subject;
    },
  },
  adoptDives: {
    leaves: 'dirty',
    given: aDive,
    when: async (database, given) => {
      const subject = required(given);
      await adoptDives(database);
      return subject;
    },
  },
  applyPulledDives: {
    leaves: 'clean',
    when: async (database) => {
      await applyPulledDives(database, [await pulledDive(database, 'pulled-dive')]);
      return { table: dives, id: 'pulled-dive' };
    },
  },
  wipeDives: {
    erases: '§7.4\u2019s sign-out: the row goes, so there is no flag left to have a state.',
    table: dives,
    seed: aDive,
    erase: (database) => wipeDives(database),
  },
  repointDivesToSurvivors: {
    // §5's merge, reaching the dive that pointed at the folded row (M2r). It is a WRITE and it
    // must flag: the rewrite exists nowhere but this phone until it goes up, and an unflagged
    // one would be silently undone by the server's stale copy on the very next pull (§7.2's
    // third rule, db/dirty.ts). It goes through `updateDive`, so what this exercises is that
    // the repair really does take that path rather than issuing a write of its own.
    leaves: 'dirty',
    given: async (database) => {
      const dive = await createDive(database, { date: '2026-08-16', siteId: 'folded' });
      return { table: dives, id: dive.id, updatedAt: dive.updatedAt };
    },
    when: async (database, given) => {
      const subject = required(given);
      await repointDivesToSurvivors(database, {
        sites: new Map([['folded', 'survivor']]),
        centers: new Map(),
      });
      return subject;
    },
  },
  liveDives: { reads: 'The tombstone filter (db/tombstone.ts), not a write.' },
  countPendingDives: { reads: 'Counts the push set \u2014 reads the flag, never moves it.' },
  toDives: { reads: 'Rows to sorted domain dives — a mapper over what a read returned.' },
  getDive: { reads: 'A read.' },
  diveRowsQuery: { reads: 'A query builder for useLiveQuery.' },
  anyDiveQuery: { reads: 'A query builder for useLiveQuery: one id, or none.' },
  listDives: { reads: 'A read.' },
  pendingDives: { reads: 'The push set — reads the flag, never moves it.' },
};

/** `pulledDive` for a certification. */
async function pulledCard(database: TestDb, id: string) {
  const seed = await createCertification(database, { agency: 'SSI', course: 'Open Water' });
  const { dirty: _flag, ...row } = seed;
  return { ...row, id, updatedAt: '2099-01-01T00:00:00.000Z' };
}

const CERTIFICATIONS: Record<keyof typeof certificationsModule, WritePath> = {
  createCertification: {
    leaves: 'dirty',
    when: async (database) => {
      const card = await createCertification(database, { agency: 'PADI' });
      return { table: certifications, id: card.id };
    },
  },
  updateCertification: {
    leaves: 'dirty',
    given: aCard,
    when: async (database, given) => {
      const subject = required(given);
      await updateCertification(database, subject.id, { cardNumber: '1234567' });
      return subject;
    },
  },
  softDeleteCertification: {
    leaves: 'dirty',
    given: aCard,
    when: async (database, given) => {
      const subject = required(given);
      await softDeleteCertification(database, subject.id);
      return subject;
    },
  },
  clearCertificationDirtyFlags: {
    leaves: 'clean',
    given: aCard,
    when: async (database, given) => {
      const subject = required(given);
      await clearCertificationDirtyFlags(database, [
        { id: subject.id, updatedAt: subject.updatedAt ?? '' },
      ]);
      return subject;
    },
  },
  tombstoneAllCertifications: {
    // §7.4's start over, for the wallet — `tombstoneAllDives` above carries the reasoning.
    leaves: 'dirty',
    given: aCard,
    when: async (database, given) => {
      const subject = required(given);
      await tombstoneAllCertifications(database, stampLocalWrite());
      return subject;
    },
  },
  adoptCertifications: {
    leaves: 'dirty',
    given: aCard,
    when: async (database, given) => {
      const subject = required(given);
      await adoptCertifications(database);
      return subject;
    },
  },
  applyPulledCertifications: {
    leaves: 'clean',
    when: async (database) => {
      await applyPulledCertifications(database, [await pulledCard(database, 'pulled-card')]);
      return { table: certifications, id: 'pulled-card' };
    },
  },
  wipeCertifications: {
    erases: '\u00a77.4\u2019s sign-out: the row goes, so there is no flag left to have a state.',
    table: certifications,
    seed: aCard,
    erase: (database) => wipeCertifications(database),
  },
  getCertification: { reads: 'A read.' },
  countPendingCertifications: { reads: 'Counts the push set \u2014 reads the flag, never moves it.' },
  certificationRowsQuery: { reads: 'A query builder for useLiveQuery.' },
  toCertifications: { reads: 'Rows to sorted domain certifications \u2014 a mapper.' },
  listCertifications: { reads: 'A read.' },
  pendingCertifications: { reads: 'The push set \u2014 reads the flag, never moves it.' },
};

/** `pulledDive` for a gear item (#58). */
async function pulledGearItem(database: TestDb, id: string) {
  const seed = await createGearItem(database, { name: 'Hydros', type: 'bcd' });
  const { dirty: _flag, ...row } = seed;
  return { ...row, id, updatedAt: '2099-01-01T00:00:00.000Z' };
}

/** The diver's own gear (#58) — `CERTIFICATIONS`' matrix one table over, write for write. */
const GEAR_ITEMS: Record<keyof typeof gearItemsModule, WritePath> = {
  createGearItem: {
    leaves: 'dirty',
    when: async (database) => {
      const item = await createGearItem(database, { type: 'mask' });
      return { table: gearItems, id: item.id };
    },
  },
  updateGearItem: {
    // Retiring is this write too, so it is the edit exercised here.
    leaves: 'dirty',
    given: aGearItem,
    when: async (database, given) => {
      const subject = required(given);
      await updateGearItem(database, subject.id, { retiredAt: '2026-12-01T09:00:00.000Z' });
      return subject;
    },
  },
  softDeleteGearItem: {
    leaves: 'dirty',
    given: aGearItem,
    when: async (database, given) => {
      const subject = required(given);
      await softDeleteGearItem(database, subject.id);
      return subject;
    },
  },
  clearGearItemDirtyFlags: {
    leaves: 'clean',
    given: aGearItem,
    when: async (database, given) => {
      const subject = required(given);
      await clearGearItemDirtyFlags(database, [{ id: subject.id, updatedAt: subject.updatedAt ?? '' }]);
      return subject;
    },
  },
  tombstoneAllGearItems: {
    // §7.4's start over, for the gear list — `tombstoneAllDives` above carries the reasoning.
    leaves: 'dirty',
    given: aGearItem,
    when: async (database, given) => {
      const subject = required(given);
      await tombstoneAllGearItems(database, stampLocalWrite());
      return subject;
    },
  },
  adoptGearItems: {
    leaves: 'dirty',
    given: aGearItem,
    when: async (database, given) => {
      const subject = required(given);
      await adoptGearItems(database);
      return subject;
    },
  },
  applyPulledGearItems: {
    leaves: 'clean',
    when: async (database) => {
      await applyPulledGearItems(database, [await pulledGearItem(database, 'pulled-item')]);
      return { table: gearItems, id: 'pulled-item' };
    },
  },
  wipeGearItems: {
    erases: '\u00a77.4\u2019s sign-out: the row goes, so there is no flag left to have a state.',
    table: gearItems,
    seed: aGearItem,
    erase: (database) => wipeGearItems(database),
  },
  getGearItem: { reads: 'A read.' },
  countPendingGearItems: { reads: 'Counts the push set \u2014 reads the flag, never moves it.' },
  gearItemRowsQuery: { reads: 'A query builder for useLiveQuery.' },
  gearUseRowsQuery: { reads: 'A query builder for useLiveQuery, over the live dives.' },
  toGearItems: { reads: 'Rows to sorted domain gear items \u2014 a mapper.' },
  listGearItems: { reads: 'A read.' },
  pendingGearItems: { reads: 'The push set \u2014 reads the flag, never moves it.' },
};

/** `pulledGearItem` for a place version (#55). */
async function pulledPlaceVersion(database: TestDb, id: string) {
  const seed = await aPlaceVersion(database);
  const [row] = await database.select().from(placeVersions).where(eq(placeVersions.id, seed.id));
  const { dirty: _flag, ...rest } = row as typeof placeVersions.$inferSelect;
  return { ...rest, id, updatedAt: '2099-01-01T00:00:00.000Z' };
}

/** The diver's own versions of public places (#55) — `GEAR_ITEMS`' matrix one table over. */
const PLACE_VERSIONS: Record<keyof typeof placeVersionsModule, WritePath> = {
  saveOwnChanges: {
    leaves: 'dirty',
    when: async (database) => {
      await placeVersionsModule.saveOwnChanges(database, 'site', 'place-1', { name: 'Mine' }, { name: 'Blue Hole' } as never);
      return { table: placeVersions, id: 'place-1' };
    },
  },
  dropOwnField: {
    // Taking the last field back is the tombstone, which is also a write that must flag.
    leaves: 'dirty',
    given: aPlaceVersion,
    when: async (database, given) => {
      const subject = required(given);
      await placeVersionsModule.dropOwnField(database, 'site', subject.id, 'name');
      return subject;
    },
  },
  clearPlaceVersionDirtyFlags: {
    leaves: 'clean',
    given: aPlaceVersion,
    when: async (database, given) => {
      const subject = required(given);
      await placeVersionsModule.clearPlaceVersionDirtyFlags(database, [{ id: subject.id, updatedAt: subject.updatedAt ?? '' }]);
      return subject;
    },
  },
  tombstoneAllPlaceVersions: {
    leaves: 'dirty',
    given: aPlaceVersion,
    when: async (database, given) => {
      const subject = required(given);
      await placeVersionsModule.tombstoneAllPlaceVersions(database, stampLocalWrite());
      return subject;
    },
  },
  adoptPlaceVersions: {
    leaves: 'dirty',
    given: aPlaceVersion,
    when: async (database, given) => {
      const subject = required(given);
      await placeVersionsModule.adoptPlaceVersions(database);
      return subject;
    },
  },
  applyPulledPlaceVersions: {
    leaves: 'clean',
    when: async (database) => {
      await placeVersionsModule.applyPulledPlaceVersions(database, [await pulledPlaceVersion(database, 'pulled-version')]);
      return { table: placeVersions, id: 'pulled-version' };
    },
  },
  wipePlaceVersions: {
    erases: '\u00a77.4\u2019s sign-out: the row goes, so there is no flag left to have a state.',
    table: placeVersions,
    seed: aPlaceVersion,
    erase: (database) => placeVersionsModule.wipePlaceVersions(database),
  },
  getOwnVersion: { reads: 'A read.' },
  listOwnVersions: { reads: 'A read.' },
  listHeldVersions: { reads: 'A read.' },
  placeVersionRowsQuery: { reads: 'A query builder for useLiveQuery.' },
  toOwnVersions: { reads: 'Rows to domain versions \u2014 a mapper.' },
  countPendingPlaceVersions: { reads: 'Counts the push set \u2014 reads the flag, never moves it.' },
  hasUnsentVersion: { reads: 'Whether one place\u2019s version is in the push set \u2014 reads the flag, never moves it.' },
  pendingPlaceVersions: { reads: 'The push set \u2014 reads the flag, never moves it.' },
};

/** A live series, prepared past every rule under test \u2014 `aDive`/`aCard`'s counterpart for the
 * sixth synced table. `putDiveSamples` does not return the row it wrote (unlike `createDive`
 * and `createCertification`), so its `updatedAt` is read back rather than taken off a result. */
const aSeries = async (database: TestDb): Promise<Subject> => {
  await putDiveSamples(database, 'dive-a', [[0, 1.27, 27.7, 188.9]]);
  const [row] = await database.select().from(diveSamples).where(eq(diveSamples.id, 'dive-a'));
  if (row === undefined) throw new Error('putDiveSamples did not create a row');
  return { table: diveSamples, id: row.id, updatedAt: row.updatedAt };
};

const DIVE_SAMPLES: Record<keyof typeof diveSamplesModule, WritePath> = {
  // The one write path that is both a create and an update (\u00a76's docblock on `diveSamples`:
  // "an upsert on the dive's own id \u2026 re-importing the same file must not produce a second
  // series"), classified once rather than twice \u2014 there is no separate insert/update branch
  // in the code for the flag to disagree between, and `diveSamples.test.ts` already exercises
  // both the fresh-write and the re-import shapes of this one function.
  putDiveSamples: {
    leaves: 'dirty',
    when: async (database) => {
      await putDiveSamples(database, 'dive-1', [[0, 1.27, 27.7, 188.9]]);
      return { table: diveSamples, id: 'dive-1' };
    },
  },
  tombstoneDiveSamples: {
    // \u00a77's tombstone for a profile \u2014 `softDeleteDive`'s shape, one row at a time by the dive's
    // own id rather than by a generated one, since that id IS the dive's.
    leaves: 'dirty',
    given: aSeries,
    when: async (database, given) => {
      const subject = required(given);
      await tombstoneDiveSamples(database, subject.id);
      return subject;
    },
  },
  tombstoneSamplesOfDeletedDives: {
    // #9's sweep after a pull: a live profile beside a dive this device holds as deleted.
    // Dirty, because the server may still hold the live copy and has to hear of the delete.
    leaves: 'dirty',
    given: async (database) => {
      const dive = await createDive(database, { date: '2026-08-16' });
      await putDiveSamples(database, dive.id, [[0, 1.27, 27.7, 188.9]]);
      await database.update(dives).set({ deletedAt: '2026-09-02T09:00:00.000Z' }).where(eq(dives.id, dive.id));
      const [row] = await database.select().from(diveSamples).where(eq(diveSamples.id, dive.id));
      if (row === undefined) throw new Error('putDiveSamples did not create a row');
      return { table: diveSamples, id: row.id, updatedAt: row.updatedAt };
    },
    when: async (database, given) => {
      const subject = required(given);
      await tombstoneSamplesOfDeletedDives(database);
      return subject;
    },
  },
  clearDiveSampleDirtyFlags: {
    leaves: 'clean',
    given: aSeries,
    when: async (database, given) => {
      const subject = required(given);
      await clearDiveSampleDirtyFlags(database, [{ id: subject.id, updatedAt: subject.updatedAt ?? '' }]);
      return subject;
    },
  },
  tombstoneAllDiveSamples: {
    // \u00a77.4's start over, for series \u2014 `tombstoneAllDives` above carries the reasoning, and
    // `cloud/sync.ts`'s `SYNCED_TABLES` entry is why a series is swept at all: it has no life
    // apart from the dive it belongs to.
    leaves: 'dirty',
    given: aSeries,
    when: async (database, given) => {
      const subject = required(given);
      await tombstoneAllDiveSamples(database, stampLocalWrite());
      return subject;
    },
  },
  adoptDiveSamples: {
    leaves: 'dirty',
    given: aSeries,
    when: async (database, given) => {
      const subject = required(given);
      await adoptDiveSamples(database);
      return subject;
    },
  },
  applyPulledDiveSamples: {
    leaves: 'clean',
    when: async (database) => {
      await applyPulledDiveSamples(database, [
        {
          id: 'pulled-dive-samples',
          series: [[0, 5.5, 21, 200]],
          createdAt: '2026-08-16T00:00:00.000Z',
          updatedAt: '2099-01-01T00:00:00.000Z',
          deletedAt: null,
        },
      ]);
      return { table: diveSamples, id: 'pulled-dive-samples' };
    },
  },
  wipeDiveSamples: {
    erases: '\u00a77.4\u2019s sign-out: the row goes, so there is no flag left to have a state.',
    table: diveSamples,
    seed: aSeries,
    erase: (database) => wipeDiveSamples(database),
  },
  diveSampleRowsQuery: { reads: 'A query builder for useLiveQuery \u2014 one dive\u2019s series.' },
  everyDiveSampleRowsQuery: {
    reads: 'A query builder for useLiveQuery \u2014 every live series, not one dive\u2019s '
      + '(Task 6\u2019s row sparkline).',
  },
  toDiveSamples: {
    reads: 'Rows to a drawable series \u2014 no database at all, and the rule that an absent row '
      + 'and an empty series are one answer.',
  },
  toDiveSampleShapes: {
    reads: 'Rows to a per-dive map of drawable series \u2014 the same rule as toDiveSamples, as '
      + 'the Map idiom (Task 6\u2019s row sparkline).',
  },
  getDiveSamples: { reads: 'A read.' },
  listDiveSamples: { reads: 'A read \u2014 every live series at once, for \u00a78\u2019s JSON export.' },
  pendingDiveSamples: { reads: 'The push set \u2014 reads the flag, never moves it.' },
  countPendingDiveSamples: { reads: 'Counts the push set \u2014 reads the flag, never moves it.' },
};

/** A server row for a site, in the shape `pull_changes` renders (M2b's `sync_site`). */
const pulledSite = (id: string, updatedAt: string) => ({
  id,
  name: 'Blue Hole',
  country: 'EG',
  latitude: 27.85,
  longitude: 34.31,
  salinity: 'salt' as const,
  waterBody: 'ocean' as const,
  entry: ['shore' as const],
  maxDepthM: 130,
  siteTypes: [],
  suitableFor: null,
  altNames: [],
  description: null,
  wreckName: null,
  wreckSunkYear: null,
  altitudeM: null,
  regionId: null,
  minDepthM: null,
  research: null,
  notice: null,
  source: null,
  rejectedAt: null,
  rejectionNote: null,
  createdBy: 'e5b0…',
  status: 'active' as const,
  mergedInto: null,
  createdAt: '2026-08-16T00:00:00.000Z',
  updatedAt,
  deletedAt: null,
});

const pulledCenter = (id: string, updatedAt: string) => ({
  id,
  name: 'Aquarius',
  country: 'EG',
  latitude: 27.85,
  longitude: 34.31,
  website: 'https://example.test',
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
  createdBy: 'e5b0…',
  status: 'active' as const,
  mergedInto: null,
  createdAt: '2026-08-16T00:00:00.000Z',
  updatedAt,
  deletedAt: null,
});

const CATALOGUE: Record<keyof typeof catalogueModule, WritePath> = {
  createDiveSite: {
    leaves: 'dirty',
    when: async (database) => {
      const site = await createDiveSite(database, { name: 'Shark Point' }, 'pending');
      return { table: diveSites, id: site.id };
    },
  },
  createDiveCenter: {
    leaves: 'dirty',
    when: async (database) => {
      const centre = await createDiveCenter(database, { name: 'Emperor' }, 'pending');
      return { table: diveCenters, id: centre.id };
    },
  },
  // #54: an edit and a sharing change are local writes of a synced row like any other.
  updateDiveSite: {
    leaves: 'dirty',
    when: async (database) => {
      const site = await createDiveSite(database, { name: 'Shark Point' }, 'private');
      await clearDiveSiteDirtyFlags(database, [{ id: site.id, updatedAt: site.updatedAt }]);
      await catalogueModule.updateDiveSite(database, site.id, { name: 'Shark Pt' }, null);
      return { table: diveSites, id: site.id };
    },
  },
  updateDiveCenter: {
    leaves: 'dirty',
    when: async (database) => {
      const centre = await createDiveCenter(database, { name: 'Emperor' }, 'private');
      await clearDiveCenterDirtyFlags(database, [{ id: centre.id, updatedAt: centre.updatedAt }]);
      await catalogueModule.updateDiveCenter(database, centre.id, { name: 'Emperor 2' }, null);
      return { table: diveCenters, id: centre.id };
    },
  },
  setPlaceSharing: {
    leaves: 'dirty',
    when: async (database) => {
      const site = await createDiveSite(database, { name: 'Shark Point' }, 'private');
      await clearDiveSiteDirtyFlags(database, [{ id: site.id, updatedAt: site.updatedAt }]);
      await catalogueModule.setPlaceSharing(database, 'site', site.id, 'pending');
      return { table: diveSites, id: site.id };
    },
  },
  applyPulledDiveSites: {
    leaves: 'clean',
    when: async (database) => {
      await applyPulledDiveSites(database, [pulledSite('pulled-site', '2099-01-01T00:00:00.000Z')]);
      return { table: diveSites, id: 'pulled-site' };
    },
  },
  applyPulledDiveCenters: {
    leaves: 'clean',
    when: async (database) => {
      await applyPulledDiveCenters(database, [pulledCenter('pulled-center', '2099-01-01T00:00:00.000Z')]);
      return { table: diveCenters, id: 'pulled-center' };
    },
  },
  wipeDiveSites: {
    erases: '\u00a77.4\u2019s sign-out: the row goes, so there is no flag left to have a state.',
    table: diveSites,
    seed: aSite,
    erase: (database) => wipeDiveSites(database),
  },
  wipeDiveCenters: {
    erases: '\u00a77.4\u2019s sign-out: the row goes, so there is no flag left to have a state.',
    table: diveCenters,
    seed: aCenter,
    erase: (database) => wipeDiveCenters(database),
  },
  clearDiveSiteDirtyFlags: {
    leaves: 'clean',
    given: aSite,
    when: async (database, given) => {
      const subject = required(given);
      await clearDiveSiteDirtyFlags(database, [
        { id: subject.id, updatedAt: subject.updatedAt ?? '' },
      ]);
      return subject;
    },
  },
  clearDiveCenterDirtyFlags: {
    leaves: 'clean',
    given: aCenter,
    when: async (database, given) => {
      const subject = required(given);
      await clearDiveCenterDirtyFlags(database, [
        { id: subject.id, updatedAt: subject.updatedAt ?? '' },
      ]);
      return subject;
    },
  },
  diveSiteRowsQuery: { reads: 'A query builder for useLiveQuery.' },
  diveCenterRowsQuery: { reads: 'A query builder for useLiveQuery.' },
  diveSiteRowQuery: { reads: 'A query builder for useLiveQuery — one row by id.' },
  diveCenterRowQuery: { reads: 'A query builder for useLiveQuery — one row by id.' },
  listDiveSites: { reads: 'A read, with the diver\u2019s versions laid over it (#55).' },
  listDiveCenters: { reads: 'A read, with the diver\u2019s versions laid over it (#55).' },
  listHeldDiveSites: { reads: 'A read of the rows as held, for the export (#55).' },
  listHeldDiveCenters: { reads: 'A read of the rows as held, for the export (#55).' },
  getDiveSite: { reads: 'A read, with the diver\u2019s version laid over it (#55).' },
  getDiveCenter: { reads: 'A read, with the diver\u2019s version laid over it (#55).' },
  pendingDiveSites: { reads: 'The push set — reads the flag, never moves it.' },
  pendingDiveCenters: { reads: 'The push set — reads the flag, never moves it.' },
  countPendingDiveSites: { reads: 'Counts the push set — reads the flag, never moves it.' },
  countPendingDiveCenters: { reads: 'Counts the push set — reads the flag, never moves it.' },
  diveSiteMergeTargets: {
    reads: 'Where §5\u2019s merges send a dive — a read of `status`/`merged_into`, and the one '
      + 'read here that skips `pickable` on purpose. It writes nothing; `db/dives.ts`\u2019s '
      + '`repointDivesToSurvivors` is the write that acts on its answer.',
  },
  diveCenterMergeTargets: { reads: 'The same read for centres, which §5 merges in the same breath.' },
};

const OWNERS: Record<string, { module: Record<string, unknown>; paths: Record<string, WritePath> }> = {
  'db/dives.ts': { module: divesModule, paths: DIVES },
  'db/certifications.ts': { module: certificationsModule, paths: CERTIFICATIONS },
  'db/gearItems.ts': { module: gearItemsModule, paths: GEAR_ITEMS },
  'db/placeVersions.ts': { module: placeVersionsModule, paths: PLACE_VERSIONS },
  'db/diveSamples.ts': { module: diveSamplesModule, paths: DIVE_SAMPLES },
  'db/catalogue.ts': { module: catalogueModule, paths: CATALOGUE },
};

type FlagPath = Extract<WritePath, { leaves: 'dirty' | 'clean' }>;
type ErasePath = Extract<WritePath, { erases: string }>;

const writePaths = Object.entries(OWNERS).flatMap(([owner, { paths }]) =>
  Object.entries(paths).flatMap(([name, path_]) =>
    'leaves' in path_ ? [[`${owner} ${name}`, path_] as FlagPath extends never ? never : [string, FlagPath]] : [],
  ),
);

const erasePaths = Object.entries(OWNERS).flatMap(([owner, { paths }]) =>
  Object.entries(paths).flatMap(([name, path_]) =>
    'erases' in path_ ? [[`${owner} ${name}`, path_] as [string, ErasePath]] : [],
  ),
);

describe('every write path is classified, and the classification is exhaustive (§4.1, §7.1)', () => {
  it.each(Object.keys(OWNERS))('%s classifies every one of its exports', (owner) => {
    const entry = OWNERS[owner];
    if (entry === undefined) throw new Error(`no owner ${owner}`);
    // Read from the module object, not from a list here: an export added by a later task —
    // M2e's "mark every row dirty at sign-in" (§7.4) is the one already owed — turns this red
    // until it is placed. A write path nobody classified is a write path nobody exercised.
    expect(Object.keys(entry.paths).sort()).toEqual(Object.keys(entry.module).sort());
    expect(Object.keys(entry.module).length).toBeGreaterThan(4);
  });

  it('floors how many write paths each owner has, so one cannot be filed as a read', () => {
    // Classification is only as good as its floor. Nothing above stops somebody moving
    // `createDive` into the `reads` half with a plausible sentence — and it would then simply
    // never be exercised, which is a green suite that has stopped checking the thing it is
    // named after. These are today's counts, and they go UP by a deliberate edit.
    const FLOORS: Record<string, number> = {
      // create · update · reorder · soft-delete · clear · adopt · apply-pulled · repoint ·
      // tombstone-all (M3j)
      'db/dives.ts': 9,
      // create · update · soft-delete · clear · adopt · apply-pulled (M3b) · tombstone-all
      'db/certifications.ts': 7,
      // the same seven, for the gear list (#58)
      'db/gearItems.ts': 7,
      // save · drop a field · clear · tombstone-all · adopt · apply-pulled (#55)
      'db/placeVersions.ts': 6,
      // put (create+update in one) · tombstone · clear · adopt · apply-pulled · tombstone-all ·
      // tombstone the profiles of deleted dives (#9)
      'db/diveSamples.ts': 7,
      // create ×2 · update ×2 · set sharing (#54) · apply-pulled ×2 · clear ×2 — no adopt since #28: adoption no longer visits the
      // catalogue (a guest's own places are already dirty; the rest are the community's). A
      // deliberate decrease, not a lost write path.
      'db/catalogue.ts': 9,
    };
    expect(Object.keys(FLOORS).sort()).toEqual(Object.keys(OWNERS).sort());
    for (const [owner, floor] of Object.entries(FLOORS)) {
      expect(`${owner}: ${writePaths.filter(([name]) => name.startsWith(owner)).length}`).toBe(
        `${owner}: ${floor}`,
      );
    }
    // 38 until #28 took the catalogue's two adopt paths away, and 45 with #55's six (five flag paths and the erase).
    expect(writePaths.length).toBe(45);

    // §7.4's erases, counted the same way and for the same reason: one filed as a read would
    // never be run, and a sign-out that quietly left a table behind is a device holding one
    // person's logbook after they have gone.
    // dives · cards · gear · place versions (#55) · series · sites · centres
    expect(erasePaths.length).toBe(7);

    // And a read is classified with a reason, not with an empty string.
    for (const { paths } of Object.values(OWNERS)) {
      for (const path_ of Object.values(paths)) {
        if ('reads' in path_) expect(path_.reads.trim().length).toBeGreaterThan(5);
      }
    }
  });
});

describe('§7.4\u2019s erases really erase, exercised against a real database', () => {
  it.each(erasePaths)('%s', async (_name, path_) => {
    // Seeded first, and the count is checked before as well as after: a `delete` against an
    // empty table passes trivially, which would make every one of these a check that cannot
    // fail — the fourth such finding in five tasks.
    await path_.seed(db);
    expect((await db.select({ id: path_.table.id }).from(path_.table)).length).toBeGreaterThan(0);

    await path_.erase(db);

    expect(await db.select({ id: path_.table.id }).from(path_.table)).toEqual([]);
  });
});

describe('what each write does to the flag, exercised against a real database (§7.1)', () => {
  it.each(writePaths)('%s', async (_name, path_) => {
    const given = path_.given ? await path_.given(db) : null;

    // The row starts in the OPPOSITE state to the one being claimed, and that is what makes
    // the assertion mean anything: a `createDive` that flags would otherwise carry every
    // later write in its module, and a `clear` would pass against a row that was never dirty.
    if (given !== null) {
      await setFlag(given.table, given.id, path_.leaves !== 'dirty');
      expect(await isDirty(given.table, given.id)).toBe(path_.leaves !== 'dirty');
      await tick();
    }

    const subject = await path_.when(db, given);
    expect(await isDirty(subject.table, subject.id)).toBe(path_.leaves === 'dirty');
  });
});

describe('the flag is a consequence of a write, never its subject (§4.1)', () => {
  it('ignores a forged flag in a create, the way it ignores a forged id or clock', async () => {
    // `IMMUTABLE_FIELDS` already makes this a compile error; this is the cast or the untyped
    // payload that got past it — and the value it would forge is the dangerous one. A caller
    // able to write `dirty: false` is a caller telling the repository that the server has seen
    // something it has not, which is a dive that exists on exactly one phone for ever.
    const forged = { date: '2026-08-16', dirty: false } as unknown as Parameters<typeof createDive>[1];
    const dive = await createDive(db, forged);
    expect(await isDirty(dives, dive.id)).toBe(true);

    const card = await createCertification(db, {
      agency: 'PADI',
      dirty: false,
    } as unknown as Parameters<typeof createCertification>[1]);
    expect(await isDirty(certifications, card.id)).toBe(true);
  });

  it('treats a patch of nothing but a forged flag as the no-op it is', async () => {
    // **This is what makes the runtime strip load-bearing, and it took a mutation to find.**
    // A forged flag in a CREATE is defeated twice over — the strip removes it, and the stamp
    // is spread last in the row literal anyway — so a test of that alone stays green with the
    // strip deleted, which is `IMMUTABLE_FIELDS`'s own docblock warning about object-literal
    // order arriving in practice. Here the strip is the only defender: unstripped, `dirty`
    // names a real column, so the patch is no longer empty, the early return does not fire,
    // and a patch that asks for nothing becomes a real write that advances `updated_at` —
    // §6's "a device that did nothing must not win against one that did".
    const dive = await createDive(db, { date: '2026-08-16' });
    await setFlag(dives, dive.id, false);
    await tick();

    const unchanged = await updateDive(db, dive.id, {
      dirty: false,
    } as unknown as Parameters<typeof updateDive>[2]);

    expect(unchanged.updatedAt).toBe(dive.updatedAt);
    expect(await isDirty(dives, dive.id)).toBe(false);
  });

  it('ignores a forged flag in a patch', async () => {
    const dive = await createDive(db, { date: '2026-08-16' });
    await clearDiveDirtyFlags(db, [{ id: dive.id, updatedAt: dive.updatedAt }]);
    await tick();

    // The patch names a real column, so nothing rejects it as unknown — it is stripped. It
    // carries a real edit beside it, because a patch of nothing but the forged flag is a
    // no-op, and a no-op correctly writes nothing at all (see the block below).
    await updateDive(db, dive.id, {
      notes: 'thermocline at 14 m',
      dirty: false,
    } as unknown as Parameters<typeof updateDive>[2]);

    // The edit landed and flagged the row; the forged value did not survive the strip.
    expect((await getDive(db, dive.id))?.notes).toBe('thermocline at 14 m');
    expect(await isDirty(dives, dive.id)).toBe(true);
  });
});

describe('a write that changes nothing must not flag (§6, §7)', () => {
  // §6's reason for `updated_at` — "a device that did nothing must not win against one that
  // did" — reaches the flag whole, and one step further: a no-op that flagged would push an
  // unchanged row, have the server restamp it, and hand the conflict to the device that made
  // no edit. Both repositories already refuse to advance the clock; this is the same refusal
  // read off the other column.
  it('updateDive with nothing left to write leaves the flag alone', async () => {
    const dive = await createDive(db, { date: '2026-08-16', notes: 'kelp' });
    await setFlag(dives, dive.id, false);

    const unchanged = await updateDive(db, dive.id, {});

    expect(unchanged.id).toBe(dive.id);
    expect(unchanged.updatedAt).toBe(dive.updatedAt);
    expect(await isDirty(dives, dive.id)).toBe(false);
  });

});

describe('the announcement a write makes (§7.5’s save trigger)', () => {
  /**
   * §7.5's third trigger is "a debounced 10 s after any save", and `onLocalWrite` is how the
   * engine hears about one. It is subscribed here, at the one choke point, rather than at the
   * sites across the repositories that flag a row — this file's whole reason.
   *
   * Everything below fails silently if it goes: a listener that is never called is a logbook
   * that never syncs until the diver next foregrounds the app, and a listener that is called
   * by *sync's own writes* is a cycle that schedules the next one, for ever.
   */
  it('tells a listener when a dive is written', async () => {
    const heard: number[] = [];
    const stop = onLocalWrite(() => heard.push(1));

    await createDive(db, { date: '2026-08-16' });
    expect(heard.length).toBe(1);

    stop();
  });

  it('tells it again for a card, a site and a centre — every table §7 pushes', async () => {
    const heard: number[] = [];
    const stop = onLocalWrite(() => heard.push(1));

    await createCertification(db, { agency: 'PADI' });
    await createDiveSite(db, { name: 'Blue Hole' }, 'pending');
    await createDiveCenter(db, { name: 'Dahab Divers' }, 'pending');

    expect(heard.length).toBe(3);
    stop();
  });

  it('tells it about a deletion, which is a write like any other (§7.2)', async () => {
    const dive = await createDive(db, { date: '2026-08-16' });
    const heard: number[] = [];
    const stop = onLocalWrite(() => heard.push(1));

    await softDeleteDive(db, dive.id);

    // **A deletion now announces two writes**: the dive itself, then its profile tombstone
    // via `tombstoneDiveSamples`. Each call to `stampLocalWrite` announces when the stamp
    // is made, not when rows change, so the profile announcement is heard unconditionally
    // even if the dive had no profile samples.
    expect(heard.length).toBe(2);
    stop();
  });

  /**
   * **A no-op write announces nothing**, which follows from where the announcement lives rather
   * than from a second rule: both repositories return before they reach `stampLocalWrite`. A
   * save the diver made without changing anything would otherwise arm a sync window for a row
   * that is not dirty.
   */
  it('says nothing when a write changed nothing', async () => {
    const dive = await createDive(db, { date: '2026-08-16', notes: 'kelp' });
    const heard: number[] = [];
    const stop = onLocalWrite(() => heard.push(1));

    await updateDive(db, dive.id, {});

    expect(heard).toEqual([]);
    stop();
  });

  /**
   * **And sync's own writes announce nothing**, which is what stops a cycle scheduling the
   * next one. None of these takes a stamp, deliberately and for reasons that predate §7.5:
   * a pulled row is a row that does not have to go up, adoption must not advance a clock, and
   * clearing a flag is the server's word rather than this device's.
   */
  it("says nothing for a pulled row, an adoption, a cleared flag or a push's answer", async () => {
    const dive = await createDive(db, { date: '2026-08-16' });
    const heard: number[] = [];
    const stop = onLocalWrite(() => heard.push(1));

    await applyPulledDives(db, [
      {
        id: dive.id,
        date: '2026-08-17',
        status: 'logged',
        createdAt: dive.createdAt,
        updatedAt: '2099-01-01T00:00:00.000Z',
      } as unknown as Parameters<typeof applyPulledDives>[1][number],
    ]);
    await adoptDives(db);
    await clearDiveDirtyFlags(db, [{ id: dive.id, updatedAt: '2099-01-01T00:00:00.000Z' }]);
    const cleared = await clearDiveDirtyFlags(db, [{ id: dive.id, updatedAt: dive.updatedAt }]);
    const answer = { ...(await getDive(db, dive.id)), date: '2026-08-18', updatedAt: '2001-01-01T00:00:00.000Z' };
    expect(await applyPushedRows(db, dives, [answer], new Set(cleared))).toEqual([dive.id]);

    expect(heard).toEqual([]);
    stop();
  });

  it('stops telling a listener that has unsubscribed', async () => {
    const heard: number[] = [];
    const stop = onLocalWrite(() => heard.push(1));
    await createDive(db, { date: '2026-08-16' });
    stop();

    await createDive(db, { date: '2026-08-17' });

    expect(heard.length).toBe(1);
  });

  /**
   * **A listener that throws must not cost the diver their save**, which is §10's line between
   * the two failure classes: a *local save* failure is shown to the diver and a *sync* failure
   * is not. Without the catch, a broken sync trigger comes back out of `createDive` as a failed
   * save — the app reporting a dive was not written, about a dive that was.
   */
  it('writes the dive anyway when a listener throws', async () => {
    const stop = onLocalWrite(() => {
      throw new Error('a trigger that is having a bad day');
    });

    const dive = await createDive(db, { date: '2026-08-16' });

    expect(await getDive(db, dive.id)).not.toBeNull();
    expect(await isDirty(dives, dive.id)).toBe(true);
    stop();
  });

  /**
   * **An unsubscribe takes effect at once, even from inside the announcement.** The walk is
   * over the set itself rather than a copy of it, which is the difference between a listener
   * that has just stopped listening being called anyway and not being called — and it is the
   * only observable difference between the two, which is why the copy is not there.
   */
  it('obeys an unsubscribe made from inside the announcement', async () => {
    const heard: string[] = [];
    const stopSecond = () => stopper();
    let stopper = () => {};
    const stopFirst = onLocalWrite(() => {
      heard.push('first');
      stopSecond();
    });
    stopper = onLocalWrite(() => heard.push('second'));

    await createDive(db, { date: '2026-08-16' });

    expect(heard).toEqual(['first']);
    stopFirst();
  });

  it('still tells the listeners that did not throw', async () => {
    const heard: string[] = [];
    const stopBad = onLocalWrite(() => {
      throw new Error('a trigger that is having a bad day');
    });
    const stopGood = onLocalWrite(() => heard.push('good'));

    await createDive(db, { date: '2026-08-16' });

    expect(heard).toEqual(['good']);
    stopBad();
    stopGood();
  });
});

/** The first page of a push set, big enough for any test here that reads one directly. */
const FIRST_PAGE: PushPage = { after: null, size: 100 };

describe('the push set (§7.1)', () => {
  it('holds a deleted dive, because a tombstone is what tells the other device', async () => {
    // The mistake this exists against is one line: reusing `liveDives` — the filter every read
    // of a dive applies — for the push set. Deletions would then never leave the phone, and
    // the diver's other device would keep showing a dive they deleted, with nothing raised.
    const dive = await createDive(db, { date: '2026-08-16' });
    await clearDiveDirtyFlags(db, [{ id: dive.id, updatedAt: dive.updatedAt }]);
    await tick();
    await softDeleteDive(db, dive.id);

    const pending = await pendingDives(db, FIRST_PAGE);
    expect(pending.map((row) => row.id)).toEqual([dive.id]);
    expect(pending.at(0)?.deletedAt).not.toBeNull();
  });

  it('holds nothing once everything has gone up', async () => {
    const dive = await createDive(db, { date: '2026-08-16' });
    const site = await createDiveSite(db, { name: 'Blue Hole' }, 'pending');

    await clearDiveDirtyFlags(db, [{ id: dive.id, updatedAt: dive.updatedAt }]);
    await clearDiveSiteDirtyFlags(db, [{ id: site.id, updatedAt: site.updatedAt }]);

    expect(await pendingDives(db, FIRST_PAGE)).toEqual([]);
    expect(await pendingDiveSites(db, FIRST_PAGE)).toEqual([]);
  });

  /** #114: a push reads its set a page at a time, so a phone holds a part of it rather than all of it. */
  it('is read a page at a time, in id order, from past where the last page ended', async () => {
    const made = (await manyDives(5)).sort((one, other) => (one.id < other.id ? -1 : 1));
    const [a, b, settled, d, e] = made;
    if (a === undefined || b === undefined || settled === undefined || d === undefined || e === undefined) {
      throw new Error('five dives');
    }
    await clearDiveDirtyFlags(db, [settled]);
    const ids = (rows: readonly { id: unknown }[]) => rows.map((row) => row.id);

    expect(ids(await pendingPage(db, dives, { after: null, size: 2 }))).toEqual([a.id, b.id]);
    // The settled row is not owed, so the page past `b` is the next two that are.
    expect(ids(await pendingPage(db, dives, { after: b.id, size: 2 }))).toEqual([d.id, e.id]);
    expect(await pendingPage(db, dives, { after: e.id, size: 2 })).toEqual([]);
  });

  it('is read in id order however the rows were stored', async () => {
    // A row pulled from another device and edited here sits where it arrived, not where its id
    // sorts, so the table's own order is no guide. Without the order, the first page would be d-c's.
    const stamp = '2026-08-16T12:00:00.000Z';
    for (const id of ['d-c', 'd-a', 'd-e', 'd-b', 'd-d']) {
      await db.insert(dives).values({ id, date: '2026-08-16', createdAt: stamp, updatedAt: stamp, dirty: true });
    }
    const ids = (rows: readonly { id: unknown }[]) => rows.map((row) => row.id);

    expect(ids(await pendingPage(db, dives, { after: null, size: 2 }))).toEqual(['d-a', 'd-b']);
    expect(ids(await pendingPage(db, dives, { after: 'd-b', size: 2 }))).toEqual(['d-c', 'd-d']);
    expect(ids(await pendingPage(db, dives, { after: 'd-d', size: 2 }))).toEqual(['d-e']);
  });
});

describe('clearing a flag (§7.1, "the client clears its flags")', () => {
  it('keeps the flag on a row edited while the push was in flight', async () => {
    // The silent loss this refuses: a push takes a second, the diver edits a dive while it is
    // in the air, and a clear that swept every flag would drop an edit the server has never
    // seen. The dive would look right on the phone and never sync again.
    const dive = await createDive(db, { date: '2026-08-16' });
    const pushed = { id: dive.id, updatedAt: dive.updatedAt };
    await tick();

    const edited = await updateDive(db, dive.id, { notes: 'edited mid-push' });
    expect(edited.updatedAt).not.toBe(dive.updatedAt);

    const cleared = await clearDiveDirtyFlags(db, [pushed]);

    expect(cleared).toEqual([]);
    expect(await isDirty(dives, dive.id)).toBe(true);
  });

  it('clears nothing when handed nothing, rather than clearing the table', async () => {
    // `and()`/`or()` are `SQL | undefined` in Drizzle and `.where(undefined)` is an UPDATE with
    // no WHERE at all — every row in the table, silently, which on the next sync means every
    // unsent dive on the device is quietly forgotten.
    const first = await createDive(db, { date: '2026-08-16' });
    const second = await createDive(db, { date: '2026-08-17' });

    expect(await clearDirtyFlags(db, dives, [])).toEqual([]);

    expect(await isDirty(dives, first.id)).toBe(true);
    expect(await isDirty(dives, second.id)).toBe(true);
  });

  it('clears only the rows it was handed', async () => {
    const first = await createDive(db, { date: '2026-08-16' });
    const second = await createDive(db, { date: '2026-08-17' });

    const cleared = await clearDiveDirtyFlags(db, [{ id: first.id, updatedAt: first.updatedAt }]);

    expect(cleared).toEqual([first.id]);
    expect(await isDirty(dives, first.id)).toBe(false);
    expect(await isDirty(dives, second.id)).toBe(true);
  });

  /** Thousands of rows through a real database take longer than Jest's 5 s on a busy machine. */
  const MANY_ROWS_MS = 60_000;

  /**
   * **#114.** One condition per row in a single `or(...)` is one level of SQLite's expression tree
   * per row, and SQLite stops at a depth of 1,000: at 998 rows the clear threw, the server already
   * held every row, and the phone sent them all again on every sync and never pulled.
   */
  it('clears thousands of rows of one table', async () => {
    const pushed = await manyDives(3000);

    const cleared = await clearDiveDirtyFlags(db, pushed);

    expect(cleared.length).toBe(3000);
    expect(await countPendingRows(db, dives)).toBe(0);
  }, MANY_ROWS_MS);

  it('keeps the flag on a row edited mid-push among thousands', async () => {
    const pushed = await manyDives(3000);
    const edited = pushed[2500];
    if (edited === undefined) throw new Error('no row 2500');
    await tick();
    await updateDive(db, edited.id, { notes: 'edited mid-push' });

    const cleared = await clearDiveDirtyFlags(db, pushed);

    expect(cleared.length).toBe(2999);
    expect(cleared).not.toContain(edited.id);
    expect(await isDirty(dives, edited.id)).toBe(true);
    expect(await countPendingRows(db, dives)).toBe(1);
  }, MANY_ROWS_MS);
});

/**
 * **A push's answer is the server's row after that push, the newest copy there is** (#54). A place
 * held public comes back as the server holds it, usually older than the edit the phone pushed, and
 * the phone must take it: otherwise it keeps its edit, clean, and every further edit files another
 * suggestion. So a row whose flag this push just cleared takes the answer whatever the clocks say;
 * a row edited again meanwhile is dirty, and keeps the diver's edit.
 */
describe("writing a push's answer (#54)", () => {
  /** The answer for a site as the server holds it: its own name, and a clock older than the phone's. */
  const answerFor = (site: Awaited<ReturnType<typeof createDiveSite>>) => {
    const { dirty: _flag, ...row } = site;
    return { ...row, name: 'Vela Draga', status: 'active', updatedAt: '2001-01-01T00:00:00.000Z' };
  };

  it('applyPushedRows writes an older answer over a row its push cleared', async () => {
    const site = await createDiveSite(db, { name: 'Vela Draga Jug' }, 'pending');
    const cleared = await clearDiveSiteDirtyFlags(db, [{ id: site.id, updatedAt: site.updatedAt }]);
    const answer = answerFor(site);

    // The pull's rule declines it, the clock being older: that is the case the push must not leave.
    expect(await applyPulledRows(db, diveSites, [answer])).toEqual([]);
    expect(await applyPushedRows(db, diveSites, [answer], new Set(cleared))).toEqual([site.id]);

    const [stored] = await db.select().from(diveSites).where(eq(diveSites.id, site.id));
    expect(stored).toMatchObject({ name: 'Vela Draga', status: 'active', updatedAt: '2001-01-01T00:00:00.000Z', dirty: false });
  });

  it('writes only the rows this push cleared', async () => {
    // A clean row this push did not clear is the pull's to update, by its clock.
    const site = await createDiveSite(db, { name: 'Vela Draga Jug' }, 'pending');
    await setFlag(diveSites, site.id, false);

    expect(await applyPushedRows(db, diveSites, [answerFor(site)], new Set())).toEqual([]);
    const [stored] = await db.select().from(diveSites).where(eq(diveSites.id, site.id));
    expect(stored?.name).toBe('Vela Draga Jug');
  });

  it('leaves a row edited again during the push', async () => {
    const site = await createDiveSite(db, { name: 'Vela Draga Jug' }, 'pending');
    const cleared = await clearDiveSiteDirtyFlags(db, [{ id: site.id, updatedAt: site.updatedAt }]);
    await tick();
    // The edit lands between the clear and the answer being written.
    await db.update(diveSites).set({ name: 'Edited mid-push', ...stampLocalWrite() }).where(eq(diveSites.id, site.id));

    expect(await applyPushedRows(db, diveSites, [answerFor(site)], new Set(cleared))).toEqual([]);

    const [stored] = await db.select().from(diveSites).where(eq(diveSites.id, site.id));
    expect(stored).toMatchObject({ name: 'Edited mid-push', dirty: true });
  });

  it('writes nothing when handed nothing', async () => {
    expect(await applyPushedRows(db, diveSites, [], new Set(['anything']))).toEqual([]);
  });
});

/** `count` dirty dives, and each as a push would remember it: its id and its clock. */
async function manyDives(count: number): Promise<{ id: string; updatedAt: string }[]> {
  const pushed: { id: string; updatedAt: string }[] = [];
  for (let n = 0; n < count; n++) {
    const dive = await createDive(db, { date: '2026-08-16' });
    pushed.push({ id: dive.id, updatedAt: dive.updatedAt });
  }
  return pushed;
}

describe('the owners are the only writers, and every write of theirs carries the stamp', () => {
  const SRC = path.join(__dirname, '..');
  const OWNER_SOURCES = [
    'dives.ts',
    'certifications.ts',
    'gearItems.ts',
    'placeVersions.ts',
    'diveSamples.ts',
    'catalogue.ts',
    'dirty.ts',
  ].map((file) => path.join(__dirname, file));

  /** Every source file of the app — tests excluded, since a test may write what it likes. */
  function sourceFiles(dir: string): string[] {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) return sourceFiles(full);
      if (!/\.tsx?$/.test(entry.name) || /\.test\.tsx?$/.test(entry.name)) return [];
      return [full];
    });
  }

  /**
   * Every file that writes to the database, and what kind of writer it is.
   *
   * **The role is what ties this sweep to the matrix above** (M3b), and until then the two
   * lists were independent. This test found `db/certifications.ts` — a new repository writing
   * rows — and demanded one edit: adding its name here. Nothing then required it to be
   * CLASSIFIED, so a synced table's whole repository could have arrived with every write path
   * unexercised while both halves of this file stayed green. `synced` below is the tie: an
   * owner named here and missing from `OWNERS` fails, and vice versa.
   */
  const WRITERS: Record<string, { readonly role: 'synced' | 'mechanism' | 'local' | 'pulled'; readonly why: string }> = {
    'db/dives.ts': { role: 'synced', why: '§4.1: every write to a dive.' },
    'db/certifications.ts': { role: 'synced', why: "§4.1, M3b: every write to a diver's card." },
    'db/gearItems.ts': { role: 'synced', why: "§4.1, #58: every write to one of the diver's own gear items." },
    'db/placeVersions.ts': { role: 'synced', why: "§4.1, #55: every write to the diver's own version of a public place." },
    'db/diveSamples.ts': {
      role: 'synced',
      why: 'The dive-import task: every write to a depth profile.',
    },
    'db/catalogue.ts': { role: 'synced', why: '§4.1, M2d: every write to a site or a centre.' },
    'db/dirty.ts': {
      role: 'mechanism',
      why: 'The shared mechanism the owners reach the flag through — reached from an owner, and ' +
        "for a push's answer from cloud/sync.ts (`applyPushedRows`, #54, exercised in this file), which " +
        'writes the server\'s row clean and never sets a flag.',
    },
    'db/settings.ts': {
      role: 'local',
      why: "§6's local-only preferences. Not synced, so there is no flag to set.",
    },
    'db/syncState.ts': {
      role: 'local',
      why: "§6's local-only watermark (§7.3). Not synced, so there is no flag to set.",
    },
    'db/siteDetailsCache.ts': {
      role: 'local',
      why: "#91's cache of researched site detail: device-only, public and never synced, so " +
        'there is no flag to set.',
    },
    'db/suggestionQueue.ts': {
      role: 'local',
      why: "#54's suggestions waiting to be sent: device-only, deleted once the server has them, so " +
        'there is no flag to set.',
    },
    'db/reportQueue.ts': {
      role: 'local',
      why: "#57's reports waiting to be sent: device-only, deleted once the server has them, so " +
        'there is no flag to set.',
    },
    'db/regions.ts': {
      role: 'pulled',
      why: "#91's curated region list: written by a pull and by the sign-out wipe, never by the " +
        'diver, so it has no flag to set — `push_changes` refuses the table outright.',
    },
  };

  it('lets only the repositories write to the database at all (§4.1)', () => {
    // §4.1 gives every write to a dive to `db/dives.ts`; M2d adds the catalogue's to `db/catalogue.ts` and M3b the wallet's
    // to `db/certifications.ts`. That is what makes "every write sets the flag" checkable at
    // all: a screen or a hook issuing its own UPDATE would be outside every rule above, and
    // would fail nothing.
    const files = sourceFiles(SRC);
    expect(files.length).toBeGreaterThan(50);

    const writers = files
      .filter((file) => /\bdb\s*\.\s*(insert|update|delete)\s*\(/s.test(fs.readFileSync(file, 'utf8')))
      .map((file) => path.relative(SRC, file))
      .sort();

    expect(writers).toEqual(Object.keys(WRITERS).sort());
    // Floored and reasoned, so neither an extractor that found nothing nor an entry added
    // without cause can pass quietly.
    expect(writers.length).toBeGreaterThan(5);
    expect(Object.values(WRITERS).filter((entry) => entry.why.trim().length < 20)).toEqual([]);
  });

  it('classifies the write paths of every repository that owns a synced table', () => {
    // The tie. `OWNERS` above is a hand-written list of modules whose exports are enumerated
    // and exercised; this says which modules that list has to contain, read from the sweep
    // that finds writers rather than from a second copy of the same names. A repository added
    // to `WRITERS` as `synced` and left out of `OWNERS` is a table whose every write path is
    // unclassified and unexercised — which is exactly the state `db/certifications.ts` was in
    // for as long as it took to write this.
    const owed = Object.entries(WRITERS)
      .filter(([, entry]) => entry.role === 'synced')
      .map(([file]) => file)
      .sort();

    expect(Object.keys(OWNERS).sort()).toEqual(owed);
    // Floored, because two empty lists are equal.
    expect(owed.length).toBeGreaterThan(3);

    // **That an entry names the right MODULE is already held, one test up rather than here.**
    // `%s classifies every one of its exports` compares `Object.keys(module)` against
    // `Object.keys(paths)`, so an entry filed under the wrong name — `db/catalogue.ts` paired
    // with `divesModule` — turns red there with two disjoint export lists. A second check for
    // it here would be a guard whose failure is impossible, which this file has already found
    // to be worse than none; a name-similarity heuristic was tried and rejected on the way,
    // because `catalogue.ts` exports nothing called "catalogue".
  });

  it('stamps every UPDATE an owner issues, in one of the three spellings there are', () => {
    // The enumerating half of the matrix above, and it is aimed at UPDATEs specifically: a
    // second `.set(` inside a function whose first write is the one an exercise looks at would
    // pass every assertion so far. (Inserts are held one level harder — by the compiler, see
    // the block below — because the column is NOT NULL with no Drizzle default.)
    //
    // **The check is over spellings, and that is deliberate rather than a weakness.** There
    // are exactly three ways an owner writes the flag: `...stampLocalWrite()` inline, a spread
    // of a `stamp` taken from it a line earlier (where a second timestamp has to equal it),
    // and `dirty:` written out (the one place the flag comes OFF a row). A fourth spelling
    // fails here and has to be added on purpose, which is the same "an exception list you edit
    // deliberately" the parity tests are built on.
    const sites: string[] = [];
    for (const file of OWNER_SOURCES) {
      const source = fs.readFileSync(file, 'utf8');
      const name = path.basename(file);
      for (const match of source.matchAll(/\.set\(/g)) {
        const end = source.indexOf(';', match.index);
        const statement = source.slice(match.index, end === -1 ? source.length : end);
        sites.push(
          `${name} ${
            /\.\.\.stampLocalWrite\(\)|\.\.\.stamp[ ,}]|dirty:/.test(statement) ? 'stamped' : 'UNSTAMPED'
          }`,
        );
      }
    }

    // Floored, so a sweep that stopped matching — a reformatted `.set (`, a rename — cannot
    // pass by finding nothing at all. Six today: three edits, two soft deletes, one clear.
    expect(sites.length).toBeGreaterThan(5);
    expect(sites.filter((site) => site.endsWith('UNSTAMPED'))).toEqual([]);
  });

  it('does not compile an insert that leaves the flag out (§7.1)', () => {
    // The insert side of the same guarantee, and the strongest form available: `dirty` is NOT
    // NULL with **no Drizzle default**, so Drizzle's own insert type requires it. Every
    // `@ts-expect-error` below is an assertion that `npm run typecheck` still refuses the row
    // — delete the flag from `schema.ts`'s `dirtyFlag`, or give it a `.default()`, and these
    // six lines stop erroring and the gate goes red.
    const stamps = { createdAt: '2026-08-16T00:00:00.000Z', updatedAt: '2026-08-16T00:00:00.000Z' };

    // @ts-expect-error — a dive insert with no flag
    const dive: typeof dives.$inferInsert = { id: 'a', date: '2026-08-16', ...stamps };
    // @ts-expect-error — a certification insert with no flag
    const card: typeof certifications.$inferInsert = { id: 'e', ...stamps };
    // @ts-expect-error — a site insert with no flag
    const site: typeof diveSites.$inferInsert = { id: 'c', ...stamps };
    // @ts-expect-error — a centre insert with no flag
    const centre: typeof diveCenters.$inferInsert = { id: 'd', ...stamps };
    // @ts-expect-error — a series insert with no flag
    const series: typeof diveSamples.$inferInsert = { id: 'f', ...stamps };
    // @ts-expect-error — a gear item insert with no flag
    const item: typeof gearItems.$inferInsert = { id: 'g', ...stamps };

    // Used, so the six declarations are not dead code the linter would ask to delete.
    expect([dive, site, centre, card, series, item].map((row) => row.id)).toEqual([
      'a',
      'c',
      'd',
      'e',
      'f',
      'g',
    ]);
  });
});

describe('the migration that added the flag (0001)', () => {
  const MIGRATIONS = path.join(__dirname, 'migrations');
  const apply = (sqlite: Database.Database, file: string) => {
    const sql = fs.readFileSync(path.join(MIGRATIONS, file), 'utf8');
    for (const statement of sql.split('--> statement-breakpoint')) sqlite.exec(statement);
  };

  it('lands on a database that already holds dives, and marks them all as owing a push', () => {
    // **This is the case `createTestDb` cannot see.** SQLite accepts `add column … not null`
    // with no default on an EMPTY table and refuses it on one with rows — so the migration
    // drizzle-kit generated passes every test in this repository and fails on the first phone
    // that has ever logged a dive. The `default 1` in the file is what makes it run, and 1 is
    // also the honest value: nothing has ever been pushed, so everything is owed.
    const sqlite = new Database(':memory:');
    apply(sqlite, '0000_thin_warpath.sql');
    sqlite
      .prepare('insert into dives (id, date, created_at, updated_at) values (?, ?, ?, ?)')
      .run('pre-existing', '2026-08-16', '2026-08-16T00:00:00.000Z', '2026-08-16T00:00:00.000Z');

    apply(sqlite, '0001_steep_drax.sql');

    const row = sqlite.prepare('select dirty from dives where id = ?').get('pre-existing');
    expect(row).toEqual({ dirty: 1 });
  });

  it('would not run at all without that default, which is why it is written down', () => {
    // Executed rather than asserted in a comment: this is the exact statement drizzle-kit
    // emits for a `.notNull()` column with no Drizzle-side default.
    const sqlite = new Database(':memory:');
    apply(sqlite, '0000_thin_warpath.sql');
    sqlite
      .prepare('insert into dives (id, date, created_at, updated_at) values (?, ?, ?, ?)')
      .run('pre-existing', '2026-08-16', '2026-08-16T00:00:00.000Z', '2026-08-16T00:00:00.000Z');

    expect(() => sqlite.exec('ALTER TABLE `dives` ADD `flagless` integer NOT NULL;')).toThrow(
      /NOT NULL column with default value NULL/,
    );
  });
});
