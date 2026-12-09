import { eq, sql } from 'drizzle-orm';

import type { DiveCenter, DiveSite } from '../domain/types';
import { stampLocalWrite, type PushPage } from './dirty';
import {
  applyPulledPlaceVersions,
  clearPlaceVersionDirtyFlags,
  countPendingPlaceVersions,
  dropOwnField,
  getOwnVersion,
  listOwnVersions,
  pendingPlaceVersions,
  saveOwnChanges,
  tombstoneAllPlaceVersions,
  toOwnVersions,
  type PulledPlaceVersion,
} from './placeVersions';
import { placeVersions } from './schema';
import { createTestDb, type TestDb } from './testDb';

const FIRST_PAGE: PushPage = { after: null, size: 100 };
const STAMP = '2026-12-01T09:00:00.000Z';

/** The public place, as the catalogue holds it: only the fields these tests look at are real. */
const publicSite = {
  id: 'site-1',
  name: 'Blue Hole',
  country: 'EG',
  latitude: 28.57,
  longitude: 34.54,
  entry: ['shore', 'boat'],
  maxDepthM: 100,
  description: null,
} as unknown as DiveSite;

const publicCentre = { id: 'centre-1', name: 'Aquarius', services: ['air', 'nitrox'], website: null } as unknown as DiveCenter;

const rowOf = async (db: TestDb, id: string) =>
  (await db.select().from(placeVersions).where(eq(placeVersions.id, id)))[0];

describe('the version a diver keeps of a public place (#55)', () => {
  let db: TestDb;
  beforeEach(() => {
    db = createTestDb();
  });

  it('a corrupt fields value reads as {}', async () => {
    await db.insert(placeVersions).values({
      id: 'site-1',
      kind: 'site',
      createdAt: STAMP,
      updatedAt: STAMP,
      dirty: false,
    });
    for (const garbage of ['not json', '[1,2]', '"text"', 'null', '7']) {
      await db.run(
        sql`update place_versions set fields = ${garbage}, waiting = ${garbage}`,
      );
      expect(await getOwnVersion(db, 'site-1')).toEqual({ id: 'site-1', kind: 'site', fields: {}, waiting: {} });
    }
  });

  it('drops a row whose kind is neither word', async () => {
    const rows = [
      { id: 'a', kind: 'site', fields: { name: 'x' }, waiting: {} },
      { id: 'b', kind: 'wreck', fields: {}, waiting: {} },
    ];
    expect(toOwnVersions(rows).map((version) => version.id)).toEqual(['a']);
  });

  it('saveOwnChanges stores only the changed fields and marks the row dirty', async () => {
    await saveOwnChanges(db, 'site', 'site-1', { name: 'The Blue Hole', country: 'EG' }, publicSite);

    expect(await getOwnVersion(db, 'site-1')).toEqual({
      id: 'site-1',
      kind: 'site',
      fields: { name: 'The Blue Hole' },
      waiting: {},
    });
    const row = await rowOf(db, 'site-1');
    expect(row?.dirty).toBe(true);
    expect(row?.deletedAt).toBeNull();
    expect(await countPendingPlaceVersions(db)).toBe(1);
    expect((await listOwnVersions(db)).length).toBe(1);
  });

  it('lays a second save over the first', async () => {
    await saveOwnChanges(db, 'site', 'site-1', { name: 'Mine' }, publicSite);
    await saveOwnChanges(db, 'site', 'site-1', { max_depth_m: 90 }, publicSite);
    expect((await getOwnVersion(db, 'site-1'))?.fields).toEqual({ name: 'Mine', max_depth_m: 90 });
  });

  it('a field set back to the public value folds', async () => {
    await saveOwnChanges(db, 'site', 'site-1', { name: 'Mine', entry: ['boat', 'shore'] }, publicSite);
    // A set in another order is the same set; the name is back to the public one.
    expect((await getOwnVersion(db, 'site-1'))?.fields).toEqual({ name: 'Mine' });
    await saveOwnChanges(db, 'site', 'site-1', { name: ' Blue Hole ' }, publicSite);
    expect(await getOwnVersion(db, 'site-1')).toBeNull();
  });

  it('keys the wire names to the row names, centres included', async () => {
    await saveOwnChanges(db, 'center', 'centre-1', { services: ['nitrox', 'air'], website: 'https://a.example' }, publicCentre);
    expect((await getOwnVersion(db, 'centre-1'))?.fields).toEqual({ website: 'https://a.example' });
  });

  it('the position goes and folds as a pair', async () => {
    await saveOwnChanges(db, 'site', 'site-1', { latitude: 28.6, longitude: 34.54 }, publicSite);
    expect((await getOwnVersion(db, 'site-1'))?.fields).toEqual({ latitude: 28.6, longitude: 34.54 });

    // One half equal is still a different position: both halves stay.
    await saveOwnChanges(db, 'site', 'site-1', { name: 'Mine' }, publicSite);
    await dropOwnField(db, 'site', 'site-1', 'position');
    expect((await getOwnVersion(db, 'site-1'))?.fields).toEqual({ name: 'Mine' });

    await saveOwnChanges(db, 'site', 'site-1', { latitude: 28.6, longitude: 34.54 }, publicSite);
    await saveOwnChanges(db, 'site', 'site-1', { latitude: 28.57, longitude: 34.54 }, publicSite);
    expect((await getOwnVersion(db, 'site-1'))?.fields).toEqual({ name: 'Mine' });
  });

  it('dropOwnField takes one field back and leaves the rest', async () => {
    await saveOwnChanges(db, 'site', 'site-1', { name: 'Mine', max_depth_m: 90 }, publicSite);
    await dropOwnField(db, 'site', 'site-1', 'max_depth_m');
    expect((await getOwnVersion(db, 'site-1'))?.fields).toEqual({ name: 'Mine' });
    // Nothing held for it: nothing written.
    await clearPlaceVersionDirtyFlags(db, [{ id: 'site-1', updatedAt: (await rowOf(db, 'site-1'))?.updatedAt ?? '' }]);
    await dropOwnField(db, 'site', 'site-1', 'country');
    await dropOwnField(db, 'site', 'nowhere', 'name');
    expect(await countPendingPlaceVersions(db)).toBe(0);
  });

  it('the last field dropped makes a tombstone; the next save revives the same id', async () => {
    await saveOwnChanges(db, 'site', 'site-1', { name: 'Mine' }, publicSite);
    await dropOwnField(db, 'site', 'site-1', 'name');

    const gone = await rowOf(db, 'site-1');
    expect(gone?.deletedAt).not.toBeNull();
    expect(gone?.dirty).toBe(true);
    expect(await getOwnVersion(db, 'site-1')).toBeNull();
    expect(await listOwnVersions(db)).toEqual([]);

    await saveOwnChanges(db, 'site', 'site-1', { name: 'Again' }, publicSite);
    const back = await rowOf(db, 'site-1');
    expect(back?.deletedAt).toBeNull();
    expect(back?.createdAt).toBe(gone?.createdAt);
    expect((await getOwnVersion(db, 'site-1'))?.fields).toEqual({ name: 'Again' });
    expect((await db.select().from(placeVersions)).length).toBe(1);
  });

  it('a revived tombstone starts from nothing, not from what the dead version held', async () => {
    await saveOwnChanges(db, 'site', 'site-1', { name: 'Mine', max_depth_m: 90 }, publicSite);
    await saveOwnChanges(db, 'site', 'site-1', { name: 'Blue Hole', max_depth_m: 100 }, publicSite);
    await saveOwnChanges(db, 'site', 'site-1', { description: 'text' }, publicSite);
    expect((await getOwnVersion(db, 'site-1'))?.fields).toEqual({ description: 'text' });
  });

  it('saveOwnChanges never adds a mark, and keeps those of the fields it leaves as they were', async () => {
    await applyPulledPlaceVersions(db, [pulled('site-1', { fields: { name: 'Mine' }, waiting: { name: 'sugg-1' } })]);
    await saveOwnChanges(db, 'site', 'site-1', { max_depth_m: 90, name: 'Mine' }, publicSite);
    expect(await getOwnVersion(db, 'site-1')).toEqual({
      id: 'site-1',
      kind: 'site',
      fields: { name: 'Mine', max_depth_m: 90 },
      waiting: { name: 'sugg-1' },
    });
    await dropOwnField(db, 'site', 'site-1', 'max_depth_m');
    expect((await getOwnVersion(db, 'site-1'))?.waiting).toEqual({ name: 'sugg-1' });
  });

  // R17: an *Only me* change made offline after the field was suggested is no longer waiting on that
  // suggestion — the server's push drops the mark too — so the phone drops it at the save, and the line
  // reads *yours* (with *Use the public version*) at once, not after the next push answers.
  it('a save drops the marks of the fields it changes, each half of the position as the server does', async () => {
    await applyPulledPlaceVersions(db, [
      pulled('site-1', {
        fields: { name: 'Mine', max_depth_m: 90, latitude: 28.6, longitude: 34.5 },
        waiting: { name: 'sugg-1', max_depth_m: 'sugg-1', latitude: 'sugg-2', longitude: 'sugg-2' },
      }),
    ]);
    // The pin moved north: the latitude's mark goes, the longitude's stays as the push would leave it,
    // and the position, no longer marked on both halves, reads *yours* (R8).
    await saveOwnChanges(db, 'site', 'site-1', { name: 'Mine again', latitude: 28.7, longitude: 34.5 }, publicSite);
    expect((await getOwnVersion(db, 'site-1'))?.waiting).toEqual({ max_depth_m: 'sugg-1', longitude: 'sugg-2' });
    // Set back to the public value, the field goes, and its mark with it.
    await saveOwnChanges(db, 'site', 'site-1', { max_depth_m: 100 }, publicSite);
    expect(await getOwnVersion(db, 'site-1')).toEqual({
      id: 'site-1',
      kind: 'site',
      fields: { name: 'Mine again', latitude: 28.7, longitude: 34.5 },
      waiting: { longitude: 'sugg-2' },
    });
    // Taking the position back drops what is left of its marks.
    await dropOwnField(db, 'site', 'site-1', 'position');
    expect((await getOwnVersion(db, 'site-1'))?.waiting).toEqual({});
  });

  it('a tombstone keeps no mark, and a revived one starts with none', async () => {
    await applyPulledPlaceVersions(db, [pulled('site-1', { fields: { name: 'Mine' }, waiting: { name: 'sugg-1' } })]);
    await saveOwnChanges(db, 'site', 'site-1', { name: 'Blue Hole' }, publicSite);
    expect((await rowOf(db, 'site-1'))?.waiting).toEqual({});
    // A tombstone pulled with marks (another build's) revives with none.
    await applyPulledPlaceVersions(db, [
      pulled('site-1', { fields: {}, waiting: { name: 'sugg-1' }, deletedAt: STAMP, updatedAt: '2099-02-01T00:00:00.000Z' }),
    ]);
    await saveOwnChanges(db, 'site', 'site-1', { name: 'Mine' }, publicSite);
    expect(await getOwnVersion(db, 'site-1')).toEqual({ id: 'site-1', kind: 'site', fields: { name: 'Mine' }, waiting: {} });
  });

  it('never stores half a position: a lone half is made whole from the held pair, or left out', async () => {
    await saveOwnChanges(db, 'site', 'site-1', { latitude: 28.6 }, publicSite);
    expect(await getOwnVersion(db, 'site-1')).toBeNull();
    await saveOwnChanges(db, 'site', 'site-1', { name: 'Mine', longitude: 34.6 }, publicSite);
    expect((await getOwnVersion(db, 'site-1'))?.fields).toEqual({ name: 'Mine' });

    await saveOwnChanges(db, 'site', 'site-1', { latitude: 28.6, longitude: 34.6 }, publicSite);
    await saveOwnChanges(db, 'site', 'site-1', { latitude: 28.7 }, publicSite);
    expect((await getOwnVersion(db, 'site-1'))?.fields).toEqual({ name: 'Mine', latitude: 28.7, longitude: 34.6 });

    // Half a pair held already (another build's row) is not kept by the next save.
    await db.update(placeVersions).set({ fields: { name: 'Mine', latitude: 28.7 } }).where(eq(placeVersions.id, 'site-1'));
    await saveOwnChanges(db, 'site', 'site-1', { description: 'Mine' }, publicSite);
    expect((await getOwnVersion(db, 'site-1'))?.fields).toEqual({ name: 'Mine', description: 'Mine' });
  });

  it('dropOwnField of either half drops the pair', async () => {
    await saveOwnChanges(db, 'site', 'site-1', { name: 'Mine', latitude: 28.6, longitude: 34.6 }, publicSite);
    await dropOwnField(db, 'site', 'site-1', 'latitude');
    expect((await getOwnVersion(db, 'site-1'))?.fields).toEqual({ name: 'Mine' });
    await saveOwnChanges(db, 'site', 'site-1', { latitude: 28.6, longitude: 34.6 }, publicSite);
    await dropOwnField(db, 'site', 'site-1', 'longitude');
    expect((await getOwnVersion(db, 'site-1'))?.fields).toEqual({ name: 'Mine' });
  });

  it('a save that changes nothing does not stamp', async () => {
    await saveOwnChanges(db, 'site', 'site-1', { name: 'Mine' }, publicSite);
    const first = await rowOf(db, 'site-1');
    await clearPlaceVersionDirtyFlags(db, [{ id: 'site-1', updatedAt: first?.updatedAt ?? '' }]);

    await saveOwnChanges(db, 'site', 'site-1', { name: 'Mine', country: 'EG' }, publicSite);
    await saveOwnChanges(db, 'site', 'site-1', {}, publicSite);

    const after = await rowOf(db, 'site-1');
    expect(after?.updatedAt).toBe(first?.updatedAt);
    expect(after?.dirty).toBe(false);
    // Nothing held and nothing to hold writes no row at all.
    await saveOwnChanges(db, 'site', 'other', { name: 'Blue Hole' }, publicSite);
    expect(await rowOf(db, 'other')).toBeUndefined();
  });
});

function pulled(id: string, over: Partial<PulledPlaceVersion> = {}): PulledPlaceVersion {
  return {
    id,
    kind: 'site',
    fields: {},
    waiting: {},
    createdAt: STAMP,
    updatedAt: '2099-01-01T00:00:00.000Z',
    deletedAt: null,
    ...over,
  };
}

describe('the sync wrappers follow dirty.ts’ contract', () => {
  it('a pull lays rows down clean, and a pushed page clears only what it sent', async () => {
    const db = createTestDb();
    await applyPulledPlaceVersions(db, [pulled('p1', { fields: { name: 'A' } })]);
    expect((await rowOf(db, 'p1'))?.dirty).toBe(false);
    expect(await countPendingPlaceVersions(db)).toBe(0);

    await saveOwnChanges(db, 'site', 'p2', { name: 'B' }, publicSite);
    const page = await pendingPlaceVersions(db, FIRST_PAGE);
    expect(page.map((row) => row.id)).toEqual(['p2']);
    const cleared = await clearPlaceVersionDirtyFlags(db, page.map((row) => ({ id: row.id, updatedAt: row.updatedAt })));
    expect(cleared).toEqual(['p2']);
    expect(await countPendingPlaceVersions(db)).toBe(0);
  });

  it('the start over tombstones every version and flags it for the push', async () => {
    const db = createTestDb();
    await applyPulledPlaceVersions(db, [pulled('p1', { fields: { name: 'A' } })]);
    const ids = await tombstoneAllPlaceVersions(db, stampLocalWrite());
    expect(ids).toEqual(['p1']);
    expect((await rowOf(db, 'p1'))?.deletedAt).not.toBeNull();
    expect(await countPendingPlaceVersions(db)).toBe(1);
  });
});
