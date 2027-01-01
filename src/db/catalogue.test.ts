import { eq, getTableColumns, sql } from 'drizzle-orm';

import {
  applyPulledDiveCenters,
  applyPulledDiveSites,
  createDiveCenter,
  createDiveSite,
  diveCenterMergeTargets,
  diveSiteMergeTargets,
  getDiveCenter,
  getDiveSite,
  listDiveCenters,
  listDiveSites,
  listHeldDiveCenters,
  listHeldDiveSites,
  pendingDiveCenters,
  pendingDiveSites,
  type PulledCenter,
  type PulledSite,
  setPlaceSharing,
  sharePlaces,
  updateDiveCenter,
  updateDiveSite,
} from './catalogue';
import { saveOwnChanges } from './placeVersions';
import { onLocalWrite } from './dirty';
import { diveCenters, diveSites } from './schema';
import { createTestDb, type TestDb } from './testDb';

/**
 * The device's copy of the community catalogue (DESIGN.md §5, §2.3) — the table §6's "Local
 * only" line never mentioned and §5's "the compact site/center catalogue syncs to every
 * device, so autocomplete works fully offline" requires.
 *
 * What is worth testing here is not that a row round-trips. It is the two things that are
 * silent when wrong: **which rows a read is allowed to offer** (a merged duplicate offered
 * back to a diver re-creates the duplicate an admin just merged away), and **what a pulled row
 * does to a local one** (an older row overwriting a newer one loses an edit, and a pulled row
 * arriving flagged pushes itself back).
 */

let db: TestDb;
beforeEach(() => {
  db = createTestDb();
});

const site = (over: Partial<PulledSite> = {}): PulledSite => ({
  id: 'site-1',
  name: 'Blue Hole',
  country: 'EG',
  latitude: 27.85,
  longitude: 34.31,
  salinity: 'salt',
  waterBody: 'ocean',
  entry: ['shore'],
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
  pictures: [],
  rejectedAt: null,
  rejectionNote: null,
  createdBy: 'diver-1',
  status: 'active',
  mergedInto: null,
  createdAt: '2026-08-16T00:00:00.000Z',
  updatedAt: '2026-08-16T00:00:00.000Z',
  deletedAt: null,
  ...over,
});

const centre = (over: Partial<PulledCenter> = {}): PulledCenter => ({
  id: 'centre-1',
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
  siteIds: [],
  description: null,
  source: null,
  rejectedAt: null,
  rejectionNote: null,
  createdBy: 'diver-1',
  status: 'active',
  mergedInto: null,
  createdAt: '2026-08-16T00:00:00.000Z',
  updatedAt: '2026-08-16T00:00:00.000Z',
  deletedAt: null,
  ...over,
});

/** The row as stored, past the reads that filter — what a pull actually left behind. */
async function storedSite(id: string) {
  const rows = await db.select().from(diveSites).where(eq(diveSites.id, id));
  return rows.at(0);
}

describe('creating a site on the boat (§2.3, §5)', () => {
  it('asks only for a name, and fills the rest itself', async () => {
    const created = await createDiveSite(db, { name: 'Shark Point' }, 'pending');

    expect(created.name).toBe('Shark Point');
    // §6: client-generated UUIDv7, so an offline row never needs re-mapping.
    expect(created.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(created.createdAt).toBe(created.updatedAt);
    expect(created.deletedAt).toBeNull();
    // §5 gives merged_into to the admin; the only status a device writes is the sharing it was
    // given (#54), a wish the server answers with its decision.
    expect(created.status).toBe('pending');
    expect(created.mergedInto).toBeNull();
    // The server writes it from auth.uid(); a locally invented one would be fiction.
    expect(created.createdBy).toBeNull();
    expect(created.dirty).toBe(true);
    // A site's entry is a set (#31): none recorded is `[]`, never null, as the other sets.
    expect(created.entry).toEqual([]);
  });

  it('takes the pin and the facts §2.3 collects', async () => {
    const created = await createDiveSite(db, {
      name: 'Shark Point',
      country: 'EG',
      latitude: 27.85,
      longitude: 34.31,
      salinity: 'salt',
      waterBody: 'ocean',
      entry: ['boat'],
      maxDepthM: 30,
    }, 'pending');

    expect(created.latitude).toBe(27.85);
    expect(created.longitude).toBe(34.31);
    expect(created.entry).toEqual(['boat']);
    expect(created.maxDepthM).toBe(30);
  });

  it('strips a forged status, merged_into, created_by or flag rather than storing it', async () => {
    // The type already refuses all four; this is the cast or the untyped payload that got past
    // it — an M2e sync row, or a screen handing a form object through. A device that could
    // write `status` would hold an opinion the server would never accept, and the row would
    // read back different from what was sent.
    const forged = {
      name: 'Shark Point',
      status: 'merged',
      mergedInto: 'somewhere-else',
      createdBy: 'somebody-else',
      dirty: false,
      id: 'forged-id',
      createdAt: '2000-01-01T00:00:00.000Z',
    } as unknown as Parameters<typeof createDiveSite>[1];

    const created = await createDiveSite(db, forged, 'pending');

    expect(created.id).not.toBe('forged-id');
    // The forged 'merged' is stripped; the status is the sharing handed in, nothing else.
    expect(created.status).toBe('pending');
    expect(created.mergedInto).toBeNull();
    expect(created.createdBy).toBeNull();
    expect(created.createdAt).not.toBe('2000-01-01T00:00:00.000Z');
    expect(created.dirty).toBe(true);
  });

  it('cannot set the server-owned research fields on a create (#91)', async () => {
    // Research and the admin set a place's region, verdict and notice; push_changes never takes
    // them from a phone, so a create that stored one would read back different from the server.
    // The shallowest depth is a fact a diver types, and it is kept.
    const created = await createDiveSite(db, {
      name: 'Shark Point',
      regionId: 'region-1',
      research: 'verified',
      notice: 'sensitive',
      minDepthM: 4,
    } as unknown as Parameters<typeof createDiveSite>[1], 'pending');

    expect(created.regionId).toBeNull();
    expect(created.research).toBeNull();
    expect(created.notice).toBeNull();
    expect(created.minDepthM).toBe(4);
  });

  it('cannot set where a place came from on a create, site or centre (#93)', async () => {
    // `source` is the import's: push_changes never takes it, so a create that stored one would read
    // back different from the server.
    const site = await createDiveSite(db, { name: 'Shark Point', source: 'osm' } as unknown as Parameters<typeof createDiveSite>[1], 'pending');
    const centre = await createDiveCenter(db, { name: 'Emperor', source: 'osm' } as unknown as Parameters<typeof createDiveCenter>[1], 'pending');

    expect(site.source).toBeNull();
    expect(centre.source).toBeNull();
  });

  it('cannot set a site’s pictures, on a create or an edit (#267)', async () => {
    // The server renders them from its own table and ignores pushed ones, so a phone that stored one would show
    // a picture nobody chose until the push answered.
    const forged = { name: 'Teti', pictures: [{ file: 'mine.webp' }] } as unknown as Parameters<typeof createDiveSite>[1];
    const site = await createDiveSite(db, forged, 'pending');
    expect(site.pictures).toEqual([]);

    await updateDiveSite(db, site.id, forged, null);
    expect((await getDiveSite(db, site.id))?.pictures).toEqual([]);
  });

  it('cannot set the sites a centre goes to, on a create or an edit (#196)', async () => {
    // The server renders the list from its own table and ignores a pushed one, so a phone that stored one
    // would show sites nobody said the centre goes to until the push answered.
    const forged = { name: 'Emperor', siteIds: ['site-1'] } as unknown as Parameters<typeof createDiveCenter>[1];
    const centre = await createDiveCenter(db, forged, 'pending');
    expect(centre.siteIds).toEqual([]);

    await updateDiveCenter(db, centre.id, forged, null);
    expect((await getDiveCenter(db, centre.id))?.siteIds).toEqual([]);
  });

  it('cannot set a rejection on a create, site or centre (#54)', async () => {
    // The admin's rejection and the words given with it are the server's; push_changes ignores them.
    const forged = { rejectedAt: '2026-01-01T00:00:00.000Z', rejectionNote: 'no' };
    const site = await createDiveSite(db, { name: 'Shark Point', ...forged } as unknown as Parameters<typeof createDiveSite>[1], 'pending');
    const centre = await createDiveCenter(db, { name: 'Emperor', ...forged } as unknown as Parameters<typeof createDiveCenter>[1], 'pending');

    expect([site.rejectedAt, site.rejectionNote, centre.rejectedAt, centre.rejectionNote]).toEqual([null, null, null, null]);
  });

  it('stores the source a pull delivers, on a site and on a centre (#93)', async () => {
    await applyPulledDiveSites(db, [site({ source: 'osm' } as Partial<PulledSite>)]);
    await applyPulledDiveCenters(db, [centre({ source: 'osm' } as Partial<PulledCenter>)]);

    expect((await getDiveSite(db, 'site-1'))?.source).toBe('osm');
    expect((await getDiveCenter(db, 'centre-1'))?.source).toBe('osm');
  });

  it('stores the pictures a pull delivers on a site, and reads a corrupt list as none (#267)', async () => {
    await applyPulledDiveSites(db, [site({ pictures: [{ file: 'a.webp' }] })]);
    expect((await getDiveSite(db, 'site-1'))?.pictures).toEqual([{ file: 'a.webp' }]);

    await db.run(sql`update dive_sites set pictures = '[{"file"' where id = 'site-1'`);
    expect((await getDiveSite(db, 'site-1'))?.pictures).toEqual([]);
  });

  it('stores the sites a pull delivers on a centre, and reads a corrupt list as none (#196)', async () => {
    await applyPulledDiveCenters(db, [centre({ siteIds: ['site-1', 'site-2'] })]);
    expect((await getDiveCenter(db, 'centre-1'))?.siteIds).toEqual(['site-1', 'site-2']);

    await db.run(sql`update dive_centers set site_ids = '["site-1"' where id = 'centre-1'`);
    expect((await getDiveCenter(db, 'centre-1'))?.siteIds).toEqual([]);
  });

  it('creates a centre the same way, with its own facts', async () => {
    const created = await createDiveCenter(db, { name: 'Emperor', website: 'https://e.test' }, 'pending');

    expect(created.name).toBe('Emperor');
    expect(created.website).toBe('https://e.test');
    expect(created.status).toBe('pending');
    expect(created.dirty).toBe(true);
  });
});

describe('a place’s sharing and the diver’s own edits (#54)', () => {
  it('a new site is written with the sharing it was given, a centre too', async () => {
    expect((await createDiveSite(db, { name: 'A' }, 'pending')).status).toBe('pending');
    expect((await createDiveSite(db, { name: 'B' }, 'private')).status).toBe('private');
    expect((await createDiveCenter(db, { name: 'C' }, 'pending')).status).toBe('pending');
    expect((await createDiveCenter(db, { name: 'D' }, 'private')).status).toBe('private');
  });

  it('status stays stripped from every other input: creates, edits, and the server fields', async () => {
    const forged = { name: 'Shark Point', status: 'active', rejectedAt: '2026-01-01T00:00:00.000Z', rejectionNote: 'x' };
    const created = await createDiveSite(db, forged as unknown as Parameters<typeof createDiveSite>[1], 'private');
    expect(created).toMatchObject({ status: 'private', rejectedAt: null, rejectionNote: null });

    const edited = await updateDiveSite(db, created.id, forged as unknown as Parameters<typeof createDiveSite>[1], null);
    expect(edited).toMatchObject({ status: 'private', rejectedAt: null, rejectionNote: null });
    const centre = await createDiveCenter(db, { name: 'Emperor' }, 'pending');
    const editedCentre = await updateDiveCenter(db, centre.id, { name: 'Emperor', status: 'active' } as unknown as Parameters<typeof createDiveCenter>[1], null);
    expect(editedCentre.status).toBe('pending');
  });

  it('an edit keeps the status unless sharing is given, and marks the row dirty', async () => {
    const created = await createDiveSite(db, { name: 'Shark Point', maxDepthM: 20 }, 'private');
    await db.update(diveSites).set({ dirty: false }).where(eq(diveSites.id, created.id));

    const kept = await updateDiveSite(db, created.id, { name: 'Shark Pt', maxDepthM: 25.4 }, null);
    expect(kept).toMatchObject({ name: 'Shark Pt', maxDepthM: 25.4, status: 'private', dirty: true });
    expect(kept.updatedAt >= created.updatedAt).toBe(true);

    const shared = await updateDiveSite(db, created.id, { name: 'Shark Pt' }, 'pending');
    expect(shared.status).toBe('pending');
    expect(shared.maxDepthM).toBe(25.4);
  });

  it('edits a centre the same way', async () => {
    const created = await createDiveCenter(db, { name: 'Emperor' }, 'pending');
    const edited = await updateDiveCenter(db, created.id, { name: 'Emperor Divers', website: 'https://e.test' }, 'private');
    expect(edited).toMatchObject({ name: 'Emperor Divers', website: 'https://e.test', status: 'private', dirty: true });
  });

  it('refuses to edit a place that is not here', async () => {
    await expect(updateDiveSite(db, 'nope', { name: 'X' }, null)).rejects.toThrow('no such site');
    await expect(updateDiveCenter(db, 'nope', { name: 'X' }, null)).rejects.toThrow('no such centre');
  });

  it('setPlaceSharing marks the row dirty with the new status, for a site and a centre', async () => {
    const created = await createDiveSite(db, { name: 'Shark Point' }, 'private');
    const centre = await createDiveCenter(db, { name: 'Emperor' }, 'pending');
    await db.update(diveSites).set({ dirty: false }).where(eq(diveSites.id, created.id));
    await db.update(diveCenters).set({ dirty: false }).where(eq(diveCenters.id, centre.id));

    await setPlaceSharing(db, 'site', created.id, 'pending');
    await setPlaceSharing(db, 'center', centre.id, 'private');

    expect(await storedSite(created.id)).toMatchObject({ status: 'pending', dirty: true });
    const [storedCentre] = await db.select().from(diveCenters).where(eq(diveCenters.id, centre.id));
    expect(storedCentre).toMatchObject({ status: 'private', dirty: true });
  });

  it('refuses setPlaceSharing on a missing id, a tombstoned row, or an active one, for sites and centres', async () => {
    await applyPulledDiveSites(db, [
      site({ id: 'live-active' }),
      site({ id: 'gone', status: 'private', deletedAt: '2026-08-17T00:00:00.000Z' }),
    ]);
    await applyPulledDiveCenters(db, [
      centre({ id: 'c-active' }),
      centre({ id: 'c-gone', status: 'pending', deletedAt: '2026-08-17T00:00:00.000Z' }),
    ]);

    for (const id of ['missing', 'gone', 'live-active']) {
      await expect(setPlaceSharing(db, 'site', id, 'pending')).rejects.toThrow('setPlaceSharing');
    }
    for (const id of ['missing', 'c-gone', 'c-active']) {
      await expect(setPlaceSharing(db, 'center', id, 'private')).rejects.toThrow('setPlaceSharing');
    }
    // Nothing was demoted, revived or flagged.
    expect(await storedSite('live-active')).toMatchObject({ status: 'active', dirty: false });
    expect(await storedSite('gone')).toMatchObject({ status: 'private', dirty: false });
  });

  // *Share all* (#126). A sync can settle a place while its question is open, and what was turned down goes
  // back to review only through its own Edit, so the write looks at each row and not at who named it.
  it('sharePlaces shares the ones still kept, sites and centres, and moves nothing else', async () => {
    const before = '2026-08-16T00:00:00.000Z';
    await applyPulledDiveSites(db, [
      site({ id: 'kept', status: 'private', updatedAt: before }),
      site({ id: 'also', status: 'private', updatedAt: before }),
      site({ id: 'unnamed', status: 'private', updatedAt: before }),
      site({ id: 'public', updatedAt: before }),
      site({ id: 'declined', status: 'private', rejectedAt: before, updatedAt: before }),
      site({ id: 'gone', status: 'private', deletedAt: before, updatedAt: before }),
    ]);
    await applyPulledDiveCenters(db, [centre({ id: 'c-kept', status: 'private' }), centre({ id: 'c-review', status: 'pending' }), centre({ id: 'kept', status: 'private' })]);

    await sharePlaces(db, [
      ...['kept', 'also', 'public', 'declined', 'gone', 'missing'].map((id) => ({ kind: 'site' as const, id })),
      ...['c-kept', 'c-review'].map((id) => ({ kind: 'center' as const, id })),
    ]);

    const sites = await db.select().from(diveSites);
    const centres = await db.select().from(diveCenters);
    const moved = (rows: { id: string; status: string; dirty: boolean }[]) => rows.filter((row) => row.dirty).map((row) => [row.id, row.status]).sort();
    expect(moved(sites)).toEqual([['also', 'pending'], ['kept', 'pending']]);
    // A centre is asked for as a centre: one with a site's id is not it.
    expect(moved(centres)).toEqual([['c-kept', 'pending']]);
    expect(sites.find((row) => row.id === 'kept')?.updatedAt).not.toBe(before);
    expect(await storedSite('declined')).toMatchObject({ status: 'private', dirty: false, updatedAt: before });
  });

  it('sharePlaces is one act: one instant for both tables, announced once, and nothing for nothing', async () => {
    const before = '2026-08-16T00:00:00.000Z';
    await applyPulledDiveSites(db, [site({ id: 'kept', status: 'private', updatedAt: before })]);
    await applyPulledDiveCenters(db, [centre({ id: 'c-kept', status: 'private', updatedAt: before })]);
    const heard: number[] = [];
    const stop = onLocalWrite(() => heard.push(1));
    try {
      await sharePlaces(db, []);
      expect(heard).toEqual([]);
      // The clock moves on between two readings, so two stamps would differ.
      const clock = jest.spyOn(Date.prototype, 'toISOString');
      clock.mockReturnValueOnce('2027-01-01T00:00:01.000Z').mockReturnValue('2027-01-01T00:00:02.000Z');
      try {
        await sharePlaces(db, [{ kind: 'site', id: 'kept' }, { kind: 'center', id: 'c-kept' }]);
      } finally {
        clock.mockRestore();
      }
      expect(heard).toEqual([1]);
    } finally {
      stop();
    }
    const [stored] = await db.select().from(diveCenters).where(eq(diveCenters.id, 'c-kept'));
    expect(stored?.updatedAt).not.toBe(before);
    expect((await storedSite('kept'))?.updatedAt).toBe(stored?.updatedAt);
  });

  it('refuses to edit a tombstoned place, site or centre', async () => {
    await applyPulledDiveSites(db, [site({ id: 'gone', deletedAt: '2026-08-17T00:00:00.000Z' })]);
    await applyPulledDiveCenters(db, [centre({ id: 'c-gone', deletedAt: '2026-08-17T00:00:00.000Z' })]);

    await expect(updateDiveSite(db, 'gone', { name: 'X' }, null)).rejects.toThrow('no such site');
    await expect(updateDiveCenter(db, 'c-gone', { name: 'X' }, null)).rejects.toThrow('no such centre');
  });

  it('refuses to edit a place that became public, and demotes nothing', async () => {
    await applyPulledDiveSites(db, [site({ id: 'live-active', name: 'Public' })]);
    await applyPulledDiveCenters(db, [centre({ id: 'c-active', name: 'Public' })]);

    await expect(updateDiveSite(db, 'live-active', { name: 'X' }, 'private')).rejects.toThrow('no such site');
    await expect(updateDiveCenter(db, 'c-active', { name: 'X' }, null)).rejects.toThrow('no such centre');
    expect(await storedSite('live-active')).toMatchObject({ name: 'Public', status: 'active', dirty: false });
    const [kept] = await db.select().from(diveCenters).where(eq(diveCenters.id, 'c-active'));
    expect(kept).toMatchObject({ name: 'Public', status: 'active', dirty: false });
  });

  it('edits the diver’s own unpushed active place — a guest’s from a build ≤ 16 — and keeps it active', async () => {
    // Such a build wrote `active` and its guest never pushed, so the row is still dirty; a pulled
    // row is clean, so the guard above still refuses a place a pull made public.
    const legacy = await createDiveSite(db, { name: 'Legacy' }, 'pending');
    await db.update(diveSites).set({ status: 'active' }).where(eq(diveSites.id, legacy.id));
    const legacyCentre = await createDiveCenter(db, { name: 'Legacy Diving' }, 'pending');
    await db.update(diveCenters).set({ status: 'active' }).where(eq(diveCenters.id, legacyCentre.id));

    expect(await updateDiveSite(db, legacy.id, { name: 'Legacy Point' }, null)).toMatchObject({ name: 'Legacy Point', status: 'active', dirty: true });
    expect(await updateDiveCenter(db, legacyCentre.id, { name: 'Legacy Divers' }, null)).toMatchObject({
      name: 'Legacy Divers',
      status: 'active',
      dirty: true,
    });
    // A chip moved is the wish, as on any place of the diver's own.
    expect((await updateDiveSite(db, legacy.id, { name: 'Legacy Point' }, 'private')).status).toBe('private');
  });

  it('still refuses an active place that is clean, and changes nothing', async () => {
    const clean = await createDiveSite(db, { name: 'Pulled' }, 'pending');
    await db.update(diveSites).set({ status: 'active', dirty: false }).where(eq(diveSites.id, clean.id));
    const cleanCentre = await createDiveCenter(db, { name: 'Pulled Diving' }, 'pending');
    await db.update(diveCenters).set({ status: 'active', dirty: false }).where(eq(diveCenters.id, cleanCentre.id));

    await expect(updateDiveSite(db, clean.id, { name: 'X' }, null)).rejects.toThrow('no such site');
    await expect(updateDiveCenter(db, cleanCentre.id, { name: 'X' }, null)).rejects.toThrow('no such centre');
    expect(await storedSite(clean.id)).toMatchObject({ name: 'Pulled', status: 'active', dirty: false });
  });

  it('only pending and private are a sharing: merged does not compile', () => {
    // Compile-only: the function is never called, so the test writes nothing.
    const neverCalled = () =>
      // @ts-expect-error 'merged' is not a PlaceSharing
      createDiveSite(db, { name: 'X' }, 'merged');
    expect(typeof neverCalled).toBe('function');
  });

  it('the picker offers pending and private places and never merged or hidden ones', async () => {
    await applyPulledDiveSites(db, [
      site({ id: 'active' }),
      site({ id: 'pending', status: 'pending' }),
      site({ id: 'private', status: 'private' }),
      site({ id: 'merged', status: 'merged' }),
      site({ id: 'hidden', status: 'hidden' }),
      site({ id: 'gone', status: 'pending', deletedAt: '2026-08-17T00:00:00.000Z' }),
    ]);
    await applyPulledDiveCenters(db, [centre({ id: 'c-pending', status: 'pending' }), centre({ id: 'c-hidden', status: 'hidden' })]);

    expect((await listDiveSites(db)).map((row) => row.id).sort()).toEqual(['active', 'pending', 'private']);
    expect(await getDiveSite(db, 'pending')).not.toBeNull();
    expect(await getDiveSite(db, 'hidden')).toBeNull();
    expect((await listDiveCenters(db)).map((row) => row.id)).toEqual(['c-pending']);
  });
});

describe('the facts #31 gives a site and a centre (§6)', () => {
  it('keeps a site’s #31 facts whole', async () => {
    const created = await createDiveSite(db, {
      name: 'Vrak Teti',
      siteTypes: ['wreck', 'wall'],
      suitableFor: 'advanced',
      altNames: ['Teti wreck'],
      description: 'A steamer on the southern spur.',
      wreckName: 'Teti',
      wreckSunkYear: 1930,
      altitudeM: 313,
    }, 'pending');

    expect(await getDiveSite(db, created.id)).toMatchObject({
      altitudeM: 313,
      siteTypes: ['wreck', 'wall'],
      suitableFor: 'advanced',
      altNames: ['Teti wreck'],
      description: 'A steamer on the southern spur.',
      wreckName: 'Teti',
      wreckSunkYear: 1930,
    });
  });

  it('rounds a fractional wreck year rather than storing one the server cannot take', async () => {
    // §10's rule for every INTEGER column (db/integers.ts): SQLite would keep 1930.4 as a REAL,
    // and `push_changes` casts the year to `integer`, which raises and fails the whole push (§7).
    const created = await createDiveSite(db, { name: 'Vrak Teti', wreckSunkYear: 1930.4 }, 'pending');

    expect((await getDiveSite(db, created.id))?.wreckSunkYear).toBe(1930);
  });

  it('gives a site created with a name only empty sets and no facts', async () => {
    // §1: a sparse row is normal. The two sets are `[]` rather than null for the reason §6 gives
    // `dives.tanks` — an empty set already means "nothing recorded".
    const created = await createDiveSite(db, { name: 'Kamena vrata' }, 'pending');

    expect(await getDiveSite(db, created.id)).toMatchObject({
      siteTypes: [],
      suitableFor: null,
      altNames: [],
      description: null,
      wreckName: null,
      wreckSunkYear: null,
      altitudeM: null,
    });
  });

  it('keeps a site below sea level as it is given', async () => {
    const created = await createDiveSite(db, { name: 'Mrtvo more', altitudeM: -430 }, 'pending');

    expect((await getDiveSite(db, created.id))?.altitudeM).toBe(-430);
  });

  it('keeps a centre’s #31 facts whole', async () => {
    const created = await createDiveCenter(db, {
      name: 'Nautica Vis',
      address: 'Otok Vis, Kut 12',
      phone: '+385 21 555 0123',
      email: 'dive@nautica-vis.example',
      openingHours: 'Daily 8–18',
      services: ['air', 'nitrox'],
      agencies: ['padi', 'other'],
      description: 'Boat dives to the wrecks off the island.',
    }, 'pending');

    expect(await getDiveCenter(db, created.id)).toMatchObject({
      address: 'Otok Vis, Kut 12',
      phone: '+385 21 555 0123',
      email: 'dive@nautica-vis.example',
      openingHours: 'Daily 8–18',
      services: ['air', 'nitrox'],
      agencies: ['padi', 'other'],
      description: 'Boat dives to the wrecks off the island.',
    });
  });

  it('gives a centre created with a name only empty sets and no facts', async () => {
    const created = await createDiveCenter(db, { name: 'Nautica Vis' }, 'pending');

    expect(await getDiveCenter(db, created.id)).toMatchObject({
      address: null,
      phone: null,
      email: null,
      openingHours: null,
      services: [],
      agencies: [],
      description: null,
    });
  });

  it('reads a corrupt alt_names blob as no names, not as a broken catalogue', async () => {
    // `jsonArray`'s reason (db/schema.ts), on the first set a pull writes from another diver's
    // client: one unreadable blob loses its own row's names, and the catalogue still opens.
    await applyPulledDiveSites(db, [site({ altNames: ['Teti wreck'] })]);
    await db.run(sql`update dive_sites set alt_names = '[{"x' where id = 'site-1'`);

    await expect(listDiveSites(db)).resolves.toEqual([
      expect.objectContaining({ id: 'site-1', altNames: [] }),
    ]);
  });
});

describe('what a read may offer (§5, and M2c drew the same line on the server)', () => {
  it('offers an active, untombstoned site', async () => {
    await applyPulledDiveSites(db, [site()]);
    expect((await listDiveSites(db)).map((row) => row.id)).toEqual(['site-1']);
    expect((await getDiveSite(db, 'site-1'))?.name).toBe('Blue Hole');
  });

  it('never offers a merged one, because offering it re-creates the duplicate', async () => {
    // §5's repair model is an admin setting `status` to `merged` with `merged_into` naming the
    // survivor. A pull delivers that row so the device is TOLD; autocomplete offering it would
    // put the duplicate straight back into the next dive.
    await applyPulledDiveSites(db, [site({ status: 'merged', mergedInto: 'site-2' })]);

    expect(await listDiveSites(db)).toEqual([]);
    expect(await getDiveSite(db, 'site-1')).toBeNull();
    // Told, though: the row is here, it is simply not on offer.
    expect((await storedSite('site-1'))?.mergedInto).toBe('site-2');
  });

  it('never offers a hidden one', async () => {
    await applyPulledDiveSites(db, [site({ status: 'hidden' })]);
    expect(await listDiveSites(db)).toEqual([]);
  });

  it('never offers a tombstoned one (§6, db/tombstone.ts)', async () => {
    await applyPulledDiveSites(db, [site({ deletedAt: '2026-08-17T00:00:00.000Z' })]);
    expect(await listDiveSites(db)).toEqual([]);
    expect(await getDiveSite(db, 'site-1')).toBeNull();
  });

  it('applies both halves of that filter to centres too', async () => {
    await applyPulledDiveCenters(db, [
      centre({ id: 'ok' }),
      centre({ id: 'merged', status: 'merged' }),
      centre({ id: 'gone', deletedAt: '2026-08-17T00:00:00.000Z' }),
    ]);

    expect((await listDiveCenters(db)).map((row) => row.id)).toEqual(['ok']);
    expect(await getDiveCenter(db, 'merged')).toBeNull();
  });
});

describe('the place as the diver sees it (#55)', () => {
  const MINE = { name: 'My Blue Hole', latitude: 28.5701, longitude: 34.5402 };
  const MY_CENTRE = { name: 'Aquarius Dahab', latitude: 28.49, longitude: 34.51 };
  const FIRST_PAGE = { after: null, size: 100 };
  /** The public place as the phone holds it, which `saveOwnChanges` folds against. */
  const held = <T extends PulledSite | PulledCenter>(row: T) => ({ ...row, dirty: false });

  beforeEach(async () => {
    await applyPulledDiveSites(db, [site(), site({ id: 'site-2', name: 'Canyon' })]);
    await applyPulledDiveCenters(db, [centre()]);
  });

  it('every one-shot read lays the diver’s name and position over the place', async () => {
    await saveOwnChanges(db, 'site', 'site-1', MINE, held(site()));
    await saveOwnChanges(db, 'center', 'centre-1', MY_CENTRE, held(centre()));

    expect(await getDiveSite(db, 'site-1')).toMatchObject({ ...MINE, country: 'EG', maxDepthM: 130 });
    expect(await getDiveCenter(db, 'centre-1')).toMatchObject({ ...MY_CENTRE, website: 'https://example.test' });
    const sites = await listDiveSites(db);
    expect(sites.find((row) => row.id === 'site-1')).toMatchObject(MINE);
    expect(sites.find((row) => row.id === 'site-2')).toMatchObject({ name: 'Canyon', latitude: 27.85 });
    expect((await listDiveCenters(db)).find((row) => row.id === 'centre-1')).toMatchObject(MY_CENTRE);
  });

  it('reads the public place again once the diver’s version is tombstoned', async () => {
    await saveOwnChanges(db, 'site', 'site-1', MINE, held(site()));
    await saveOwnChanges(db, 'center', 'centre-1', MY_CENTRE, held(centre()));
    // Every field back to the public value: nothing of the diver's is left, so each row is a tombstone.
    await saveOwnChanges(db, 'site', 'site-1', { name: 'Blue Hole', latitude: 27.85, longitude: 34.31 }, held(site()));
    await saveOwnChanges(db, 'center', 'centre-1', { name: 'Aquarius', latitude: 27.85, longitude: 34.31 }, held(centre()));

    expect(await getDiveSite(db, 'site-1')).toEqual(await storedSite('site-1'));
    expect((await listDiveSites(db)).find((row) => row.id === 'site-1')).toMatchObject({ name: 'Blue Hole', latitude: 27.85 });
    expect(await getDiveCenter(db, 'centre-1')).toMatchObject({ name: 'Aquarius', latitude: 27.85 });
    expect((await listDiveCenters(db)).find((row) => row.id === 'centre-1')?.name).toBe('Aquarius');
  });

  it('a version lays nothing over a place no read may offer', async () => {
    await applyPulledDiveSites(db, [site({ id: 'gone', status: 'merged', mergedInto: 'site-1' })]);
    await saveOwnChanges(db, 'site', 'gone', MINE, held(site({ id: 'gone' })));

    expect(await getDiveSite(db, 'gone')).toBeNull();
    expect((await listDiveSites(db)).map((row) => row.id).sort()).toEqual(['site-1', 'site-2']);
  });

  it('the held lists read the rows as held, for the export and whatever must not overlay', async () => {
    await saveOwnChanges(db, 'site', 'site-1', MINE, held(site()));
    await saveOwnChanges(db, 'center', 'centre-1', MY_CENTRE, held(centre()));

    expect((await listHeldDiveSites(db)).find((row) => row.id === 'site-1')).toEqual(await storedSite('site-1'));
    expect((await listHeldDiveSites(db)).find((row) => row.id === 'site-1')?.name).toBe('Blue Hole');
    expect((await listHeldDiveCenters(db)).map((row) => row.name)).toEqual(['Aquarius']);
    // Under the same filter as every read here.
    await applyPulledDiveSites(db, [site({ id: 'gone', status: 'merged' })]);
    expect((await listHeldDiveSites(db)).map((row) => row.id).sort()).toEqual(['site-1', 'site-2']);
  });

  it('the push sends the place as held, never the diver’s version over it', async () => {
    // A row this device owes the server, with a version of the diver's over it — the push must not
    // send the version as the place's own edit (the anti-goal).
    const own = await createDiveSite(db, { name: 'Blue Hole', latitude: 28.57, longitude: 34.54 }, 'pending');
    const ownCentre = await createDiveCenter(db, { name: 'Aquarius' }, 'pending');
    await saveOwnChanges(db, 'site', own.id, MINE, own);
    await saveOwnChanges(db, 'center', ownCentre.id, MY_CENTRE, ownCentre);
    expect((await getDiveSite(db, own.id))?.name).toBe('My Blue Hole');

    const pushed = await pendingDiveSites(db, FIRST_PAGE);
    expect(pushed).toEqual([await storedSite(own.id)]);
    expect(pushed[0]).toMatchObject({ name: 'Blue Hole', latitude: 28.57, longitude: 34.54 });
    expect((await pendingDiveCenters(db, FIRST_PAGE)).map((row) => row.name)).toEqual(['Aquarius']);
  });
});

describe('where a merge sends a dive (§5, M2r)', () => {
  it('reads the survivor out of exactly the rows every other read hides', async () => {
    // The read above proves a merged row is never OFFERED. This is the other half, and the two
    // are the same row: `pickable` filters it out of everything a diver picks from, and this
    // read is the one place that has to see it. A `mergeTargets` that applied `pickable` would
    // answer the empty map for ever, silently, and nothing else in the app would notice.
    await applyPulledDiveSites(db, [site({ status: 'merged', mergedInto: 'site-2' })]);

    expect(await listDiveSites(db)).toEqual([]);
    expect(Object.fromEntries(await diveSiteMergeTargets(db))).toEqual({ 'site-1': 'site-2' });
  });

  it('follows a chain of merges to its end, through rows only this read can see', async () => {
    // The case one merge cannot show. Two admin merges a month apart leave `a` pointing at `b`
    // and `b` at `c`; a device that reads one hop leaves the dive at `b`, which is a row
    // nothing shows — the very defect being fixed, one step further along.
    await applyPulledDiveSites(db, [
      site({ id: 'a', status: 'merged', mergedInto: 'b' }),
      site({ id: 'b', status: 'merged', mergedInto: 'c' }),
      site({ id: 'c' }),
    ]);

    expect(Object.fromEntries(await diveSiteMergeTargets(db))).toEqual({ a: 'c', b: 'c' });
  });

  it('answers nothing for a circular merge, and answers at all', async () => {
    // The data is the server's and the server is not this repository's. What matters here is
    // that this call RETURNS — a walk with no cycle guard hangs, and a hung suite reads as a
    // slow one (M2l). `domain/merges.test.ts` holds the shapes; this pins that a real table
    // full of them cannot stop a pull.
    await applyPulledDiveSites(db, [
      site({ id: 'a', status: 'merged', mergedInto: 'b' }),
      site({ id: 'b', status: 'merged', mergedInto: 'a' }),
      site({ id: 'self', status: 'merged', mergedInto: 'self' }),
    ]);

    expect(Object.fromEntries(await diveSiteMergeTargets(db))).toEqual({});
  });

  it('does not follow a hidden row, and does not stop reading because of one', async () => {
    await applyPulledDiveSites(db, [
      site({ id: 'withdrawn', status: 'hidden', mergedInto: 'somewhere' }),
      site({ id: 'folded', status: 'merged', mergedInto: 'survivor' }),
    ]);

    expect(Object.fromEntries(await diveSiteMergeTargets(db))).toEqual({ folded: 'survivor' });
  });

  it('still follows a merged row that was later tombstoned', async () => {
    // The merge happened; a deletion afterwards does not un-say it, and the dives at the folded
    // row still belong with the survivor's. Same reasoning as `pendingRows`' (db/dirty.ts).
    await applyPulledDiveSites(db, [
      site({ status: 'merged', mergedInto: 'site-2', deletedAt: '2026-08-17T00:00:00.000Z' }),
    ]);

    expect(Object.fromEntries(await diveSiteMergeTargets(db))).toEqual({ 'site-1': 'site-2' });
  });

  it('answers an empty map for a catalogue nobody has merged anything in', async () => {
    await applyPulledDiveSites(db, [site()]);
    expect(await diveSiteMergeTargets(db)).toEqual(new Map());
    expect(await diveCenterMergeTargets(db)).toEqual(new Map());
  });

  it('asks the same question of centres, which §5 merges in the same breath', async () => {
    // Not a courtesy: a dive carries `center_id` beside `site_id`, `tripKeyOf` groups trips by
    // the centre, and a merged centre splits one trip into two with nothing to show for it.
    await applyPulledDiveCenters(db, [
      centre({ id: 'a', status: 'merged', mergedInto: 'b' }),
      centre({ id: 'b', status: 'merged', mergedInto: 'c' }),
    ]);

    expect(Object.fromEntries(await diveCenterMergeTargets(db))).toEqual({ a: 'c', b: 'c' });
    // And the two tables are asked separately: a merged centre says nothing about sites.
    expect(await diveSiteMergeTargets(db)).toEqual(new Map());
  });
});

describe('applying what a pull returned (§7.2)', () => {
  it('writes a row this device has never seen, clean', async () => {
    const written = await applyPulledDiveSites(db, [site()]);

    expect(written).toEqual(['site-1']);
    expect((await storedSite('site-1'))?.dirty).toBe(false);
  });

  it('writes every column of it, derived from the table rather than listed', async () => {
    // §10 (M2b): "a helper is only a single owner if its output cannot lose a column". The
    // update set here comes from `getTableColumns`, so a column added to the catalogue is
    // carried by the next pull without anyone remembering — where a hand-written list produces
    // a column that arrives on first insert, looks right, and then never changes again.
    await applyPulledDiveSites(db, [site()]);

    const later = site({
      name: 'Blue Hole (north)',
      country: 'SD',
      latitude: 1.5,
      longitude: 2.5,
      salinity: 'fresh',
      waterBody: 'lake',
      entry: ['boat'],
      maxDepthM: 42,
      siteTypes: ['wreck', 'wall'],
      suitableFor: 'advanced',
      altNames: ['Teti wreck'],
      description: 'A steamer on the southern spur.',
      wreckName: 'Teti',
      wreckSunkYear: 1930,
      createdBy: 'diver-2',
      status: 'hidden',
      mergedInto: 'site-2',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-09-01T00:00:00.000Z',
      deletedAt: '2026-09-01T00:00:00.000Z',
    });
    await applyPulledDiveSites(db, [later]);

    const stored = await storedSite('site-1');
    const checked = Object.keys(getTableColumns(diveSites)).filter(
      (column) => column !== 'id' && column !== 'dirty',
    );
    // Floored: a column list that came back empty would make the loop below assert nothing.
    expect(checked.length).toBeGreaterThan(12);
    for (const column of checked) {
      expect(`${column}: ${String((stored as Record<string, unknown>)[column])}`).toBe(
        `${column}: ${String((later as Record<string, unknown>)[column])}`,
      );
    }
  });

  it('leaves a newer local row alone, and leaves its flag on', async () => {
    // The silent loss: a stale echo of a row the diver has just edited would otherwise
    // overwrite the edit — and clear the flag, so it would never be sent either.
    const created = await createDiveSite(db, { name: 'Shark Point' }, 'pending');

    const written = await applyPulledDiveSites(db, [
      site({ id: created.id, name: 'Stale Name', updatedAt: '2000-01-01T00:00:00.000Z' }),
    ]);

    expect(written).toEqual([]);
    const stored = await storedSite(created.id);
    expect(stored?.name).toBe('Shark Point');
    expect(stored?.dirty).toBe(true);
  });

  it('takes a newer server row over an older clean one, flag included', async () => {
    // The other half of §7's whole-row last-write-wins, on the rows it applies to: a row this
    // device has nothing outstanding on takes whatever the server last said.
    await applyPulledDiveSites(db, [site({ name: 'Shark Point', updatedAt: '2026-01-01T00:00:00.000Z' })]);

    const written = await applyPulledDiveSites(db, [
      site({ name: 'Shark Point (canonical)', updatedAt: '2099-01-01T00:00:00.000Z' }),
    ]);

    expect(written).toEqual(['site-1']);
    const stored = await storedSite('site-1');
    expect(stored?.name).toBe('Shark Point (canonical)');
    expect(stored?.dirty).toBe(false);
  });

  it('leaves a row this device still owes the server alone, however new the server’s copy is', async () => {
    // **M2g changed this case, and M2d's own test asserted the opposite** — that a newer server
    // row wins over a dirty local one and clears its flag. It was right about the rule §7 states
    // and wrong about what produces the comparison, which is a difference push made real:
    // `push_changes` restamps `updated_at` with the SERVER's clock, so the server's echo of a
    // row can carry a later timestamp than an edit made on this phone after the push went out —
    // purely because phones run behind. Under the old rule that echo wins, and the diver's edit
    // is gone with the flag that would have sent it. There is no second author in that story at
    // all; it is one device losing to itself.
    //
    // So a dirty row is left alone until it has gone up, and the server resolves the conflict on
    // the next push, which is where §7 puts that decision. `clearDirtyFlags` protects the flag
    // through a push; this protects the row it points at.
    const created = await createDiveSite(db, { name: 'Shark Point' }, 'pending');

    const written = await applyPulledDiveSites(db, [
      site({ id: created.id, name: 'Server echo', updatedAt: '2099-01-01T00:00:00.000Z' }),
    ]);

    expect(written).toEqual([]);
    const stored = await storedSite(created.id);
    expect(stored?.name).toBe('Shark Point');
    expect(stored?.dirty).toBe(true);
  });

  it('compares the timestamps as strings, in the ISO-Z spelling §7 makes the RPCs return', async () => {
    // M2a's trap, one layer down: `2026-09-02 09:00:00+00` and `2026-09-02T09:00:00.000Z` sort
    // differently, and the comparison here is SQLite's plain text comparison. This pins that
    // the two ISO-Z strings order the way their instants do.
    await applyPulledDiveSites(db, [site({ updatedAt: '2026-09-02T09:00:00.000Z' })]);
    await applyPulledDiveSites(db, [site({ name: 'A second earlier', updatedAt: '2026-09-02T08:59:59.999Z' })]);
    expect((await storedSite('site-1'))?.name).toBe('Blue Hole');

    await applyPulledDiveSites(db, [site({ name: 'A second later', updatedAt: '2026-09-02T09:00:00.001Z' })]);
    expect((await storedSite('site-1'))?.name).toBe('A second later');
  });

  it('writes nothing at all when a pull returned nothing', async () => {
    const created = await createDiveSite(db, { name: 'Shark Point' }, 'pending');

    expect(await applyPulledDiveSites(db, [])).toEqual([]);
    expect(await applyPulledDiveCenters(db, [])).toEqual([]);

    expect((await storedSite(created.id))?.dirty).toBe(true);
  });

  it('takes a whole catalogue in one call', async () => {
    const written = await applyPulledDiveSites(db, [
      site({ id: 'a', name: 'A' }),
      site({ id: 'b', name: 'B' }),
      site({ id: 'c', name: 'C' }),
    ]);

    expect(written.sort()).toEqual(['a', 'b', 'c']);
    expect((await listDiveSites(db)).map((row) => row.name).sort()).toEqual(['A', 'B', 'C']);
  });
});
