import { readExportSource } from '../db/exportSource';
import { accountDownload } from '../db/syncState';
import type { Db } from '../db/types';
import type { ExportSource } from '../domain/dataExport';
import type { SyncEngine } from './syncEngine';

/**
 * **The logbook for an export: an account's that is not all here is brought down first** (#141, found in
 * the review of PR #213). An account's first download arrives in pages, minutes of them on a weak signal,
 * and a diver who has just signed in on a new device may well want their file at once. Read then, it would
 * hold the dives that had landed, look complete, and say nothing.
 *
 * So until a download has ended this asks the engine for a cycle and reads after it. The engine runs one
 * at a time, so the cycle comes after a download under way, which costs one more short one, and carries on
 * from where a stopped one got to. Whatever the cycle says of itself, `readExportSource` looks for itself
 * and refuses part of a download (`PartOfLogbook`): with no signal the diver reads that nothing was
 * written, and may then ask for the part.
 *
 * **`onWaiting` is told when the wait starts and when it ends** (#216), so the page can say why the ring
 * turns for so long. It is told nothing when there is nothing to wait for.
 *
 * **Nobody signed in asks nothing**: a guest's cycle brings the catalogue, and never the rest of an
 * account's logbook.
 *
 * **Once a download has ended the network is not asked either**, so a logbook that is here is exported
 * with no signal (§1). What another device has added since is on its way like any other change.
 */
export async function readWholeLogbook(
  db: Db,
  engine: Pick<SyncEngine, 'request'>,
  signedIn: boolean,
  onWaiting: (waiting: boolean) => void = () => {},
): Promise<ExportSource> {
  if (signedIn && (await accountDownload(db)) !== 'whole') {
    onWaiting(true);
    try {
      await engine.request();
    } finally {
      onWaiting(false);
    }
  }
  return readExportSource(db);
}
