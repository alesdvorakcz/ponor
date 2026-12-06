import { eq } from 'drizzle-orm';

import { stampLocalWrite, type PushPage } from './dirty';
import {
  applyPulledGearItems,
  countPendingGearItems,
  createGearItem,
  getGearItem,
  listGearItems,
  pendingGearItems,
  softDeleteGearItem,
  toGearItems,
  tombstoneAllGearItems,
  updateGearItem,
  type PulledGearItem,
} from './gearItems';
import { gearItems } from './schema';
import { createTestDb, type TestDb } from './testDb';

/** The first page of a push set, big enough for any test here that reads one directly. */
const FIRST_PAGE: PushPage = { after: null, size: 100 };

/**
 * **The diver's own gear (#58), at the repository.**
 *
 * The flag, the erase and the census of every write path are `dirty.test.ts`'s and
 * `wipe.test.ts`' subjects; this file holds what is specific to this table, and all of it fails
 * silently, as it does for `certifications.test.ts`, the model this file follows:
 *
 * · **Every column is nullable**, so `undefined` = don't touch and `null` = clear are two
 *   instructions on all three fields. `retiredAt` is the one that shows why: *Put back in use*
 *   is a `null`, and a carried `undefined` that wrote through would retire or un-retire an item
 *   nobody touched.
 * · **A write that changes nothing must not advance `updated_at`** (§6, §7). The editor hands
 *   over every field on every save, so an unchanged Save arrives as a full patch.
 * · **The order is `compareGear`'s**, applied here so the awaited read and `useGearItems`' live
 *   one cannot disagree, and retired items stay in it: a retired item still resolves on the
 *   dives that hold it.
 */

let db: TestDb;
beforeEach(() => {
  db = createTestDb();
});

/** Long enough for `new Date().toISOString()` to move — the other repositories' own `tick`. */
const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const aTorch = () => createGearItem(db, { name: 'Big Blue 1200', type: 'torch' });

/** The row as the column actually holds it, past every read that filters or maps. */
async function storedRow(id: string): Promise<Record<string, unknown>> {
  const rows = await db.select().from(gearItems).where(eq(gearItems.id, id));
  const row = rows.at(0);
  if (row === undefined) throw new Error(`no gear item ${id}`);
  return row as unknown as Record<string, unknown>;
}

describe('creating an item', () => {
  it('stores what it was given, flagged to go up, under a UUIDv7 of its own', async () => {
    const torch = await aTorch();

    expect(torch.id).toMatch(UUID_V7);
    expect(torch.createdAt).toBe(torch.updatedAt);
    expect(await storedRow(torch.id)).toMatchObject({
      name: 'Big Blue 1200',
      type: 'torch',
      retiredAt: null,
      deletedAt: null,
      dirty: true,
    });
    const second = await createGearItem(db, { type: 'mask' });
    expect(second.id).not.toBe(torch.id);
  });

  /**
   * §6's rule, and `gearRefusal` (domain/gear.ts) is where an item with neither a name nor a
   * type is refused: on the editor, which can say so. A repository that refused it as well would
   * be a second copy of that verdict with nothing to tell the diver — and a pulled row may
   * legitimately carry any subset.
   */
  it('accepts an item with nothing in it, answering every field as null rather than missing', async () => {
    const blank = await createGearItem(db);

    expect(blank).toMatchObject({ name: null, type: null, retiredAt: null });
    expect('type' in (await createGearItem(db, { name: 'Wing' }))).toBe(true);
  });

  /** Stored as the word it was given, no enum and no CHECK (§10's store-and-flag): a type this
   * build does not know is drawn and sorted as `other`, never refused or rewritten. */
  it('keeps a type this build does not know exactly as given', async () => {
    const scooter = await createGearItem(db, { name: 'Seabob', type: 'scooter' });

    expect((await getGearItem(db, scooter.id))?.type).toBe('scooter');
  });
});

describe('editing an item', () => {
  it('changes the field it was handed and leaves the others alone', async () => {
    const torch = await aTorch();

    await updateGearItem(db, torch.id, { name: 'Big Blue 1500' });

    expect(await getGearItem(db, torch.id)).toMatchObject({ name: 'Big Blue 1500', type: 'torch' });
  });

  it('leaves a field carried as undefined where it was, and clears one set to null', async () => {
    const torch = await aTorch();

    await updateGearItem(db, torch.id, { name: undefined, type: null });

    expect(await getGearItem(db, torch.id)).toMatchObject({ name: 'Big Blue 1200', type: null });
  });

  /**
   * **A write that changes nothing must not advance `updated_at`** (§6, §7): the device that did
   * nothing would otherwise win the whole-row conflict against the one that did. The patch is
   * the shape the editor sends — every field, every time — so only a per-field comparison
   * against the stored row can tell it from an edit. And no write means no flag.
   */
  it('writes nothing for a full patch of the values already stored, clock and flag included', async () => {
    const torch = await aTorch();
    await db.update(gearItems).set({ dirty: false }).where(eq(gearItems.id, torch.id));
    await tick();

    await updateGearItem(db, torch.id, { name: 'Big Blue 1200', type: 'torch', retiredAt: null });

    expect(await storedRow(torch.id)).toMatchObject({ updatedAt: torch.updatedAt, dirty: false });
  });

  it('treats a patch of nothing but carried undefineds as a no-op, clock included', async () => {
    const torch = await aTorch();
    await tick();

    await updateGearItem(db, torch.id, { name: undefined, retiredAt: undefined });

    expect(await storedRow(torch.id)).toMatchObject({ updatedAt: torch.updatedAt });
  });

  /** The other side of the same rule, so the no-op cases above cannot pass because nothing
   * ever writes. */
  it('advances the clock for an edit that really changes something', async () => {
    const torch = await aTorch();
    await tick();

    await updateGearItem(db, torch.id, { type: 'camera' });

    expect((await storedRow(torch.id)).updatedAt).not.toBe(torch.updatedAt);
  });

  /** Drizzle's SET builder drops a key that names no column and runs the update anyway, so a
   * mistyped patch would succeed and bump `updated_at` — `updateCertification`'s reason. */
  it('refuses a key that names no column, even one carried as undefined', async () => {
    const torch = await aTorch();
    const patch = (value: unknown) => ({ brand: value }) as unknown as Parameters<typeof updateGearItem>[2];

    await expect(updateGearItem(db, torch.id, patch('Apeks'))).rejects.toThrow(/unknown field/);
    await expect(updateGearItem(db, torch.id, patch(undefined))).rejects.toThrow(/unknown field/);
    expect(await storedRow(torch.id)).toMatchObject({ updatedAt: torch.updatedAt });
  });

  it('refuses an id that names nothing live', async () => {
    await expect(updateGearItem(db, 'not-an-item', { name: 'Fins' })).rejects.toThrow(/not found/);
  });
});

describe('retiring an item', () => {
  /**
   * Retire is an edit like any other — the item page writes `retiredAt` through the one update
   * path, with a typed rename beside it if there is one — and *Put back in use* is the same path
   * clearing it. A retired item is still the diver's: it stays in every read, so the dives that
   * hold it go on resolving it, and only the dive form stops offering it.
   */
  it('stamps retiredAt through the update, keeps the item in the list, and puts it back with null', async () => {
    const torch = await aTorch();
    const when = '2026-12-01T09:00:00.000Z';
    await tick();

    await updateGearItem(db, torch.id, { retiredAt: when, name: 'Old Big Blue' });

    expect(await storedRow(torch.id)).toMatchObject({ retiredAt: when, name: 'Old Big Blue', dirty: true });
    expect((await storedRow(torch.id)).updatedAt).not.toBe(torch.updatedAt);
    expect((await listGearItems(db)).map((item) => item.id)).toEqual([torch.id]);

    await updateGearItem(db, torch.id, { retiredAt: null });

    expect((await getGearItem(db, torch.id))?.retiredAt).toBeNull();
  });
});

describe('deleting an item', () => {
  /** Soft, never hard (§6): the tombstone is what carries the deletion to the diver's other
   * devices (§7.2), and every read filters it out at once. */
  it('tombstones it and takes it out of every read', async () => {
    const torch = await aTorch();
    const mask = await createGearItem(db, { name: 'Frameless', type: 'mask' });

    await softDeleteGearItem(db, torch.id);

    expect(await getGearItem(db, torch.id)).toBeNull();
    expect((await listGearItems(db)).map((item) => item.id)).toEqual([mask.id]);
    expect(await storedRow(torch.id)).toMatchObject({ deletedAt: expect.any(String) as unknown, dirty: true });
  });

  /** "Nothing may silently do nothing" — `softDeleteDive`'s rule. */
  it('refuses an id that names nothing live, and refuses to edit what it deleted', async () => {
    const torch = await aTorch();
    await softDeleteGearItem(db, torch.id);

    await expect(softDeleteGearItem(db, torch.id)).rejects.toThrow(/not found/);
    await expect(softDeleteGearItem(db, 'not-an-item')).rejects.toThrow(/not found/);
    await expect(updateGearItem(db, torch.id, { name: 'Back' })).rejects.toThrow(/not found/);
  });
});

describe('reading the gear list', () => {
  /**
   * `compareGear`'s order (domain/gear.ts): the form's type order, an unknown or missing type as
   * `other`, then the label. Asserted at the repository because one that forgot to sort would
   * return creation order, which looks right for exactly as long as items are added in it.
   */
  it('reads in type order, unknown and missing types with the others, retired items included', async () => {
    const add = (name: string, type: string | null, retiredAt: string | null = null) =>
      createGearItem(db, { name, type, retiredAt });
    await add('Seabob', 'scooter');
    await add('Big Blue', 'torch', '2026-11-01T00:00:00.000Z');
    await add('Hydros', 'bcd');
    await add('Bag', null);
    await add('Apeks', 'regulator');
    await add('Alpha', 'torch');

    expect((await listGearItems(db)).map((item) => item.name)).toEqual([
      'Apeks',
      'Hydros',
      'Alpha',
      'Big Blue',
      'Bag',
      'Seabob',
    ]);
  });

  /** `toGearItems` sorts what it is handed rather than trusting the caller's order, because
   * `useLiveQuery` makes no ordering promise at all. */
  it('sorts rows handed to it out of order', async () => {
    await createGearItem(db, { name: 'Apeks', type: 'regulator' });
    await createGearItem(db, { name: 'Fins', type: 'fins' });
    const rows = await db.select().from(gearItems);

    expect(rows.length).toBe(2);
    expect(toGearItems([...rows].reverse()).map((item) => item.name)).toEqual(['Apeks', 'Fins']);
  });

  it('reads an empty list as an empty list rather than failing', async () => {
    expect(await listGearItems(db)).toEqual([]);
    expect(await getGearItem(db, 'not-an-item')).toBeNull();
  });
});

describe('the sync helpers', () => {
  /**
   * A pulled item lands column for column and clean (§7.1: a row that came down does not have
   * to go up) — a full row, so a column the generic pull rule lost would show here as the one
   * field that came back wrong.
   */
  it('lands a pulled item with every column as sent, clean', async () => {
    const pulled: PulledGearItem = {
      id: '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b',
      name: 'Hydros Pro',
      type: 'bcd',
      retiredAt: '2026-10-01T08:00:00.000Z',
      createdAt: '2026-01-02T03:04:05.006Z',
      updatedAt: '2026-11-30T12:00:00.000Z',
      deletedAt: '2026-11-30T12:00:00.000Z',
    };

    expect(await applyPulledGearItems(db, [pulled])).toEqual([pulled.id]);

    expect(await storedRow(pulled.id)).toEqual({ ...pulled, dirty: false });
    expect(await pendingGearItems(db, FIRST_PAGE)).toEqual([]);
  });

  /**
   * §7.4's *start over*, for the gear list: every live item tombstoned with the act's own stamp
   * and flagged, so the deletion reaches the server; one already deleted keeps its own moment.
   */
  it('tombstones every live item with the stamp it is handed, and leaves a deleted one alone', async () => {
    const torch = await aTorch();
    const fins = await createGearItem(db, { name: 'Jets', type: 'fins', retiredAt: '2026-11-01T00:00:00.000Z' });
    const gone = await createGearItem(db, { name: 'Old mask', type: 'mask' });
    await softDeleteGearItem(db, gone.id);
    const goneBefore = await storedRow(gone.id);
    await tick();
    const stamp = stampLocalWrite();

    expect((await tombstoneAllGearItems(db, stamp)).sort()).toEqual([torch.id, fins.id].sort());

    for (const id of [torch.id, fins.id]) {
      expect(await storedRow(id)).toMatchObject({
        deletedAt: stamp.updatedAt,
        updatedAt: stamp.updatedAt,
        dirty: true,
      });
    }
    expect(await storedRow(gone.id)).toEqual(goneBefore);
    expect(await listGearItems(db)).toEqual([]);
    expect(await countPendingGearItems(db)).toBe(3);
  });
});
