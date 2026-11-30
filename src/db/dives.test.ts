import { eq, sql } from 'drizzle-orm';
import { assignDiveNumbers } from '../domain/diveNumber';
// The exact three functions DivesScreen puts between `useDives()` and this repository —
// imported rather than restated, so the seam test below builds the ids the way the screen
// really does instead of the way this file imagines it does.
import { canReorder, sameDateGroups, splitPlanned } from '../domain/trips';
import {
  createDive,
  diveRowsQuery,
  getDive,
  listDives,
  reorderDivesForDate,
  repointDivesToSurvivors,
  softDeleteDive,
  toDives,
  updateDive,
} from './dives';
import { getDiveSamples, putDiveSamples } from './diveSamples';
import { dives } from './schema';
import { createTestDb, type TestDb } from './testDb';

let db: TestDb;
beforeEach(() => {
  db = createTestDb();
});

/**
 * Long enough for `new Date().toISOString()` to produce a different value.
 * Timestamps here are millisecond-resolution, so two writes in the same tick
 * are genuinely indistinguishable — a test asserting that one moved has to
 * make the movement observable rather than hope for it.
 */
const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

describe('createDive', () => {
  it('saves a dive with only a date — the one required field', async () => {
    const dive = await createDive(db, { date: '2026-08-16' });
    expect(dive.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(dive.date).toBe('2026-08-16');
    expect(dive.status).toBe('logged');
    expect(dive.maxDepthM).toBeNull();
    expect(dive.tanks).toEqual([]);
    // The second non-nullable array column (§6), and its default has to be the same `[]`
    // for the same reason: an empty list already means "no gear recorded" (#58).
    expect(dive.gear).toEqual([]);
    // #63's two columns: the set is `[]` and never null, the course is a plain nullable text.
    expect(dive.features).toEqual([]);
    expect(dive.course).toBeNull();
  });

  it('round-trips a dive features set and its course (#63)', async () => {
    const created = await createDive(db, {
      date: '2026-08-16',
      features: ['wreck', 'night'],
      course: 'AOW · Deep',
    });
    const read = await getDive(db, created.id);
    expect(read?.features).toEqual(['wreck', 'night']);
    expect(read?.course).toBe('AOW · Deep');
  });

  it('round-trips the tanks JSON array', async () => {
    const tanks = [
      { role: 'back' as const, material: 'steel' as const, configuration: 'twinset' as const, sizeL: 12, workingBar: 232, o2Pct: 21, hePct: null, startBar: 200, endBar: 50, sizeBasis: null },
    ];
    const created = await createDive(db, { date: '2026-08-16', tanks });
    const read = await getDive(db, created.id);
    expect(read?.tanks).toEqual(tanks);
  });

  it('reads a stored legacy sidemount cylinder as left and right', async () => {
    const created = await createDive(db, { date: '2026-08-16' });
    const legacy = JSON.stringify([
      { material: 'alu', configuration: 'sidemount', sizeL: 11.1, workingBar: 207, o2Pct: 32, hePct: null, startBar: 200, endBar: 90 },
    ]);
    await db.run(sql`update dives set tanks = ${legacy} where id = ${created.id}`);
    const read = await getDive(db, created.id);
    expect(read?.tanks.map((t) => t.role)).toEqual(['left', 'right']);
    expect(read?.tanks.map((t) => t.configuration)).toEqual(['single', 'single']);
  });

  it('round-trips the gear ids through the same JSON decoder (#58)', async () => {
    // `jsonArray` is one decoder over every list column (schema.ts) rather than a copy per
    // column, so this is the gear list proving the shared one actually works for it — a text
    // column that silently stored `"a,b"` would still read back as *something*.
    const gear = ['0192aaaa-0000-7000-8000-00000000000a', '0192aaaa-0000-7000-8000-00000000000b'];
    const created = await createDive(db, { date: '2026-08-16', gear });
    const read = await getDive(db, created.id);
    expect(read?.gear).toEqual(gear);
  });

  it('stores an empty gear list for a dive written without one (#58)', async () => {
    // The column's own default, asked of the stored text rather than of the decoded dive: a
    // NULL decoded to `[]` on the way out would pass a read-back and still break §6's rule.
    const created = await createDive(db, { date: '2026-08-16' });
    const stored = await db.all<{ gear: unknown }>(sql`select gear from dives where id = ${created.id}`);
    expect(stored).toEqual([{ gear: '[]' }]);
  });

  it('stamps created and updated times', async () => {
    const dive = await createDive(db, { date: '2026-08-16' });
    expect(dive.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(dive.updatedAt).toBe(dive.createdAt);
    expect(dive.deletedAt).toBeNull();
  });

  it('ignores a forged id/createdAt/updatedAt/deletedAt in the input, same as updateDive does for a patch', async () => {
    const forged = {
      date: '2026-08-16',
      id: 'forged-id',
      createdAt: '2000-01-01T00:00:00.000Z',
      updatedAt: '2000-01-01T00:00:00.000Z',
      deletedAt: '2000-01-01T00:00:00.000Z',
    } as unknown as Parameters<typeof createDive>[1];
    const created = await createDive(db, forged);
    expect(created.id).not.toBe('forged-id');
    expect(created.createdAt).not.toBe('2000-01-01T00:00:00.000Z');
    expect(created.updatedAt).not.toBe('2000-01-01T00:00:00.000Z');
    expect(created.deletedAt).toBeNull();
  });
});

describe('the date/time write boundary', () => {
  it('canonicalises a loosely spelled date and time on create', async () => {
    const dive = await createDive(db, { date: '2026-8-7', timeIn: '7:30' });
    expect(dive.date).toBe('2026-08-07');
    expect(dive.timeIn).toBe('07:30');
  });

  it('stores an empty timeIn as null, the value the column already means by "no time"', async () => {
    // An untouched react-hook-form TextInput hands back ''. Stored as-is it
    // sorted before every real time, putting the dive at the head of its day.
    const dive = await createDive(db, { date: '2026-08-16', timeIn: '' });
    expect(dive.timeIn).toBeNull();
  });

  it('canonicalises on update too, and only for keys the patch actually carries', async () => {
    const created = await createDive(db, { date: '2026-08-16', timeIn: '09:15' });
    const updated = await updateDive(db, created.id, { date: '2026-9-1' });
    expect(updated.date).toBe('2026-09-01');
    expect(updated.timeIn).toBe('09:15'); // untouched, not nulled by absence
    expect((await updateDive(db, created.id, { timeIn: '7:05' })).timeIn).toBe('07:05');
  });

  it('never blocks a save: a value it cannot read is stored exactly as given', async () => {
    // DESIGN.md §1. The point is that a malformed value cannot silently
    // mis-sort or mis-compute, not that the diver is turned away.
    const dive = await createDive(db, { date: '2026-02-30', timeIn: 'after lunch' });
    expect(dive.date).toBe('2026-02-30');
    expect(dive.timeIn).toBe('after lunch');
  });

  it('orders a day chronologically once the times are canonicalised end to end', async () => {
    // The exact fixture the review used to demonstrate the bug: at HEAD this
    // listed as ['', '19:00', '7:30', null].
    await createDive(db, { date: '2026-08-16', timeIn: '19:00', title: 'evening' });
    await createDive(db, { date: '2026-08-16', timeIn: '7:30', title: 'morning' });
    await createDive(db, { date: '2026-08-16', timeIn: '', title: 'blank' });
    await createDive(db, { date: '2026-08-16', timeIn: null, title: 'untimed' });

    const chronological = (await listDives(db)).reverse();
    expect(chronological.map((d) => d.timeIn)).toEqual(['07:30', '19:00', null, null]);
    expect(chronological.slice(0, 2).map((d) => d.title)).toEqual(['morning', 'evening']);
    // The two untimed dives tie down to createdAt; which of them wins is not
    // what this test is about, so it is not asserted.
    expect(chronological.slice(2).map((d) => d.title).sort()).toEqual(['blank', 'untimed']);
  });
});

describe('getDive', () => {
  it('returns null for an unknown id', async () => {
    expect(await getDive(db, 'nope')).toBeNull();
  });
});

describe('a corrupt JSON blob costs that row its own field, not the whole list', () => {
  // JSON.parse runs inside Drizzle's row mapper, so before schema.ts decoded
  // this column defensively, ONE bad row threw a SyntaxError out of listDives
  // and blanked the entire dive list. Reachability is low today and stops
  // being low when M2's pull_changes writes this column from a network payload.
  const corruptions = [
    ['truncated', '[{"sizeL":12'],
    ['empty', ''],
    ['not JSON at all', 'steel 12L'],
    ['valid JSON, wrong shape', '{"a":1}'],
    ['valid JSON, a string', '"[]"'],
  ] as const;

  it.each(corruptions)('survives a %s blob in tanks', async (_label, blob) => {
    const good = await createDive(db, { date: '2026-08-16', title: 'healthy' });
    const bad = await createDive(db, { date: '2026-08-17', title: 'corrupt' });
    await db.run(sql`update dives set tanks = ${blob} where id = ${bad.id}`);

    const listed = await listDives(db);
    expect(listed.map((d) => d.title).sort()).toEqual(['corrupt', 'healthy']);
    expect(listed.find((d) => d.title === 'corrupt')?.tanks).toEqual([]);
    // The healthy row is untouched by its neighbour's corruption.
    expect(await getDive(db, good.id)).not.toBeNull();
    expect((await getDive(db, bad.id))?.tanks).toEqual([]);
  });

  it.each(corruptions)('survives a %s blob in gear (#58)', async (_label, blob) => {
    // The whole reason `tanksJson` was generalised into `jsonArray` rather than copied: the
    // protection is a property of the decoder, so every other column that needs it must
    // actually be getting it. Untested, a column added with `mode: 'json'` would look
    // identical in the schema and take the list down exactly as the first one once did.
    const good = await createDive(db, { date: '2026-08-16', title: 'healthy' });
    const bad = await createDive(db, { date: '2026-08-17', title: 'corrupt' });
    await db.run(sql`update dives set gear = ${blob} where id = ${bad.id}`);

    const listed = await listDives(db);
    expect(listed.map((d) => d.title).sort()).toEqual(['corrupt', 'healthy']);
    expect(listed.find((d) => d.title === 'corrupt')?.gear).toEqual([]);
    expect(await getDive(db, good.id)).not.toBeNull();
    expect((await getDive(db, bad.id))?.gear).toEqual([]);
  });

  it.each(corruptions)('survives a %s blob in features', async (_label, blob) => {
    // #63's set goes through the same `jsonArray` decoder and `toDive` guard as `gear`.
    const good = await createDive(db, { date: '2026-08-16', title: 'healthy' });
    const bad = await createDive(db, { date: '2026-08-17', title: 'corrupt' });
    await db.run(sql`update dives set features = ${blob} where id = ${bad.id}`);

    const listed = await listDives(db);
    expect(listed.map((d) => d.title).sort()).toEqual(['corrupt', 'healthy']);
    expect(listed.find((d) => d.title === 'corrupt')?.features).toEqual([]);
    expect(await getDive(db, good.id)).not.toBeNull();
    expect((await getDive(db, bad.id))?.features).toEqual([]);
  });

  it('cannot hold a SQL NULL in the first place — the column rejects it', async () => {
    // Recorded because the review listed a null blob among the corruptions to
    // survive. It is not reachable: the column is NOT NULL, so this is caught
    // by the schema rather than by the decoder, and needs no defending.
    const created = await createDive(db, { date: '2026-08-16' });
    // Wrapped in an async IIFE because the better-sqlite3 driver throws
    // synchronously rather than returning a rejected promise; this shape
    // catches either. Drizzle wraps the driver error, so the constraint name
    // is on `cause` — asserted specifically, so this cannot pass on some
    // unrelated SQL failure.
    const failure = await (async () =>
      db.run(sql`update dives set tanks = NULL where id = ${created.id}`))().then(
      () => null,
      (error: unknown) => error,
    );
    expect(failure).not.toBeNull();
    expect(String((failure as { cause?: unknown }).cause)).toMatch(/NOT NULL constraint failed/i);
  });
});

describe('listDives', () => {
  it('returns every dive, newest date first', async () => {
    await createDive(db, { date: '2026-08-16' });
    await createDive(db, { date: '2026-08-18' });
    await createDive(db, { date: '2026-08-17' });
    expect((await listDives(db)).map((d) => d.date)).toEqual(['2026-08-18', '2026-08-17', '2026-08-16']);
  });

  it('includes planned dives — the list pins them on top itself', async () => {
    await createDive(db, { date: '2026-08-16' });
    await createDive(db, { date: '2026-08-20', status: 'planned' });
    expect(await listDives(db)).toHaveLength(2);
  });

  it('is empty on a fresh database', async () => {
    expect(await listDives(db)).toEqual([]);
  });

  it("orders in lock-step with assignDiveNumbers — the exact reverse, across every tier", async () => {
    // One fixture exercising every tier assignDiveNumbers sorts by (date,
    // timeIn, manualOrder, createdAt, id): two timed dives, two hand-ordered
    // (manualOrder) dives, two dives tied on everything down to id, and a
    // second date. createDive can't force an identical createdAt or a chosen
    // id, so these are inserted directly. A drift in any one tier between
    // this function's order and assignDiveNumbers's — the exact bug this
    // test exists to catch, since the two used to be two separate,
    // independently hand-written tier lists — would show up here.
    const rows: (typeof dives.$inferInsert)[] = [
      { id: 'd-timed-early', status: 'logged', date: '2026-08-16', timeIn: '08:00', manualOrder: null, createdAt: '2026-08-16T04:00:00.000Z', updatedAt: '2026-08-16T04:00:00.000Z', dirty: false },
      { id: 'e-timed-late', status: 'logged', date: '2026-08-16', timeIn: '15:00', manualOrder: null, createdAt: '2026-08-16T05:00:00.000Z', updatedAt: '2026-08-16T05:00:00.000Z', dirty: false },
      { id: 'c-hand-1', status: 'logged', date: '2026-08-16', timeIn: null, manualOrder: 1, createdAt: '2026-08-16T03:00:00.000Z', updatedAt: '2026-08-16T03:00:00.000Z', dirty: false },
      { id: 'b-hand-2', status: 'logged', date: '2026-08-16', timeIn: null, manualOrder: 2, createdAt: '2026-08-16T02:00:00.000Z', updatedAt: '2026-08-16T02:00:00.000Z', dirty: false },
      { id: 'a-untimed-tie', status: 'logged', date: '2026-08-16', timeIn: null, manualOrder: null, createdAt: '2026-08-16T01:00:00.000Z', updatedAt: '2026-08-16T01:00:00.000Z', dirty: false },
      { id: 'z-untimed-tie', status: 'logged', date: '2026-08-16', timeIn: null, manualOrder: null, createdAt: '2026-08-16T01:00:00.000Z', updatedAt: '2026-08-16T01:00:00.000Z', dirty: false },
      { id: 'f-other-date', status: 'logged', date: '2026-08-17', timeIn: null, manualOrder: null, createdAt: '2026-08-17T00:00:00.000Z', updatedAt: '2026-08-17T00:00:00.000Z', dirty: false },
    ];
    for (const row of rows) await db.insert(dives).values(row);

    const listed = await listDives(db);
    const numbers = assignDiveNumbers(listed, 0);

    // Tier-agnostic: whatever order listDives produces, the dive number
    // assigned to the dive at each position must count down from length to
    // 1 — i.e. this function's order is the exact reverse of
    // assignDiveNumbers's, position for position, regardless of which tier
    // decided that position.
    expect(listed).toHaveLength(rows.length);
    listed.forEach((dive, index) => {
      expect(numbers.get(dive.id)).toBe(listed.length - index);
    });

    // And a concrete, human-checkable sequence: newest date on top; within
    // 2026-08-16, the id-tied pair first (z before a — id descending, the
    // mirror of assignDiveNumbers's id-ascending tie-break), then
    // hand-ordered (higher manualOrder first), then timed (latest time
    // first) — the mirror image of date -> timeIn -> manualOrder ->
    // createdAt -> id ascending.
    expect(listed.map((d) => d.id)).toEqual([
      'f-other-date',
      'z-untimed-tie',
      'a-untimed-tie',
      'b-hand-2',
      'c-hand-1',
      'e-timed-late',
      'd-timed-early',
    ]);
  });
});

describe('diveRowsQuery / toDives', () => {
  it('together reproduce listDives exactly', async () => {
    await createDive(db, { date: '2026-08-16', timeIn: '09:00' });
    await createDive(db, { date: '2026-08-18' });
    await createDive(db, { date: '2026-08-16', timeIn: '14:00' });

    const viaHalves = toDives(await diveRowsQuery(db));
    const viaListDives = await listDives(db);

    expect(viaHalves.map((d) => d.id)).toEqual(viaListDives.map((d) => d.id));
    expect(viaHalves).toEqual(viaListDives);
  });

  it('diveRowsQuery excludes tombstoned dives', async () => {
    const kept = await createDive(db, { date: '2026-08-16' });
    const gone = await createDive(db, { date: '2026-08-17' });
    await softDeleteDive(db, gone.id);

    const ids = (await diveRowsQuery(db)).map((r) => r.id);
    expect(ids).toContain(kept.id);
    expect(ids).not.toContain(gone.id);
  });

  it('toDives sorts an already-shuffled array, so it does not depend on SQL order', async () => {
    await createDive(db, { date: '2026-08-16' });
    await createDive(db, { date: '2026-08-18' });
    await createDive(db, { date: '2026-08-17' });

    const rows = await diveRowsQuery(db);
    const shuffled = [...rows].reverse();

    expect(toDives(shuffled).map((d) => d.date)).toEqual(
      toDives(rows).map((d) => d.date),
    );
  });
});

describe('updateDive', () => {
  it('changes only what it is given', async () => {
    const created = await createDive(db, { date: '2026-08-16', siteName: 'Elphinstone Reef' });
    const updated = await updateDive(db, created.id, { maxDepthM: 32.4 });
    expect(updated.maxDepthM).toBe(32.4);
    expect(updated.siteName).toBe('Elphinstone Reef');
  });

  it('moves updatedAt forward but leaves createdAt alone', async () => {
    // The wait and the strict comparison are both load-bearing. This used to
    // assert toBeGreaterThanOrEqual with no wait, and updatedAt is stamped
    // with millisecond resolution — measured over 200 fresh databases, 139 of
    // them produced an *identical* timestamp, so 70% of runs observed no
    // movement at all while the test's name said it did. It was really
    // "never moves backwards".
    const created = await createDive(db, { date: '2026-08-16' });
    await tick();
    const updated = await updateDive(db, created.id, { notes: 'Two oceanic whitetips.' });
    expect(updated.createdAt).toBe(created.createdAt);
    expect(Date.parse(updated.updatedAt)).toBeGreaterThan(Date.parse(created.updatedAt));
  });

  it('can clear a field back to null', async () => {
    const created = await createDive(db, { date: '2026-08-16', buddy: 'Petr' });
    const updated = await updateDive(db, created.id, { buddy: null });
    expect(updated.buddy).toBeNull();
  });

  it('rejects an unknown id rather than silently doing nothing', async () => {
    await expect(updateDive(db, 'nope', { notes: 'x' })).rejects.toThrow(/not found/i);
  });

  describe('a key carried with undefined means "don\'t touch"', () => {
    // The rule, decided once: `undefined` is "leave this alone", `null` is the
    // one explicit "clear this field". Before it, `'timeIn' in out` was true
    // for `{ timeIn: undefined }` and storedTimeOfDay(undefined) returned null,
    // so updateDive SILENTLY ERASED an entry time — while undefined on every
    // other field was correctly dropped from the SET clause.

    it('does not erase timeIn — the field that used to be uniquely broken', async () => {
      const created = await createDive(db, { date: '2026-08-16', timeIn: '09:15' });
      const updated = await updateDive(db, created.id, {
        timeIn: undefined,
      } as unknown as Parameters<typeof updateDive>[2]);
      expect(updated.timeIn).toBe('09:15');
    });

    it('does not erase timeIn alongside a real edit either', async () => {
      const created = await createDive(db, { date: '2026-08-16', timeIn: '09:15' });
      const updated = await updateDive(db, created.id, {
        notes: 'edited',
        timeIn: undefined,
      } as unknown as Parameters<typeof updateDive>[2]);
      expect(updated.timeIn).toBe('09:15');
      expect(updated.notes).toBe('edited');
    });

    it('survives the exact shape M1d will produce', async () => {
      // `{ notes: form.notes, timeIn: form.timeIn }` where the form never had a
      // timeIn key. This typechecks with no cast, which is why it was Critical.
      const created = await createDive(db, { date: '2026-08-16', timeIn: '09:15' });
      const form: { notes?: string; timeIn?: string } = { notes: 'from the form' };
      const updated = await updateDive(db, created.id, {
        notes: form.notes,
        timeIn: form.timeIn,
      });
      expect(updated.timeIn).toBe('09:15');
      expect(updated.notes).toBe('from the form');
    });

    it('treats every field the same way, not just timeIn', async () => {
      const created = await createDive(db, {
        date: '2026-08-16',
        timeIn: '09:15',
        notes: 'keep',
        maxDepthM: 10,
        buddy: 'Petr',
      });
      const updated = await updateDive(db, created.id, {
        notes: undefined,
        maxDepthM: undefined,
        buddy: undefined,
        date: undefined,
        timeIn: undefined,
        title: 'only this',
      });
      expect(updated.notes).toBe('keep');
      expect(updated.maxDepthM).toBe(10);
      expect(updated.buddy).toBe('Petr');
      expect(updated.date).toBe('2026-08-16');
      expect(updated.timeIn).toBe('09:15');
      expect(updated.title).toBe('only this');
    });

    it('still lets null clear a field — the explicit signal is unaffected', async () => {
      const created = await createDive(db, { date: '2026-08-16', timeIn: '09:15', buddy: 'Petr' });
      const updated = await updateDive(db, created.id, { timeIn: null, buddy: null });
      expect(updated.timeIn).toBeNull();
      expect(updated.buddy).toBeNull();
    });

    it('does not bump updatedAt for a patch that is all undefined', async () => {
      // §7 is whole-row last-write-wins keyed on updated_at: a call that wrote
      // nothing but advanced the clock makes the device that did nothing win a
      // sync conflict against the device that did something. Group 5 closed two
      // doors onto that; this was the third.
      const created = await createDive(db, { date: '2026-08-16', notes: 'original' });
      await tick();
      const updated = await updateDive(db, created.id, {
        notes: undefined,
        maxDepthM: undefined,
        title: undefined,
      });
      expect(updated.notes).toBe('original');
      expect(updated.updatedAt).toBe(created.updatedAt);
    });

    it('carrying manualOrder as undefined is not an attempt to set it', async () => {
      // The rule has to mean the same thing for every field: manualOrder names
      // a real column, so `undefined` there is "don't touch", not a forbidden
      // write. A real value still throws (see the test below).
      const created = await createDive(db, { date: '2026-08-16', manualOrder: 3 });
      const updated = await updateDive(db, created.id, {
        manualOrder: undefined,
        notes: 'x',
      } as unknown as Parameters<typeof updateDive>[2]);
      expect(updated.manualOrder).toBe(3);
      expect(updated.notes).toBe('x');
    });

    it('still reports a typo whatever its value — an unknown key is not a "don\'t touch"', async () => {
      // Checked before undefined keys are dropped, deliberately: `maxDepth`
      // names no column at all, so dropping it first would hide the typo
      // forever, which is the silence the guard exists to end.
      const created = await createDive(db, { date: '2026-08-16' });
      await expect(
        updateDive(db, created.id, {
          maxDepth: undefined,
        } as unknown as Parameters<typeof updateDive>[2]),
      ).rejects.toThrow(/unknown field\(s\): maxDepth/);
    });
  });

  describe('an empty patch is a successful no-op, not an error', () => {
    // A diff-based edit form where the diver changed nothing is an ordinary
    // M1c flow, not a failure. It must not write — see the updatedAt assertions
    // — but it must not throw either.

    it('resolves and returns the unchanged dive', async () => {
      const created = await createDive(db, { date: '2026-08-16', notes: 'original' });
      await tick();
      const updated = await updateDive(db, created.id, {});
      expect(updated).toEqual(created);
      expect(updated.updatedAt).toBe(created.updatedAt);
    });

    it('resolves for a patch made empty by stripping forged immutable fields', async () => {
      const created = await createDive(db, { date: '2026-08-16' });
      await tick();
      const updated = await updateDive(db, created.id, {
        id: 'forged',
        updatedAt: '2000-01-01T00:00:00.000Z',
      } as unknown as Parameters<typeof updateDive>[2]);
      expect(updated.id).toBe(created.id);
      expect(updated.updatedAt).toBe(created.updatedAt);
    });

    it('still gives the caller the same accepted/rejected answer a real edit would', async () => {
      // It must not skip the existence check just because there is nothing to
      // write, or a no-change save on a deleted dive would look like success.
      await expect(updateDive(db, 'nope', {})).rejects.toThrow(/not found/i);

      const created = await createDive(db, { date: '2026-08-16' });
      await softDeleteDive(db, created.id);
      await expect(updateDive(db, created.id, {})).rejects.toThrow(/not found/i);
    });
  });

  it('refuses a patch key that names no column, instead of writing nothing and bumping updatedAt', async () => {
    // The real damage was not the missing write. §7 is whole-row
    // last-write-wins keyed on updated_at, so a patch that changed nothing but
    // advanced the clock produces a row that WINS a sync conflict against a
    // genuine edit made on another device.
    const created = await createDive(db, { date: '2026-08-16', maxDepthM: 10 });
    await expect(
      updateDive(db, created.id, { maxDepth: 30 } as unknown as Parameters<typeof updateDive>[2]),
    ).rejects.toThrow(/unknown field\(s\): maxDepth/);

    const after = await getDive(db, created.id);
    expect(after?.maxDepthM).toBe(10);
    expect(after?.updatedAt).toBe(created.updatedAt); // the clock did NOT move
  });

  it('names every unknown key, not just the first', async () => {
    const created = await createDive(db, { date: '2026-08-16' });
    await expect(
      updateDive(db, created.id, {
        maxDepth: 30,
        siteTitle: 'x',
      } as unknown as Parameters<typeof updateDive>[2]),
    ).rejects.toThrow(/maxDepth, siteTitle/);
  });

  it('refuses to set manualOrder on one dive, naming the function that does it right', async () => {
    // A compile error already (DivePatch omits it); this is the cast or
    // untyped payload that gets past that. A throw, not a silent strip — a
    // dropped hand order looks exactly like a successful reorder.
    const created = await createDive(db, { date: '2026-08-16' });
    await expect(
      updateDive(db, created.id, { manualOrder: 2 } as unknown as Parameters<typeof updateDive>[2]),
    ).rejects.toThrow(/reorderDivesForDate/);
    expect((await getDive(db, created.id))?.manualOrder).toBeNull();
  });

  it('ignores a forged id/createdAt/updatedAt/deletedAt in the patch', async () => {
    const created = await createDive(db, { date: '2026-08-16', notes: 'original' });
    const forged = {
      id: 'forged-id',
      createdAt: '2000-01-01T00:00:00.000Z',
      updatedAt: '2000-01-01T00:00:00.000Z',
      deletedAt: '2000-01-01T00:00:00.000Z',
      notes: 'updated for real',
    } as unknown as Parameters<typeof updateDive>[2];
    const updated = await updateDive(db, created.id, forged);
    expect(updated.id).toBe(created.id);
    expect(updated.createdAt).toBe(created.createdAt);
    expect(updated.updatedAt).not.toBe('2000-01-01T00:00:00.000Z');
    expect(updated.deletedAt).toBeNull();
    expect(updated.notes).toBe('updated for real');
  });

  it('never touches a row a concurrent delete already tombstoned — the write itself is scoped, not just a pre-check', async () => {
    const created = await createDive(db, { date: '2026-08-16', notes: 'original', siteName: 'Right Reef' });
    await softDeleteDive(db, created.id);

    await expect(updateDive(db, created.id, { notes: 'raced', siteName: 'Wrong Reef' })).rejects.toThrow(/not found/i);

    // Not just rejected — the tombstoned row must be byte-for-byte
    // untouched by the failed update, not merely "still tombstoned".
    const raw = (await db.select().from(dives).where(eq(dives.id, created.id))).at(0);
    expect(raw).toBeDefined();
    expect(raw?.notes).toBe('original');
    expect(raw?.siteName).toBe('Right Reef');
  });

  describe('racing a delete, updateDive never misreports what landed', () => {
    // The invariant: updateDive's own reported outcome always matches what
    // actually ended up in the row. At HEAD (before the write was scoped) it
    // did not hold — the update could report rejected while its patch had
    // already landed on the now-tombstoned row.
    //
    // The previous version of this test fired both calls concurrently and
    // claimed in a comment that they "genuinely interleave". They cannot:
    // better-sqlite3 is synchronous and Drizzle's thenables resolve in
    // microtask-queue order, so the update always lands first. Measured over
    // 200 runs it was 200/200 fulfilled, and the failure branch of its
    // if/else never executed once — half the test was unreachable code. The
    // app's own driver (expo-sqlite) is asynchronous and *can* produce the
    // other ordering, which is why the invariant is worth asserting; so both
    // orderings are now driven deterministically instead of hoped for.
    const setup = async () =>
      createDive(db, { date: '2026-08-16', notes: 'original', siteName: 'Right Reef' });
    const patch = { notes: 'raced', siteName: 'Wrong Reef' };
    const rawRow = async (id: string) =>
      (await db.select().from(dives).where(eq(dives.id, id))).at(0);

    it('reports success, and the patch is in the row, when the update lands first', async () => {
      const { id } = await setup();
      await expect(updateDive(db, id, patch)).resolves.toBeTruthy();
      await softDeleteDive(db, id);

      const raw = await rawRow(id);
      expect(raw?.deletedAt).not.toBeNull();
      expect({ notes: raw?.notes, siteName: raw?.siteName }).toEqual(patch);
    });

    it('reports failure, and the row is untouched, when the delete lands first', async () => {
      const { id } = await setup();
      await softDeleteDive(db, id);
      await expect(updateDive(db, id, patch)).rejects.toThrow(/not found/i);

      const raw = await rawRow(id);
      expect(raw?.deletedAt).not.toBeNull();
      expect({ notes: raw?.notes, siteName: raw?.siteName }).toEqual({
        notes: 'original',
        siteName: 'Right Reef',
      });
    });

    it('holds the same invariant when both are fired without awaiting either', async () => {
      const { id } = await setup();
      const updatePromise = updateDive(db, id, patch)
        .then(() => 'fulfilled' as const)
        .catch(() => 'rejected' as const);
      const deletePromise = softDeleteDive(db, id).catch(() => {});
      const [outcome] = await Promise.all([updatePromise, deletePromise]);

      // Computed, not branched: the expectation is derived from the reported
      // outcome and then asserted unconditionally, so this cannot pass by
      // taking a branch that asserts nothing. The old if/else left the
      // rejected half as dead code.
      const expected =
        outcome === 'fulfilled' ? patch : { notes: 'original', siteName: 'Right Reef' };
      const raw = await rawRow(id);
      expect(raw?.deletedAt).not.toBeNull(); // the delete itself always succeeds either way
      expect({ notes: raw?.notes, siteName: raw?.siteName }).toEqual(expected);
    });
  });
});

describe('every INTEGER column is a real integer at rest', () => {
  const storageClass = async (id: string, column = 'manual_order') =>
    (
      (await db.all(
        sql`select typeof(${sql.raw(column)}) as t from dives where id = ${id}`,
      )) as { t: string }[]
    )[0]?.t;

  it('rounds a fractional hand order instead of storing a REAL', async () => {
    // SQLite's INTEGER is an affinity, not a constraint: it only converts a
    // REAL when the conversion is lossless, so 1.5 used to read back as 1.5
    // with storage class 'real'. DESIGN.md §2.5 says nullable integer, and
    // M2's Postgres integer column will not be as forgiving.
    const created = await createDive(db, { date: '2026-08-16', manualOrder: 1.5 });
    expect(created.manualOrder).toBe(2);
    expect(await storageClass(created.id)).toBe('integer');

    const down = await createDive(db, { date: '2026-08-16', manualOrder: 1.4 });
    expect(down.manualOrder).toBe(1);
  });

  it('keeps a whole hand order exactly, including a negative one', async () => {
    expect((await createDive(db, { date: '2026-08-16', manualOrder: 3 })).manualOrder).toBe(3);
    // Negative sorts before 1, which is coherent; clamping would invent a rule
    // DESIGN.md does not state.
    expect((await createDive(db, { date: '2026-08-16', manualOrder: -3 })).manualOrder).toBe(-3);
  });

  it('stores an unroundable hand order as null — "no hand order", how the comparator already reads it', async () => {
    for (const bad of [NaN, Infinity, -Infinity, 'nine', {}, true]) {
      const created = await createDive(db, {
        date: '2026-08-16',
        manualOrder: bad as unknown as number,
      });
      expect(created.manualOrder).toBeNull();
    }
  });

  it('never blocks the save for any of them — §1', async () => {
    await expect(
      createDive(db, { date: '2026-08-16', manualOrder: 'nine' as unknown as number }),
    ).resolves.toBeTruthy();
  });

  // The other five INTEGER columns, which had the identical affinity problem and none of
  // the treatment: `duration_min`, `rating`, `waves`, `current` and `surge`. Named
  // alongside their SQL column so the storage class is read off the database rather than
  // inferred from what the repository handed back — the whole point is what Postgres will
  // find in M2's `push_changes`, not what JavaScript remembers.
  const otherIntegerColumns = [
    ['durationMin', 'duration_min'],
    ['rating', 'rating'],
    ['waves', 'waves'],
    ['current', 'current'],
    ['surge', 'surge'],
  ] as const;

  it.each(otherIntegerColumns)('rounds a fractional %s instead of storing a REAL', async (field, column) => {
    const created = await createDive(db, { date: '2026-08-16', [field]: 47.5 });
    expect(created[field]).toBe(48);
    expect(await storageClass(created.id, column)).toBe('integer');

    const down = await createDive(db, { date: '2026-08-16', [field]: 47.4 });
    expect(down[field]).toBe(47);
    expect(await storageClass(down.id, column)).toBe('integer');
  });

  it.each(otherIntegerColumns)('rounds %s on the edit path too, not just on creation', async (field, column) => {
    // `updateDive` normalises through the same boundary, and it has to: a diver correcting
    // a duration is the ordinary way a fractional value reaches an existing row.
    const created = await createDive(db, { date: '2026-08-16', [field]: 40 });
    const updated = await updateDive(db, created.id, { [field]: 47.5 });
    expect(updated[field]).toBe(48);
    expect(await storageClass(created.id, column)).toBe('integer');
  });

  it('leaves the REAL columns fractional, which is what they are for', async () => {
    // The assertion that keeps the rounding scoped: depths, temperatures, visibility and
    // weights are REAL columns and a diver's 18.4 m must survive exactly. A fix that
    // rounded "numbers bound for the dives table" rather than "numbers bound for an INTEGER
    // column" would pass every test above and quietly destroy the one field this milestone
    // has already lost once.
    const created = await createDive(db, {
      date: '2026-08-16',
      maxDepthM: 18.4,
      avgDepthM: 9.7,
      waterTempC: 26.5,
      visibilityM: 12.5,
      weightsKg: 6.5,
    });
    expect(created.maxDepthM).toBe(18.4);
    expect(created.avgDepthM).toBe(9.7);
    expect(created.waterTempC).toBe(26.5);
    expect(created.visibilityM).toBe(12.5);
    expect(created.weightsKg).toBe(6.5);
  });

  it('leaves a REAL column alone, though a whole number is a legal value in one', async () => {
    // The counterpart of the rule above, and what stops the rounding being read as "round
    // every number": `suit_thickness_mm` is a REAL, so a 3.5 mm suit stays 3.5. It replaces
    // an assertion about `hood`/`gloves`/`boots`, whose SQLiteBoolean column type kept them
    // out of the same filter until M1h removed them.
    const created = await createDive(db, { date: '2026-08-16', suitThicknessMm: 3.5, maxDepthM: 32.45 });
    expect(created.suitThicknessMm).toBe(3.5);
    expect(created.maxDepthM).toBe(32.45);
  });
});

describe('reorderDivesForDate', () => {
  // Three untimed dives on one day, in creation order.
  // Tuple-typed, not `string[]`: under noUncheckedIndexedAccess a plain array
  // return makes every destructured id `string | undefined`, which is what
  // sprinkled 17 `!` assertions through this block. The tuple is the honest
  // type — the helper returns exactly three ids — and it removes all of them.
  const threeUntimed = async (): Promise<[string, string, string]> => [
    (await createDive(db, { date: '2026-08-16', title: 'one' })).id,
    (await createDive(db, { date: '2026-08-16', title: 'two' })).id,
    (await createDive(db, { date: '2026-08-16', title: 'three' })).id,
  ];
  const chronological = async () => (await listDives(db)).reverse().map((d) => d.title);
  /** getDive plus the assertion that it found something, so callers get a Dive. */
  const mustGet = async (id: string) => {
    const dive = await getDive(db, id);
    if (dive === null) throw new Error(`mustGet: no live dive ${id}`);
    return dive;
  };

  it('puts a dragged dive in the slot it was dropped in, not at the top of the day', async () => {
    // The failure this function exists to prevent: writing manualOrder on the
    // dragged row alone produced 'three', 'one', 'two' — hand-ordered sorts
    // before not-hand-ordered, so the row jumps to the top of its group.
    const [one, two, three] = await threeUntimed();
    expect(await chronological()).toEqual(['one', 'two', 'three']);

    await reorderDivesForDate(db, '2026-08-16', [one, three, two]);
    expect(await chronological()).toEqual(['one', 'three', 'two']);
  });

  it('reports applied:false for timed dives, whose order §2.5 will not let it change', async () => {
    // Renamed: the old name claimed it "reorders timed dives", which is the
    // opposite of what it proves. manualOrder sits below timeIn in §2.5's
    // tiers — frozen, and correct — so the write lands but the day sorts
    // exactly as before. What matters is that the caller can SEE that, rather
    // than wiring onDragEnd to a call that resolves and springs back.
    const early = await createDive(db, { date: '2026-08-16', timeIn: '09:00', title: 'early' });
    const late = await createDive(db, { date: '2026-08-16', timeIn: '14:00', title: 'late' });

    const outcome = await reorderDivesForDate(db, '2026-08-16', [late.id, early.id]);
    expect(outcome.applied).toBe(false);
    expect(outcome.effectiveOrder).toEqual([early.id, late.id]);
    expect(outcome.overriddenIds).toEqual([late.id, early.id]);

    // and the day really does sort the way effectiveOrder said it would
    expect(await chronological()).toEqual(['early', 'late']);
    expect((await mustGet(late.id)).manualOrder).toBe(1);
  });

  it('reports applied:true when the order can actually take effect', async () => {
    const [one, two, three] = await threeUntimed();
    const outcome = await reorderDivesForDate(db, '2026-08-16', [three, one, two]);
    expect(outcome.applied).toBe(true);
    expect(outcome.effectiveOrder).toEqual([three, one, two]);
    expect(outcome.overriddenIds).toEqual([]);
  });

  it('writes 1..n and bumps updatedAt on every row it touches', async () => {
    const [one, two, three] = await threeUntimed();
    const before = (await mustGet(one)).updatedAt;
    await tick();

    await reorderDivesForDate(db, '2026-08-16', [three, one, two]);
    expect((await mustGet(three)).manualOrder).toBe(1);
    expect((await mustGet(one)).manualOrder).toBe(2);
    expect((await mustGet(two)).manualOrder).toBe(3);
    // manual_order is a synced column and §7 is whole-row LWW, so the change
    // has to be visible to sync.
    expect(Date.parse((await mustGet(one)).updatedAt)).toBeGreaterThan(Date.parse(before));
  });

  it('leaves other dates alone', async () => {
    const [one, two, three] = await threeUntimed();
    const elsewhere = await createDive(db, { date: '2026-08-17', title: 'other day' });
    await reorderDivesForDate(db, '2026-08-16', [three, two, one]);
    expect((await getDive(db, elsewhere.id))?.manualOrder).toBeNull();
  });

  it('accepts a loosely spelled date, matching the write boundary', async () => {
    const [one, two, three] = await threeUntimed();
    await reorderDivesForDate(db, '2026-8-16', [three, two, one]);
    expect((await getDive(db, three))?.manualOrder).toBe(1);
  });

  it('refuses a partial order rather than leaving stale hand orders behind', async () => {
    const [one, , three] = await threeUntimed();
    await expect(reorderDivesForDate(db, '2026-08-16', [three, one])).rejects.toThrow(
      /every live logged dive/i,
    );
    // and nothing was written
    expect((await getDive(db, three))?.manualOrder).toBeNull();
  });

  it('refuses an id that is not a live logged dive on that date', async () => {
    const [one, two, three] = await threeUntimed();
    await expect(
      reorderDivesForDate(db, '2026-08-16', [one, two, three, 'nope']),
    ).rejects.toThrow(/not a logged dive on that date/i);

    const elsewhere = await createDive(db, { date: '2026-08-17' });
    await expect(
      reorderDivesForDate(db, '2026-08-16', [one, two, three, elsewhere.id]),
    ).rejects.toThrow(/not a logged dive on that date/i);
  });

  // --- A planned dive sharing the date (found on a device) ---
  //
  // §2.4 plans are lifted into "Up next" by `splitPlanned` before DivesScreen ever builds a
  // day's group, so the ids that screen can hand this function are the day's LOGGED dives and
  // nothing else. Counting the planned one as part of the day therefore did not make the
  // check stricter, it made the day unreorderable: two untimed logged dives plus one plan on
  // the same date threw "must name every live dive", the screen caught it, and the diver got
  // "Couldn't reorder that day" with no way to succeed.

  const twoUntimedPlusAPlan = async (): Promise<[string, string, string]> => [
    (await createDive(db, { date: '2026-08-16', title: 'one' })).id,
    (await createDive(db, { date: '2026-08-16', title: 'two' })).id,
    (await createDive(db, { date: '2026-08-16', status: 'planned', title: 'plan' })).id,
  ];

  it('reorders a day that also holds a planned dive, which is not part of the day’s order', async () => {
    const [one, two, plan] = await twoUntimedPlusAPlan();

    const outcome = await reorderDivesForDate(db, '2026-08-16', [two, one]);
    expect(outcome.applied).toBe(true);
    expect(outcome.effectiveOrder).toEqual([two, one]);
    expect((await mustGet(two)).manualOrder).toBe(1);
    expect((await mustGet(one)).manualOrder).toBe(2);
    // The plan was neither renumbered nor stamped: it is not in this order, and `indexOf`
    // would have given it `0` — a hand order nothing asked for, sorting it ahead of both.
    expect((await mustGet(plan)).manualOrder).toBeNull();
  });

  it('still refuses a partial order on such a day — the check is scoped, not switched off', async () => {
    // The point of the scoping is which dives it counts, not that it stopped counting. Omit
    // a LOGGED dive on the same day and it must still throw, or S1's fix would have traded
    // one silent half-write for another.
    const [one] = await twoUntimedPlusAPlan();
    await expect(reorderDivesForDate(db, '2026-08-16', [one])).rejects.toThrow(
      /every live logged dive/i,
    );
    expect((await mustGet(one)).manualOrder).toBeNull();
  });

  it('refuses an order that names the planned dive, which has no place in it', async () => {
    const [one, two, plan] = await twoUntimedPlusAPlan();
    await expect(reorderDivesForDate(db, '2026-08-16', [two, one, plan])).rejects.toThrow(
      /not a logged dive on that date/i,
    );
    expect((await mustGet(one)).manualOrder).toBeNull();
  });

  it('accepts exactly the ids DivesScreen is able to hand it for such a day', async () => {
    // The seam itself, built from the screen's own three steps rather than from a
    // hand-written id list: `splitPlanned` lifts the plan into "Up next", `sameDateGroups`
    // takes what is left of the day, `canReorder` decides whether a strip is offered at all
    // — and the ids that reach here are that group's, reversed into chronological order the
    // way `moveDown` (ReorderControls.tsx) does. There is no step in that chain where the
    // planned dive's id could have come from, which is why demanding it made the day
    // unreorderable rather than making the write safer.
    await createDive(db, { date: '2026-08-16', title: 'one', siteName: 'Blue Hole' });
    await createDive(db, { date: '2026-08-16', title: 'two', siteName: 'Blue Hole' });
    await createDive(db, { date: '2026-08-16', status: 'planned', siteName: 'Blue Hole' });

    const { logged } = splitPlanned(await listDives(db));
    const [group] = sameDateGroups(logged);
    if (group === undefined) throw new Error('the day produced no same-date group');
    expect(canReorder(group)).toBe(true);
    // The screen can only ever name these two, and it has to be allowed to.
    expect(group).toHaveLength(2);

    const chronological = [...group].reverse().map((d) => d.id);
    const outcome = await reorderDivesForDate(db, '2026-08-16', chronological);
    expect(outcome.applied).toBe(true);
    expect(outcome.effectiveOrder).toEqual(chronological);
  });

  it('reorders a day whose only other dive is planned, leaving the plan alone', async () => {
    // The narrow case the fix must not overshoot: a plan on the date is invisible to the
    // ordering, so a day of two untimed logged dives behaves exactly as a day of two does.
    const one = (await createDive(db, { date: '2026-08-16', title: 'one' })).id;
    const two = (await createDive(db, { date: '2026-08-16', title: 'two' })).id;
    const plan = (await createDive(db, { date: '2026-08-16', status: 'planned', title: 'plan' })).id;
    await reorderDivesForDate(db, '2026-08-16', [two, one]);

    // `chronological()` reads every live dive through the real comparator, planned included,
    // so this is the day as the app actually orders it.
    expect((await mustGet(two)).manualOrder).toBe(1);
    expect((await mustGet(plan)).manualOrder).toBeNull();
  });

  it('refuses a duplicated id', async () => {
    const [one, two, three] = await threeUntimed();
    await expect(
      reorderDivesForDate(db, '2026-08-16', [one, one, two, three]),
    ).rejects.toThrow(/duplicate id/i);
  });

  it('ignores tombstoned dives, which are no longer part of the day', async () => {
    const [one, two, three] = await threeUntimed();
    await softDeleteDive(db, two);
    await reorderDivesForDate(db, '2026-08-16', [three, one]);
    expect(await chronological()).toEqual(['three', 'one']);
  });

  it('is a no-op on a date with no dives', async () => {
    expect(await reorderDivesForDate(db, '2026-08-16', [])).toEqual({
      applied: true,
      effectiveOrder: [],
      overriddenIds: [],
    });
  });

  it('reports the partial truth on a mixed day, rather than a flat success', async () => {
    // One timed dive and two untimed. §2.5 puts the timed one first whatever
    // the hand order says, so a drag that tries to sink it below the others
    // partly takes effect and partly does not — and the caller is told which.
    const timed = await createDive(db, { date: '2026-08-16', timeIn: '09:00', title: 'timed' });
    const a = await createDive(db, { date: '2026-08-16', title: 'a' });
    const b = await createDive(db, { date: '2026-08-16', title: 'b' });

    const outcome = await reorderDivesForDate(db, '2026-08-16', [b.id, a.id, timed.id]);
    expect(outcome.applied).toBe(false);
    expect(outcome.effectiveOrder).toEqual([timed.id, b.id, a.id]);
    expect(await chronological()).toEqual(['timed', 'b', 'a']);
    // The two untimed dives DID swap; only the timed one's slot was overridden.
    expect(outcome.overriddenIds).toEqual([b.id, a.id, timed.id]);
  });
});

describe('softDeleteDive', () => {
  it('tombstones rather than removing, so sync can propagate the deletion', async () => {
    const created = await createDive(db, { date: '2026-08-16' });
    await softDeleteDive(db, created.id);
    expect(await getDive(db, created.id)).toBeNull();
    expect(await listDives(db)).toEqual([]);

    // M1d task 7. The two assertions above were this test's whole body, and they say
    // "the dive is gone from every read" — which a hard `DELETE FROM dives` satisfies
    // exactly as well, under a test named for the opposite behaviour. That would be
    // invisible until M2: a deletion no other device can ever learn about, because
    // `pull_changes` propagates a deletion as a row carrying a tombstone (DESIGN.md §7),
    // and a row that is gone carries nothing.
    //
    // Read past `liveDives` deliberately — every repository read filters tombstones out,
    // so the row this asserts on is one nothing else in this file can see.
    const row = (await db.select().from(dives).where(eq(dives.id, created.id))).at(0);
    expect(row).toBeDefined();
    expect(row?.deletedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    // §7's whole-row last-write-wins is keyed on updated_at, so a deletion that did not
    // advance it would lose the conflict against an earlier edit made on another device
    // — the dive would come back.
    expect(row?.updatedAt).toBe(row?.deletedAt);
  });

  it('closes the numbering up over a deleted dive, because dive numbers are computed', async () => {
    const first = await createDive(db, { date: '2026-08-16' });
    const middle = await createDive(db, { date: '2026-08-17' });
    const last = await createDive(db, { date: '2026-08-18' });

    const before = assignDiveNumbers(await listDives(db), 0);
    expect([before.get(first.id), before.get(middle.id), before.get(last.id)]).toEqual([1, 2, 3]);

    await softDeleteDive(db, middle.id);

    // DESIGN.md §2.5: dive numbers are computed from chronological position, never stored
    // — so deleting #2 makes the dive above it #2, on every device, with nothing to
    // migrate. Worth asserting over "the row disappeared": the row disappearing is the
    // easy half, and a stored number would leave a logbook reading #1, #3.
    const after = assignDiveNumbers(await listDives(db), 0);
    expect(after.get(first.id)).toBe(1);
    expect(after.get(last.id)).toBe(2);
    expect(after.has(middle.id)).toBe(false);
  });

  it("takes a dive's depth profile with it when the dive is deleted", async () => {
    const dive = await createDive(db, { date: '2026-02-19' });
    await putDiveSamples(db, dive.id, [[0, 1.27, 27.7, 188.9]]);

    await softDeleteDive(db, dive.id);

    // Not merely hidden: the series is tombstoned, so §7 carries the deletion to every other
    // device rather than leaving a profile behind for a dive that no longer exists.
    expect(await getDiveSamples(db, dive.id)).toBeNull();
  });
});

describe('repointDivesToSurvivors (§5, M2r)', () => {
  /** The row as stored, past the tombstone filter every read applies. */
  const stored = async (id: string) =>
    (await db.select().from(dives).where(eq(dives.id, id))).at(0);

  const survivors = (over: {
    sites?: Record<string, string>;
    centers?: Record<string, string>;
  }) => ({
    sites: new Map(Object.entries(over.sites ?? {})),
    centers: new Map(Object.entries(over.centers ?? {})),
  });

  it('moves the pointer and leaves the snapshot exactly as the diver recorded it', async () => {
    // §6 gives a dive two fields for one place with two jobs: `site_name` is history and
    // `site_id` is identity. A merge is a statement about identity, so the name is untouched
    // and the dive goes on reading as it was logged.
    const dive = await createDive(db, {
      date: '2026-08-16',
      siteId: 'folded',
      siteName: 'Blue Hole',
    });

    expect(await repointDivesToSurvivors(db, survivors({ sites: { folded: 'survivor' } }))).toEqual([
      dive.id,
    ]);

    const after = await getDive(db, dive.id);
    expect(after?.siteId).toBe('survivor');
    expect(after?.siteName).toBe('Blue Hole');
  });

  it('leaves the dive dirty and its clock advanced, or the server would undo it on the next pull', async () => {
    // The whole §7 argument in one assertion. `push_changes` restamps `updated_at`, so a
    // rewrite that did not flag the row would be overwritten by the server's stale copy —
    // and a flag without a clock is a row that wins a conflict it never enters (db/dirty.ts).
    const dive = await createDive(db, { date: '2026-08-16', siteId: 'folded' });
    await db.update(dives).set({ dirty: false }).where(eq(dives.id, dive.id));
    await tick();

    await repointDivesToSurvivors(db, survivors({ sites: { folded: 'survivor' } }));

    const row = await stored(dive.id);
    expect(row?.dirty).toBe(true);
    expect(String(row?.updatedAt) > dive.updatedAt).toBe(true);
  });

  it('writes nothing for a dive already pointing at the survivor', async () => {
    // The fixpoint. Without it the repair finds work on every cycle for ever, restamping
    // `updated_at` on a row nothing changed — §6's rule, and §7's conflict lost by the device
    // that did nothing.
    const dive = await createDive(db, { date: '2026-08-16', siteId: 'survivor' });
    await db.update(dives).set({ dirty: false }).where(eq(dives.id, dive.id));

    expect(await repointDivesToSurvivors(db, survivors({ sites: { folded: 'survivor' } }))).toEqual(
      [],
    );
    const row = await stored(dive.id);
    expect(row?.dirty).toBe(false);
    expect(row?.updatedAt).toBe(dive.updatedAt);
  });

  it('touches nothing at all when nothing has been merged', async () => {
    const dive = await createDive(db, { date: '2026-08-16', siteId: 'a', centerId: 'b' });
    await db.update(dives).set({ dirty: false }).where(eq(dives.id, dive.id));

    expect(await repointDivesToSurvivors(db, survivors({}))).toEqual([]);
    expect((await stored(dive.id))?.dirty).toBe(false);
  });

  it('moves a centre as readily as a site, and both on one dive in one write', async () => {
    // §5 merges "a site or center" in one breath, `tripKeyOf` groups by the centre, and a
    // merged centre splits one trip in two with nothing to show for it.
    const dive = await createDive(db, {
      date: '2026-08-16',
      siteId: 'old-site',
      siteName: 'Blue Hole',
      centerId: 'old-centre',
      centerName: 'Aquarius',
    });

    expect(
      await repointDivesToSurvivors(
        db,
        survivors({ sites: { 'old-site': 'new-site' }, centers: { 'old-centre': 'new-centre' } }),
      ),
    ).toEqual([dive.id]);

    const after = await getDive(db, dive.id);
    expect(after?.siteId).toBe('new-site');
    expect(after?.centerId).toBe('new-centre');
    expect(after?.siteName).toBe('Blue Hole');
    expect(after?.centerName).toBe('Aquarius');
  });

  it('moves a centre on a dive whose site was not merged, and vice versa', async () => {
    const site = await createDive(db, { date: '2026-08-16', siteId: 'folded', centerId: 'kept' });
    const centre = await createDive(db, { date: '2026-08-17', siteId: 'kept', centerId: 'folded' });

    await repointDivesToSurvivors(
      db,
      survivors({ sites: { folded: 'site-survivor' }, centers: { folded: 'centre-survivor' } }),
    );

    expect((await getDive(db, site.id))?.siteId).toBe('site-survivor');
    expect((await getDive(db, site.id))?.centerId).toBe('kept');
    expect((await getDive(db, centre.id))?.centerId).toBe('centre-survivor');
    expect((await getDive(db, centre.id))?.siteId).toBe('kept');
  });

  it('moves every dive that pointed at the folded row, not merely the first', async () => {
    const first = await createDive(db, { date: '2026-08-16', siteId: 'folded' });
    const second = await createDive(db, { date: '2026-08-17', siteId: 'folded' });
    const elsewhere = await createDive(db, { date: '2026-08-18', siteId: 'somewhere-else' });

    const moved = await repointDivesToSurvivors(db, survivors({ sites: { folded: 'survivor' } }));

    expect(moved.sort()).toEqual([first.id, second.id].sort());
    expect((await getDive(db, elsewhere.id))?.siteId).toBe('somewhere-else');
  });

  it('repoints a planned dive as readily as a logged one', async () => {
    // A plan becomes a dive. Skipping it would leave the one dive in the logbook that is
    // still going to be edited pointing at a row nothing shows.
    const planned = await createDive(db, { date: '2026-09-30', status: 'planned', siteId: 'folded' });

    await repointDivesToSurvivors(db, survivors({ sites: { folded: 'survivor' } }));

    expect((await getDive(db, planned.id))?.siteId).toBe('survivor');
  });

  it('skips a tombstoned dive rather than pushing a whole row to say nothing', async () => {
    const deleted = await createDive(db, { date: '2026-08-16', siteId: 'folded' });
    await softDeleteDive(db, deleted.id);
    const before = await stored(deleted.id);
    await tick();

    expect(await repointDivesToSurvivors(db, survivors({ sites: { folded: 'survivor' } }))).toEqual(
      [],
    );

    const after = await stored(deleted.id);
    expect(after?.siteId).toBe('folded');
    expect(after?.updatedAt).toBe(before?.updatedAt);
  });

  it('leaves a dive with no site and no centre alone', async () => {
    const dive = await createDive(db, { date: '2026-08-16' });
    await db.update(dives).set({ dirty: false }).where(eq(dives.id, dive.id));

    expect(await repointDivesToSurvivors(db, survivors({ sites: { folded: 'survivor' } }))).toEqual(
      [],
    );
    expect((await stored(dive.id))?.dirty).toBe(false);
  });
});
