import type { DiveRegion } from '../domain/types';
import { applyPulledRegions, liveRegionsQuery } from './regions';
import { diveRegions } from './schema';
import { createTestDb, type TestDb } from './testDb';

/**
 * The curated region list (#91, DESIGN.md §6) arrives by pull and is never written here, so its
 * one rule is §7.2's: a row replaces the copy here only when it is newer, and a tombstone is a row.
 */

let db: TestDb;
beforeEach(() => {
  db = createTestDb();
});

const region = (over: Partial<DiveRegion> = {}): DiveRegion => ({
  id: 'r-bali',
  name: 'Bali',
  countries: ['ID'],
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  deletedAt: null,
  ...over,
});

async function stored() {
  const rows = await db.select().from(diveRegions).orderBy(diveRegions.id);
  return rows.map((row) => [row.id, row.name, row.countries, row.deletedAt]);
}

describe('the region list a pull delivers (#91)', () => {
  it('applies regions by updated_at, tombstones included', async () => {
    expect(await applyPulledRegions(db, [region()])).toEqual(['r-bali']);

    // Newer replaces; older is ignored rather than rolling the name back.
    await applyPulledRegions(db, [region({ name: 'Bali & Lombok', updatedAt: '2026-12-02T00:00:00.000Z' })]);
    expect(await applyPulledRegions(db, [region({ name: 'Bali (old)', updatedAt: '2026-11-01T00:00:00.000Z' })])).toEqual([]);

    // A retired region is stored as retired, not deleted: a place may still point at it.
    await applyPulledRegions(db, [region({ id: 'r-gone', name: 'Gone', deletedAt: '2026-12-02T00:00:00.000Z' })]);

    expect(await stored()).toEqual([
      ['r-bali', 'Bali & Lombok', ['ID'], null],
      ['r-gone', 'Gone', ['ID'], '2026-12-02T00:00:00.000Z'],
    ]);
  });

  it('writes every column of a newer row, derived from the table rather than listed', async () => {
    await applyPulledRegions(db, [region()]);
    await applyPulledRegions(db, [
      region({ countries: ['ID', 'TL'], deletedAt: '2026-12-03T00:00:00.000Z', updatedAt: '2026-12-03T00:00:00.000Z' }),
    ]);
    expect(await stored()).toEqual([['r-bali', 'Bali', ['ID', 'TL'], '2026-12-03T00:00:00.000Z']]);
  });

  it('answers nothing for nothing', async () => {
    expect(await applyPulledRegions(db, [])).toEqual([]);
  });
});

// #93: the site page's region line and (Task 8) the directory's filter read the live list.
describe('the live region list', () => {
  it('reads every region but a retired one', async () => {
    await applyPulledRegions(db, [
      region(),
      region({ id: 'r-red', name: 'Red Sea', countries: ['EG'] }),
      region({ id: 'r-gone', name: 'Gone', deletedAt: '2026-12-02T00:00:00.000Z' }),
    ]);
    const rows = await liveRegionsQuery(db);
    expect(rows.map((row) => row.id).sort()).toEqual(['r-bali', 'r-red']);
    expect(rows.find((row) => row.id === 'r-red')).toEqual(region({ id: 'r-red', name: 'Red Sea', countries: ['EG'] }));
  });
});
