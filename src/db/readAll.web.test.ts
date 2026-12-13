// The browser's file by its full name: Jest resolves `./readAll` to the phone's, as Metro does for
// a phone (`symbolName.test.tsx` imports a platform file the same way). The phone's read is the
// query as it is, `Promise.resolve(query)`, and has nothing here to test.
import { roomBeingMade } from './makeRoom';
import { readAll as readAllInBrowser } from './readAll.web';

// `./makeRoom` resolves to the phone's here, as `./readAll.web` imports it; the browser's answer is
// what each test says it is.
jest.mock('./makeRoom', () => ({ roomBeingMade: jest.fn(() => null) }));
const mockRoomBeingMade = roomBeingMade as jest.Mock;

/**
 * A stand-in for a drizzle select on the synchronous driver: the parts `readAll.web.ts` uses, over
 * `count` rows, refusing any page longer than `ceiling` rows as the browser refuses one over 1 MiB.
 */
function select(count: number, { ceiling = Infinity, limit }: { ceiling?: number; limit?: number } = {}) {
  const rows = Array.from({ length: count }, (_, i) => ({ id: i }));
  const runs: { limit: unknown; offset: unknown }[] = [];
  const query = {
    config: { limit, offset: undefined } as { limit?: unknown; offset?: unknown },
    limit(value: number) {
      query.config.limit = value;
      return query;
    },
    offset(value: number) {
      query.config.offset = value;
      return query;
    },
    all() {
      const { limit: l, offset: o } = query.config;
      runs.push({ limit: l, offset: o });
      const from = typeof o === 'number' ? o : 0;
      const page = typeof l === 'number' ? rows.slice(from, from + l) : rows;
      if (page.length > ceiling) throw new Error(`The synchronous result is ${page.length * 600} bytes, which is more than the 1048572 bytes that synchronous calls can return on web.`);
      return page;
    },
    then<T>(resolve: (value: typeof rows) => T) {
      runs.push({ limit: 'whole', offset: 'whole' });
      return Promise.resolve(resolve(rows));
    },
  };
  return { rows, runs, query };
}

describe('readAll in a browser (#26)', () => {
  it('reads every row, in pages', async () => {
    const { rows, runs, query } = select(2500);
    await expect(readAllInBrowser(query)).resolves.toEqual(rows);
    expect(runs).toEqual([
      { limit: 1000, offset: 0 },
      { limit: 1000, offset: 1000 },
      { limit: 1000, offset: 2000 },
    ]);
  });

  it('reads a page the browser refuses again at half the size', async () => {
    const { rows, runs, query } = select(900, { ceiling: 600 });
    await expect(readAllInBrowser(query)).resolves.toEqual(rows);
    expect(runs.map((run) => run.limit)).toEqual([1000, 500, 500]);
  });

  it('puts the query’s own limit and offset back, so the next read starts from the query as built', async () => {
    const { query } = select(1500);
    await readAllInBrowser(query);
    expect(query.config).toEqual({ limit: undefined, offset: undefined });
  });

  it('puts them back when a read fails too', async () => {
    const { query } = select(10, { ceiling: 0 });
    await expect(readAllInBrowser(query)).rejects.toThrow(/synchronous result/);
    expect(query.config).toEqual({ limit: undefined, offset: undefined });
  });

  it('reads a query with a limit of its own as it is: it already asks for a short answer', async () => {
    const { runs, query } = select(5, { limit: 1 });
    await readAllInBrowser(query);
    expect(runs).toEqual([{ limit: 'whole', offset: 'whole' }]);
  });

  /**
   * The review of PR #164: while the worker is taking room for the writes ahead (`makeRoom.web.ts`)
   * it needs the main thread, so a synchronous read posted then would leave both waiting on each
   * other for 15 s in Safari. A read waits for the room first, and checks again before it reads.
   */
  describe('while room is being made (#151)', () => {
    afterEach(() => mockRoomBeingMade.mockReset().mockReturnValue(null));

    it('reads nothing until the room is made', async () => {
      let made: () => void = () => {};
      mockRoomBeingMade.mockReturnValueOnce(new Promise<void>((resolve) => (made = resolve))).mockReturnValue(null);
      const { rows, runs, query } = select(10);

      const reading = readAllInBrowser(query);
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(runs).toEqual([]);

      made();
      await expect(reading).resolves.toEqual(rows);
      expect(runs).toHaveLength(1);
    });

    it('waits again when more room is asked for meanwhile', async () => {
      let first: () => void = () => {};
      let second: () => void = () => {};
      mockRoomBeingMade
        .mockReturnValueOnce(new Promise<void>((resolve) => (first = resolve)))
        .mockReturnValueOnce(new Promise<void>((resolve) => (second = resolve)))
        .mockReturnValue(null);
      const { runs, query } = select(10);

      const reading = readAllInBrowser(query);
      first();
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(runs).toEqual([]);

      second();
      await reading;
      expect(runs).toHaveLength(1);
    });

    it('holds a query with a limit of its own as well', async () => {
      let made: () => void = () => {};
      mockRoomBeingMade.mockReturnValueOnce(new Promise<void>((resolve) => (made = resolve))).mockReturnValue(null);
      const { runs, query } = select(5, { limit: 1 });

      const reading = readAllInBrowser(query);
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(runs).toEqual([]);

      made();
      await reading;
      expect(runs).toEqual([{ limit: 'whole', offset: 'whole' }]);
    });
  });
});
