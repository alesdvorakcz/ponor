import { overTheCeiling, readInPages } from './pagedRead';

/** A table of `count` rows that refuses any page longer than `ceiling` rows, as the browser does. */
function table(count: number, ceiling = Infinity) {
  const rows = Array.from({ length: count }, (_, i) => i);
  const asked: [number, number][] = [];
  const readPage = (limit: number, offset: number) => {
    asked.push([limit, offset]);
    const page = rows.slice(offset, offset + limit);
    if (page.length > ceiling) {
      throw new Error(`The synchronous result is ${page.length * 400} bytes, which is more than the 1048572 bytes that synchronous calls can return on web.`);
    }
    return page;
  };
  return { rows, asked, readPage };
}

describe('readInPages', () => {
  it('reads a table in pages until one comes back short', () => {
    const { rows, asked, readPage } = table(25);
    expect(readInPages(readPage, 10)).toEqual(rows);
    expect(asked).toEqual([
      [10, 0],
      [10, 10],
      [10, 20],
    ]);
  });

  it('reads one more, empty, page when the table ends on a page boundary', () => {
    const { rows, asked, readPage } = table(20);
    expect(readInPages(readPage, 10)).toEqual(rows);
    expect(asked.at(-1)).toEqual([10, 20]);
  });

  it('reads an empty table as no rows', () => {
    expect(readInPages(table(0).readPage, 10)).toEqual([]);
  });

  it('halves a page the browser refuses for its size, and keeps the smaller size', () => {
    const { rows, asked, readPage } = table(10, 3);
    expect(readInPages(readPage, 8)).toEqual(rows);
    expect(asked).toEqual([
      [8, 0],
      [4, 0],
      [2, 0],
      [2, 2],
      [2, 4],
      [2, 6],
      [2, 8],
      [2, 10],
    ]);
  });

  it('throws a row the browser cannot return even alone', () => {
    const { readPage } = table(5, 0);
    expect(() => readInPages(readPage, 4)).toThrow(/synchronous result/);
  });

  it('throws any other failure at once, without trying a smaller page', () => {
    const asked: number[] = [];
    const broken = (limit: number) => {
      asked.push(limit);
      throw new Error('no such table: dive_sites');
    };
    expect(() => readInPages(broken, 8)).toThrow('no such table: dive_sites');
    expect(asked).toEqual([8]);
  });
});

describe('overTheCeiling', () => {
  it('knows the browser’s refusal by its sentence', () => {
    expect(
      overTheCeiling(new Error('The synchronous result is 1265617 bytes, which is more than the 1048572 bytes that synchronous calls can return on web. Use the async API for large results.')),
    ).toBe(true);
  });

  it('is no other failure', () => {
    expect(overTheCeiling(new Error('database is locked'))).toBe(false);
    expect(overTheCeiling('The synchronous result was fine')).toBe(false);
  });
});
