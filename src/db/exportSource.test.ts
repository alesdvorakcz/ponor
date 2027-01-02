import { sql } from 'drizzle-orm';

import { todayCalendarDate } from '../domain/datetime';
import { applyPulledDiveCenters, applyPulledDiveSites, createDiveCenter, createDiveSite, type PulledCenter, type PulledSite } from './catalogue';
import { createCertification } from './certifications';
import { putDiveSamples } from './diveSamples';
import { createDive, softDeleteDive } from './dives';
import { PartOfLogbook, readExportSource } from './exportSource';
import { createGearItem, softDeleteGearItem } from './gearItems';
import { saveOwnChanges } from './placeVersions';
import { keepServerNames, setDivesBefore } from './settings';
import { settings } from './schema';
import {
  recordGuestCataloguePosition,
  recordLogbookOwner,
  recordPull,
  recordPullBegun,
  recordPullPosition,
} from './syncState';
import { createTestDb, type TestDb } from './testDb';

/**
 * **What §8's export is made of, read against a real database.**
 *
 * Every seed below goes in through the repository that owns the table, so what this suite
 * observes is what the app would actually export rather than rows a test inserted by hand.
 *
 * The case that matters most is the last one: **one read failing must lose the whole export**.
 * It is exercised by removing a table from the database rather than by mocking a module, so
 * the failure travels the real path — a `catch` added anywhere between the repository and the
 * caller turns it red.
 */

// **What day it is, faked so the file names can be asserted against a known one** — and, more
// to the point, so this suite witnesses that the export asks §4.1's owner of that question
// instead of slicing a date out of an ISO instant, which is UTC and is what that rule exists to
// forbid. `requireActual` keeps every other date rule real, including the ones `db/dives.ts`
// applies at its own write boundary.
jest.mock('../domain/datetime', () => ({
  ...jest.requireActual('../domain/datetime'),
  todayCalendarDate: jest.fn(() => '2026-09-06'),
}));

const mockToday = todayCalendarDate as jest.Mock;

let db: TestDb;

beforeEach(() => {
  db = createTestDb();
  mockToday.mockImplementation(() => '2026-09-06');
});

const STAMP = '2026-09-01T08:00:00.000Z';

const pulledSite = (over: Partial<PulledSite>): PulledSite => ({
  id: 'site-1',
  name: 'Blue Hole',
  country: 'EG',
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
  createdAt: STAMP,
  updatedAt: STAMP,
  deletedAt: null,
  ...over,
});

const pulledCenter = (over: Partial<PulledCenter>): PulledCenter => ({
  id: 'center-1',
  name: 'Dahab Divers',
  country: 'EG',
  latitude: null,
  longitude: null,
  website: null,
  address: null,
  phone: null,
  email: null,
  openingHours: null,
  services: [],
  agencies: [],
  siteIds: [],
  description: null,
  source: null,
  rejectedAt: null,
  rejectionNote: null,
  createdBy: null,
  status: 'active',
  mergedInto: null,
  createdAt: STAMP,
  updatedAt: STAMP,
  deletedAt: null,
  ...over,
});

/** A device that keeps an account's logbook, the whole of it: claimed, and one download finished. */
async function keptFor(id: string): Promise<void> {
  await recordLogbookOwner(db, { id, email: null });
  await recordPull(db, STAMP);
}

describe('readExportSource', () => {
  it('collects the diver’s own private tables', async () => {
    await createDive(db, { date: '2026-08-16', siteName: 'Kotelna' });
    await createCertification(db, { agency: 'SSI', course: 'Open Water' });

    const source = await readExportSource(db);

    expect(source.dives).toHaveLength(1);
    expect(source.dives[0]?.siteName).toBe('Kotelna');
    expect(source.certifications.map((card) => card.agency)).toEqual(['SSI']);
  });

  it('collects the diver’s gear, retired items included and deleted ones left out (#58)', async () => {
    // A dive's `gear` holds ids, so the export has to carry what they name — a retired item
    // still names the gear on the dives that used it. A deleted one is gone, as a deleted dive is.
    const torch = await createGearItem(db, { name: 'Big torch', type: 'torch' });
    const old = await createGearItem(db, { name: 'Apeks XTX50', type: 'regulator', retiredAt: STAMP });
    const gone = await createGearItem(db, { name: 'Lost fins', type: 'fins' });
    await softDeleteGearItem(db, gone.id);

    const source = await readExportSource(db);

    expect(source.gearItems.map((row) => row.id)).toEqual([old.id, torch.id]);
  });

  it('carries the username and the name the phone holds, null when it holds none (#147)', async () => {
    expect(await readExportSource(db)).toMatchObject({ username: null, name: null });
    await keepServerNames(db, { username: 'jana.d', name: 'Jana' });
    expect(await readExportSource(db)).toMatchObject({ username: 'jana.d', name: 'Jana' });
  });

  it('leaves out a dive the diver deleted', async () => {
    const kept = await createDive(db, { date: '2026-08-16' });
    const gone = await createDive(db, { date: '2026-08-17' });
    await softDeleteDive(db, gone.id);

    const source = await readExportSource(db);

    expect(source.dives.map((row) => row.id)).toEqual([kept.id]);
  });

  it('exports the community rows this diver created and no others', async () => {
    await applyPulledDiveSites(db, [
      pulledSite({ id: 'mine', name: 'Kotelna', createdBy: 'me' }),
      pulledSite({ id: 'theirs', name: 'Blue Hole', createdBy: 'someone-else' }),
      pulledSite({ id: 'orphan', name: 'Nameless', createdBy: null }),
    ]);
    await applyPulledDiveCenters(db, [
      pulledCenter({ id: 'centre-mine', name: 'Ponorka', createdBy: 'me' }),
      pulledCenter({ id: 'centre-theirs', name: 'Dahab Divers', createdBy: 'someone-else' }),
    ]);

    await keptFor('me');
    const source = await readExportSource(db);

    expect(source.diveSites.map((site) => site.id)).toEqual(['mine']);
    expect(source.diveCenters.map((center) => center.id)).toEqual(['centre-mine']);
  });

  it('claims no pulled place for a logbook no account has claimed', async () => {
    await applyPulledDiveSites(db, [pulledSite({ id: 'theirs', createdBy: 'someone' }), pulledSite({ id: 'orphan', createdBy: null })]);
    expect((await readExportSource(db)).diveSites).toEqual([]);
  });

  it('exports the diver’s own places as held, never with a version of theirs laid over them (#55)', async () => {
    // A place of the diver's that went public, and then a version of their own over it: the
    // export's catalogue rows are the place as the catalogue holds it.
    await applyPulledDiveSites(db, [pulledSite({ id: 'mine', name: 'Kotelna', createdBy: 'me' })]);
    await applyPulledDiveCenters(db, [pulledCenter({ id: 'centre-mine', name: 'Ponorka', createdBy: 'me' })]);
    await saveOwnChanges(db, 'site', 'mine', { name: 'Kotelna II' }, { ...pulledSite({ id: 'mine', name: 'Kotelna' }), dirty: false });
    await saveOwnChanges(db, 'center', 'centre-mine', { name: 'Ponorka II' }, { ...pulledCenter({ id: 'centre-mine', name: 'Ponorka' }), dirty: false });

    await keptFor('me');
    const source = await readExportSource(db);

    expect(source.diveSites.map((site) => site.name)).toEqual(['Kotelna']);
    expect(source.diveCenters.map((center) => center.name)).toEqual(['Ponorka']);
  });

  it('carries each live version of the diver’s own as held, and leaves out an emptied one (#55)', async () => {
    await applyPulledDiveSites(db, [pulledSite({ id: 'public-1', name: 'Kotelna' }), pulledSite({ id: 'public-2', name: 'Lom' })]);
    await saveOwnChanges(db, 'site', 'public-1', { name: 'Kotelna II' }, { ...pulledSite({ id: 'public-1', name: 'Kotelna' }), dirty: false });
    await saveOwnChanges(db, 'site', 'public-2', { name: 'Lom II' }, { ...pulledSite({ id: 'public-2', name: 'Lom' }), dirty: false });
    await saveOwnChanges(db, 'site', 'public-2', { name: 'Lom' }, { ...pulledSite({ id: 'public-2', name: 'Lom' }), dirty: false });

    await keptFor('me');
    const source = await readExportSource(db);

    expect(source.placeVersions).toHaveLength(1);
    expect(source.placeVersions[0]).toMatchObject({
      id: 'public-1',
      kind: 'site',
      fields: { name: 'Kotelna II' },
      waiting: {},
      deletedAt: null,
      dirty: true,
    });
    expect(typeof source.placeVersions[0]?.createdAt).toBe('string');
    expect(typeof source.placeVersions[0]?.updatedAt).toBe('string');
  });

  it('exports a site created on this device that has not been pushed yet', async () => {
    // `created_by` is the server's (db/catalogue.ts's SERVER_AUTHORED), so this row has none —
    // and it is the one an export would most obviously lose.
    const local = await createDiveSite(db, { name: 'Divoká Šárka' }, 'pending');
    await createDiveCenter(db, { name: 'Nový Klub' }, 'pending');
    await applyPulledDiveSites(db, [pulledSite({ id: 'theirs', createdBy: 'someone-else' })]);

    await keptFor('me');
    const source = await readExportSource(db);

    expect(source.diveSites.map((site) => site.id)).toEqual([local.id]);
    expect(source.diveCenters.map((center) => center.name)).toEqual(['Nový Klub']);
  });

  it('includes a dive’s profile alongside it, keyed by the dive’s own id', async () => {
    const withProfile = await createDive(db, { date: '2026-08-16' });
    await putDiveSamples(db, withProfile.id, [[0.57, 1.27, 27.7, 188.9]]);
    await createDive(db, { date: '2026-08-17' }); // no profile — most dives have none

    const source = await readExportSource(db);

    expect(source.diveSamples.map((row) => row.id)).toEqual([withProfile.id]);
    expect(source.diveSamples[0]?.series).toEqual([[0.57, 1.27, 27.7, 188.9]]);
  });

  it('leaves out a profile whose dive the diver deleted, along with the dive itself', async () => {
    const deleted = await createDive(db, { date: '2026-08-16' });
    await putDiveSamples(db, deleted.id, [[0, 1, null, null]]);
    await softDeleteDive(db, deleted.id); // tombstones the dive and, through it, its series

    const source = await readExportSource(db);

    expect(source.dives).toEqual([]);
    expect(source.diveSamples).toEqual([]);
  });

  it('reads the pre-Ponor count from settings', async () => {
    await setDivesBefore(db, 247);
    expect((await readExportSource(db)).divesBefore).toBe(247);
  });

  it('does not refuse the export over a pre-Ponor count it cannot read', async () => {
    // `getDivesBefore` throws on this, and is right to for a screen that can offer a fix.
    // Refusing an export over it would turn one bad settings row into "you may not have a copy
    // of your dives", so the raw value goes through and `assignDiveNumbers` degrades it.
    await db.insert(settings).values({ key: 'dives_before', value: '0x10' });
    await expect(readExportSource(db)).resolves.toEqual(
      expect.objectContaining({ divesBefore: NaN }),
    );
  });

  it('says when it was taken, in the diver’s own calendar day', async () => {
    const source = await readExportSource(db);
    expect(source.exportedOn).toBe('2026-09-06');
    expect(mockToday).toHaveBeenCalled();
    // An instant, in the same spelling every stamped row in this database carries.
    expect(source.exportedAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  });

  describe('part of an account’s download (#141)', () => {
    beforeEach(async () => {
      await createDive(db, { date: '2026-08-16' });
    });

    it('is refused from the moment the download begins until its last page is in', async () => {
      await recordPullBegun(db);
      await expect(readExportSource(db)).rejects.toThrow('only part');
      await recordPullPosition(db, 'page-2');
      await expect(readExportSource(db)).rejects.toThrow('only part');
      await recordPull(db, STAMP);
      expect((await readExportSource(db)).dives).toHaveLength(1);
    });

    // What the page says of it (#216): how many dives this device holds, a deleted one not counted.
    it('is refused with how many dives are here', async () => {
      const gone = await createDive(db, { date: '2026-08-17' });
      await softDeleteDive(db, gone.id);
      await createDive(db, { date: '2026-08-18' });
      await recordPullPosition(db, 'page-2');
      const refusal = await readExportSource(db).then(
        () => null,
        (error: unknown) => error,
      );
      expect(refusal).toBeInstanceOf(PartOfLogbook);
      expect((refusal as PartOfLogbook).dives).toBe(2);
    });

    // #216: a diver who has read that it is a part may have it, and the source says which it was.
    it('is given to a caller who asks for a part, and marked as one', async () => {
      await recordPullPosition(db, 'page-2');
      const source = await readExportSource(db, { part: true });
      expect(source.dives).toHaveLength(1);
      expect(source.part).toBe(true);
    });

    it('is not what a caller who asks for a part gets once the rest is here', async () => {
      await recordPull(db, STAMP);
      expect((await readExportSource(db, { part: true })).part).toBe(false);
      expect((await readExportSource(db)).part).toBe(false);
    });

    it('is not a logbook of which nothing has come: all that is here was made here', async () => {
      await recordLogbookOwner(db, { id: 'me', email: null });
      expect((await readExportSource(db)).dives).toHaveLength(1);
    });

    it('is not a later download part way: the logbook was whole', async () => {
      await recordPull(db, STAMP);
      await recordPullPosition(db, 'page-2');
      expect((await readExportSource(db)).dives).toHaveLength(1);
    });

    it.each<[string, (on: TestDb) => Promise<void>, (on: TestDb) => Promise<void>, { part: boolean }, string]>([
      ['a first download begins', async () => {}, recordPullBegun, { part: false }, 'only part'],
      ['a first download begins and ends', async () => {}, (on) => recordPull(on, STAMP), { part: false }, 'changed while'],
      // Read half before the last page and half after it, it is neither the part nor the whole.
      ['the rest of it arrives', recordPullBegun, (on) => recordPull(on, STAMP), { part: true }, 'changed while'],
    ])('is refused when %s while the logbook is being read', async (_when, before, meanwhile, options, why) => {
      let reading = false;
      const watched: TestDb = createTestDb({
        onStatement: (text) => {
          if (reading || !text.includes('from "gear_items"')) return;
          reading = true;
          void meanwhile(watched);
        },
      });
      await before(watched);
      await expect(readExportSource(watched, options)).rejects.toThrow(why);
      expect(reading).toBe(true);
    });
  });

  it('is never refused a guest, whose download is the catalogue and not their logbook', async () => {
    await createDive(db, { date: '2026-08-16' });
    await recordGuestCataloguePosition(db, 'page-2');
    expect((await readExportSource(db)).dives).toHaveLength(1);
  });

  it('fails as a whole when any one of its reads fails', async () => {
    await createDive(db, { date: '2026-08-16' });
    // A real failure on a real path: the certifications read has nothing to read from. Nothing
    // here mocks a module, so a `catch` added anywhere between the repository and the caller —
    // the "export what we could" that produces a file missing a diver's cards while looking
    // complete — is what this goes red over.
    db.run(sql`drop table certifications`);

    await expect(readExportSource(db)).rejects.toThrow();
  });
});
