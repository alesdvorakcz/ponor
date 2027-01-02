import { getTableColumns } from 'drizzle-orm';

import type { DiveRegion } from '../domain/types';
import { APPLY_BATCH_ROWS, inBatches } from './batches';
import * as room from './makeRoom';
import { applyPulledDiveSites, type PulledSite } from './catalogue';
import { applyPulledDives, createDive, getDive, updateDive } from './dives';
import { applyPulledRegions } from './regions';
import { certifications, diveCenters, diveRegions, diveSamples, diveSites, dives, gearItems, placeVersions } from './schema';
import { createTestDb } from './testDb';

/**
 * A pull writes its rows a batch at a time (#76). SQLite gives one statement 32,766 bound values
 * (`SQLITE_MAX_VARIABLE_NUMBER`), and the catalogue passes that: 3,726 sites of 27 columns are about
 * 100,000. And a write is synchronous here, so between two batches the thread is given back.
 */

/** SQLite's own limit on the values one statement may bind. */
const MAX_BOUND_VALUES = 32_766;

const CREATED = '2026-12-01T00:00:00.000Z';

function site(n: number): PulledSite {
  return {
    id: `site-${String(n).padStart(5, '0')}`,
    name: `Site ${n}`,
    country: 'EG',
    latitude: 27,
    longitude: 34,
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
    createdAt: CREATED,
    updatedAt: CREATED,
    deletedAt: null,
  };
}

const region = (n: number): DiveRegion => ({
  id: `r-${n}`,
  name: `Region ${n}`,
  countries: ['EG'],
  createdAt: CREATED,
  updatedAt: CREATED,
  deletedAt: null,
});

const many = <T>(count: number, make: (n: number) => T): T[] => Array.from({ length: count }, (_, n) => make(n));

describe('writing in batches (#76)', () => {
  it('hands the rows over in order, a batch at a time, and collects the answers', async () => {
    const seen: number[][] = [];
    const answer = await inBatches(many(250, (n) => n), async (batch) => {
      seen.push([...batch]);
      return batch.map(String);
    });

    expect(seen.map((batch) => batch.length)).toEqual([100, 100, 50]);
    expect(seen.flat()).toEqual(many(250, (n) => n));
    expect(answer).toEqual(many(250, String));
  });

  it('waits for one batch before it starts the next', async () => {
    const order: string[] = [];
    await inBatches(many(150, (n) => n), async (batch) => {
      order.push(`start ${batch[0]}`);
      await Promise.resolve();
      order.push(`end ${batch[0]}`);
      return [];
    });
    expect(order).toEqual(['start 0', 'end 0', 'start 100', 'end 100']);
  });

  it('gives the thread back between two batches, and not after the last', async () => {
    const order: string[] = [];
    setTimeout(() => order.push('a touch, a frame, a keystroke'), 0);
    const rest = inBatches(many(150, (n) => n), async (batch) => {
      order.push(`batch of ${batch.length}`);
      return [];
    });
    await rest;
    expect(order).toEqual(['batch of 100', 'a touch, a frame, a keystroke', 'batch of 50']);

    // One batch is the ordinary sync: it takes no timer at all, so nothing waits on one.
    jest.useFakeTimers();
    try {
      await inBatches(many(APPLY_BATCH_ROWS, (n) => n), async () => []);
      expect(jest.getTimerCount()).toBe(0);
    } finally {
      jest.useRealTimers();
    }
  });

  it('asks for room before every batch, and writes only once it has it (#151)', async () => {
    // In Safari a write that has to grow the file asks the main thread for room, and a synchronous
    // write keeps the main thread from answering. So each batch waits for the room it may need.
    const order: string[] = [];
    jest.spyOn(room, 'makeRoom').mockImplementation(
      () => new Promise<void>((resolve) => setTimeout(() => { order.push('room'); resolve(); }, 0)),
    );
    try {
      await inBatches(many(150, (n) => n), async (batch) => {
        order.push(`batch of ${batch.length}`);
        return [];
      });
    } finally {
      jest.restoreAllMocks();
    }
    expect(order).toEqual(['room', 'batch of 100', 'room', 'batch of 50']);
  });

  it('does nothing for nothing', async () => {
    const write = jest.fn(async () => []);
    expect(await inBatches([], write)).toEqual([]);
    expect(write).not.toHaveBeenCalled();
  });

  it('stops at the batch that failed, keeping what went before it', async () => {
    const written: number[] = [];
    await expect(
      inBatches(many(300, (n) => n), async (batch) => {
        if (batch[0] === 100) throw new Error('disk full');
        written.push(...batch);
        return [];
      }),
    ).rejects.toThrow('disk full');
    expect(written.length).toBe(100);
  });

  it.each([
    ['dives', dives],
    ['certifications', certifications],
    ['gear_items', gearItems],
    ['place_versions', placeVersions],
    ['dive_samples', diveSamples],
    ['dive_sites', diveSites],
    ['dive_centers', diveCenters],
    ['dive_regions', diveRegions],
  ])('a batch of %s fits in one statement', (_name, table) => {
    expect(Object.keys(getTableColumns(table)).length * APPLY_BATCH_ROWS).toBeLessThan(MAX_BOUND_VALUES);
  });
});

describe('a catalogue larger than one statement can hold (#76)', () => {
  it('applies 3,726 sites, which one statement refuses', async () => {
    const statements: string[] = [];
    const db = createTestDb({ onStatement: (sql) => statements.push(sql) });
    const before = statements.length;

    const ids = await applyPulledDiveSites(db, many(3_726, site));

    expect(ids.length).toBe(3_726);
    expect((await db.select({ id: diveSites.id }).from(diveSites)).length).toBe(3_726);
    const inserts = statements.slice(before).filter((sql) => sql.startsWith('insert'));
    expect(inserts.length).toBe(38);
  });

  it('applies 4,000 regions the same way', async () => {
    const statements: string[] = [];
    const db = createTestDb({ onStatement: (sql) => statements.push(sql) });

    expect((await applyPulledRegions(db, many(4_000, region))).length).toBe(4_000);
    expect(statements.filter((sql) => sql.startsWith('insert into "dive_regions"')).length).toBe(40);
  });

  it('leaves alone a row the diver edits between two batches', async () => {
    const db = createTestDb();
    const mine = await createDive(db, { date: '2026-11-30', notes: 'mine' });
    const pulled = many(150, (n) => ({ ...mine, id: `dive-${n}`, notes: `from the server ${n}` }));
    await applyPulledDives(db, pulled);

    const newer = pulled.map((row) => ({ ...row, notes: 'newer', updatedAt: '2999-01-01T00:00:00.000Z' }));
    const applying = applyPulledDives(db, newer);
    await updateDive(db, 'dive-149', { notes: 'typed while it downloaded' });
    await applying;

    expect((await getDive(db, 'dive-0'))?.notes).toBe('newer');
    expect((await getDive(db, 'dive-149'))?.notes).toBe('typed while it downloaded');
  });
});
