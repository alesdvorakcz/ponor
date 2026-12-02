/**
 * How many rows one statement writes when a pull is applied.
 *
 * SQLite binds at most 32,766 values in one statement, and the widest pulled table takes 100 rows
 * with room for three times its columns (`batches.test.ts` counts them). It is far below the limit
 * on purpose: a write is synchronous here, so this is also how long the screen waits.
 */
export const APPLY_BATCH_ROWS = 100;

/**
 * Writes `rows` a batch at a time, in order, and gives the thread back between two batches — so a
 * whole catalogue (#76) neither overflows one statement nor freezes the screen while it lands.
 *
 * A batch that fails stops the rest; what went before it stays. That is safe for a pull, which is
 * the only caller: its watermark is recorded after the last row, and writing a row twice changes
 * nothing (`applyPulledRows`' comparison).
 *
 * **No wait after the last batch**, so an ordinary sync — a handful of rows, one batch — takes no
 * timer at all.
 */
export async function inBatches<T>(
  rows: readonly T[],
  write: (batch: readonly T[]) => Promise<string[]>,
): Promise<string[]> {
  const written: string[] = [];
  for (let start = 0; start < rows.length; start += APPLY_BATCH_ROWS) {
    if (start > 0) await new Promise<void>((resolve) => setTimeout(resolve, 0));
    written.push(...(await write(rows.slice(start, start + APPLY_BATCH_ROWS))));
  }
  return written;
}
