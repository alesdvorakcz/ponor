import { db } from '../db/client';
import { dismissExportNotice, exportsToThePage, sayExport, setExportWaits, type ExportReport } from '../db/exportNotice';
import { PartOfLogbook, readExportSource } from '../db/exportSource';
import { logbookChanges } from '../db/importNotice';
import { beginLogbookAct, type LogbookAct } from '../db/logbookAct';
import { csvExport, jsonExport, type ExportFile, type ExportKind, type ExportSource } from '../domain/dataExport';
import type { UnitSystem } from '../format/units';
import { SHARING_COVERS_THE_SCREEN, shareTextFile } from '../platform/shareFile';
import { syncEngine } from './syncEngine';
import { readWholeLogbook } from './wholeLogbook';

export interface ExportRequest {
  readonly file: ExportKind;
  /** The part of an account's logbook that is here, for a diver who has read that it is one. */
  readonly part?: boolean;
  /** *Account & data*, or *Share the file* on the Dives list. */
  readonly from: 'page' | 'list';
  readonly signedIn: boolean;
  readonly units: UnitSystem;
}

const BUILD: Record<ExportKind, (source: ExportSource, units: UnitSystem) => ExportFile> = {
  csv: csvExport,
  json: (source) => jsonExport(source),
};

/** The act a press starts (`db/logbookAct.ts`), which says whose button turns its ring. */
export function exportAct(file: ExportKind, part: boolean): LogbookAct {
  if (part) return 'exportPart';
  return file === 'csv' ? 'exportCsv' : 'exportJson';
}

/**
 * The logbook for *Share the file*, or null when only part of it is here. **That press waits for nothing it
 * can do without** (review of PR #217): the wait was the first press's, and its notice says the file is
 * ready. A device whose download never began, because the server refuses what it sends, would otherwise
 * wait, fail, and be told the same again at every press, with no way out for the dives made on it.
 */
async function whatIsHere(): Promise<ExportSource | null> {
  try {
    return await readExportSource(db);
  } catch (error) {
    if (error instanceof PartOfLogbook) return null;
    throw error;
  }
}

/**
 * **Reads the logbook, builds one file and hands it over**: to the share sheet on a phone, to the
 * browser's downloads on the web (`platform/shareFile`, #141). Outside the page since #216, because an
 * export outlives it and can be asked for on the Dives list too.
 *
 * **Nothing is caught in the middle.** The read fails rather than give part of a logbook nobody asked
 * for, the build cannot half-succeed, and `shareTextFile` hands over nothing it could not write whole.
 * **A partial export that looks complete is the worst outcome available here**, because a diver keeps it
 * and discards the original, so a part is only ever made when it was asked for, and says it is one.
 *
 * **The file is handed over at once while that covers nothing the diver is doing**: the page is in front,
 * or the press on the list has only just been made, or this is a browser, whose download opens over
 * nothing. Otherwise the Dives list says it is ready (`db/exportNotice.ts`), and the press there comes
 * back here and makes it again.
 *
 * **An answer about a logbook that has gone is given to nobody but the diver still looking at the page**
 * (`logbookChanges`): erased by a sign-out, say, or another account's by now, and pinned on the list it would
 * greet whoever is there next.
 *
 * It never blocks (§1). A press while any act runs is ignored rather than queued: an export is idempotent,
 * and re-pressing it buys nothing but a second copy.
 */
export function runExport({ file, part = false, from, signedIn, units }: ExportRequest): void {
  const end = beginLogbookAct(exportAct(file, part));
  if (end === null) return;
  // Cleared at the start, so a sentence stands only while it is still true. What the press itself stands
  // in, the part's sentence or the list's notice, stays while its ring turns.
  if (from === 'page' && !part) dismissExportNotice();
  const since = logbookChanges();
  const say = (report: ExportReport) => {
    if (logbookChanges() === since) sayExport(report);
    else if (exportsToThePage()) sayExport({ kind: 'failed' });
  };

  void (async () => {
    let waited = false;
    try {
      const source = part
        ? await readExportSource(db, { part: true })
        : ((from === 'list' ? await whatIsHere() : null) ??
          (await readWholeLogbook(db, syncEngine, signedIn, (waiting) => {
            waited = true;
            setExportWaits(waiting);
          })));
      const made = BUILD[file](source, units);
      const looking = exportsToThePage() || (from === 'list' && !waited) || !SHARING_COVERS_THE_SCREEN;
      if (!looking || logbookChanges() !== since) {
        say({ kind: 'ready', file, part: source.part === true });
        return;
      }
      if ((await shareTextFile(made.name, made.text)) === 'unavailable') say({ kind: 'unavailable' });
      else dismissExportNotice();
    } catch (error) {
      say(error instanceof PartOfLogbook ? { kind: 'part', file, dives: error.dives } : { kind: 'failed' });
    } finally {
      end();
    }
  })();
}
