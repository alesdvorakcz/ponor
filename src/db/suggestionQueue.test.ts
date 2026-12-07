import { onLocalWrite } from './dirty';
import {
  countQueuedSuggestions,
  dropQueuedSuggestion,
  queueSuggestion,
  queuedSuggestions,
  queuedSuggestionsCountQuery,
  wipeQueuedSuggestions,
} from './suggestionQueue';
import { createTestDb, type TestDb } from './testDb';

/**
 * **Suggestions waiting on the phone (#54, strip 5).** Pressing *Send suggestion* writes one row here;
 * `cloud/suggestions.ts` sends it with the next sync. Local only, so there is no flag, no clock and no
 * tombstone: a row is there until the server has it.
 */

let db: TestDb;
beforeEach(() => {
  db = createTestDb();
});

const suggestion = { kind: 'site', placeId: 'site-1', fields: { name: 'Kotelna' }, note: 'Spelling' } as const;

describe('queueSuggestion', () => {
  it('writes one row with a new UUIDv7 id and returns the id', async () => {
    const id = await queueSuggestion(db, suggestion);

    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    const rows = await queuedSuggestions(db);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id, kind: 'site', placeId: 'site-1', fields: { name: 'Kotelna' }, note: 'Spelling' });
    expect(Number.isNaN(Date.parse(rows[0]?.createdAt ?? ''))).toBe(false);
  });

  it('keeps a note-only suggestion, and a null note', async () => {
    await queueSuggestion(db, { kind: 'center', placeId: 'c1', fields: {}, note: 'Closed down' });
    await queueSuggestion(db, { kind: 'site', placeId: 's1', fields: { depth_max: 30 }, note: null });

    const rows = await queuedSuggestions(db);
    expect(rows.map((row) => [row.kind, row.fields, row.note])).toEqual([
      ['center', {}, 'Closed down'],
      ['site', { depth_max: 30 }, null],
    ]);
  });

  it('lists oldest first, by when each was queued', async () => {
    const first = await queueSuggestion(db, suggestion);
    await new Promise((resolve) => setTimeout(resolve, 5));
    const second = await queueSuggestion(db, { ...suggestion, placeId: 'site-2' });

    expect((await queuedSuggestions(db)).map((row) => row.id)).toEqual([first, second]);
  });

  /** It asks for a sync as any save does (§7.5's 10 s debounce), though it flags no row. */
  it('announces the write', async () => {
    const heard: number[] = [];
    const stop = onLocalWrite(() => heard.push(1));
    await queueSuggestion(db, suggestion);
    stop();
    expect(heard).toHaveLength(1);
  });
});

describe('the queue', () => {
  it('drops one by id and counts what is left', async () => {
    const a = await queueSuggestion(db, suggestion);
    await queueSuggestion(db, { ...suggestion, placeId: 'site-2' });
    expect(await countQueuedSuggestions(db)).toBe(2);

    await dropQueuedSuggestion(db, a);

    expect(await countQueuedSuggestions(db)).toBe(1);
    expect((await queuedSuggestions(db)).map((row) => row.placeId)).toEqual(['site-2']);
  });

  it('is counted by the live query the indicator watches', async () => {
    await queueSuggestion(db, suggestion);
    expect(await queuedSuggestionsCountQuery(db)).toHaveLength(1);
  });

  it('wipes every row', async () => {
    await queueSuggestion(db, suggestion);
    await queueSuggestion(db, suggestion);
    await wipeQueuedSuggestions(db);
    expect(await countQueuedSuggestions(db)).toBe(0);
  });
});
