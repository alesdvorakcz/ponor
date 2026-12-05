import { eq } from 'drizzle-orm';

import { readSiteDetails, readSiteDetailsCopy, storeSiteDetails } from './siteDetailsCache';
import { siteDetailsCache } from './schema';
import { createTestDb, type TestDb } from './testDb';

/**
 * The phone's copy of a site's researched detail (#91): the document `site_details` returned,
 * stored as it came and parsed when read, so a page opened once works offline.
 */

let db: TestDb;
beforeEach(() => {
  db = createTestDb();
});

const DOCUMENT = { site_id: 'site-1', highlights: [{ text: 'Wall to 40 m', sources: [1] }], future_field: { kept: true } };

describe('the researched-detail cache (#91)', () => {
  it('stores the document and reads it back parsed', async () => {
    await storeSiteDetails(db, 'site-1', DOCUMENT, '2026-12-01T10:00:00.000Z');

    expect((await readSiteDetails(db, 'site-1'))?.highlights).toEqual([{ text: 'Wall to 40 m', sources: [1] }]);
    // Stored whole, a field this build does not know included, for the build that will.
    const rows = await db.select().from(siteDetailsCache).where(eq(siteDetailsCache.siteId, 'site-1'));
    expect(JSON.parse(rows[0]?.document ?? 'null')).toEqual(DOCUMENT);
    expect(rows[0]?.fetchedAt).toBe('2026-12-01T10:00:00.000Z');
  });

  it('replaces an earlier copy of the same site', async () => {
    await storeSiteDetails(db, 'site-1', DOCUMENT, '2026-12-01T10:00:00.000Z');
    await storeSiteDetails(db, 'site-1', { site_id: 'site-1' }, '2026-12-02T10:00:00.000Z');

    expect((await readSiteDetails(db, 'site-1'))?.highlights).toEqual([]);
    expect(await db.select().from(siteDetailsCache)).toHaveLength(1);
  });

  it('forgets a site the server has no detail for', async () => {
    await storeSiteDetails(db, 'site-1', DOCUMENT, '2026-12-01T10:00:00.000Z');
    await storeSiteDetails(db, 'site-1', null, '2026-12-02T10:00:00.000Z');

    expect(await readSiteDetails(db, 'site-1')).toBeNull();
    expect(await db.select().from(siteDetailsCache)).toEqual([]);
  });

  it('answers null for a site it never fetched, and for a copy it cannot read', async () => {
    expect(await readSiteDetails(db, 'never')).toBeNull();
    await db.insert(siteDetailsCache).values({ siteId: 'broken', document: '{not json', fetchedAt: 'x' });
    expect(await readSiteDetails(db, 'broken')).toBeNull();
  });

  it('reads the copy with the time it was saved', async () => {
    await storeSiteDetails(db, 'site-1', DOCUMENT, '2026-12-01T10:00:00.000Z');

    const copy = await readSiteDetailsCopy(db, 'site-1');
    expect(copy?.fetchedAt).toBe('2026-12-01T10:00:00.000Z');
    expect(copy?.details.highlights).toEqual([{ text: 'Wall to 40 m', sources: [1] }]);
    expect(await readSiteDetailsCopy(db, 'never')).toBeNull();
  });
});
