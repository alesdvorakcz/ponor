import { readExportSource } from '../db/exportSource';
import { awaitingFirstDownload } from '../db/syncState';
import type { Db } from '../db/types';
import type { ExportSource } from '../domain/dataExport';
import type { SyncEngine } from './syncEngine';

/**
 * **The whole logbook, for an export: what is missing is brought down first** (#141, found in the
 * review of PR #213). An account's first download arrives in pages, minutes of them on a weak signal,
 * and a diver who has just signed in on a new device may well want their file at once. Read then, it
 * would hold the dives that had landed, look complete, and say nothing.
 *
 * So while that download has not finished, this asks the engine for a cycle and reads after it. The
 * engine runs one at a time, so the cycle comes after a download under way, and carries on from where a
 * stopped one got to. Whatever the cycle says of itself, `readExportSource` looks for itself and refuses
 * a logbook that is still not whole: with no signal the diver reads that nothing was written.
 *
 * **Once a download has finished the network is never asked**, so a logbook that is here is exported
 * with no signal, as it is on the day the diver took it (§1). What another device has added since is on
 * its way like any other change.
 */
export async function readWholeLogbook(
  db: Db,
  engine: Pick<SyncEngine, 'request'>,
  signedIn: boolean,
): Promise<ExportSource> {
  if (await awaitingFirstDownload(db, signedIn)) await engine.request();
  return readExportSource(db, signedIn);
}
