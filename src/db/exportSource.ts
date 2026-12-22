import { isOwnCatalogueRow, type ExportSource } from '../domain/dataExport';
import { todayCalendarDate } from '../domain/datetime';
import { listHeldDiveCenters, listHeldDiveSites } from './catalogue';
import { listCertifications } from './certifications';
import { listDiveSamples } from './diveSamples';
import { listDives } from './dives';
import { listGearItems } from './gearItems';
import { listHeldVersions } from './placeVersions';
import { readAll } from './readAll';
import { divesBeforeQuery, profileNamesQuery, readDivesBefore, readProfileNames } from './settings';
import { accountDownload, logbookOwnerQuery, readLogbookOwner } from './syncState';
import type { Db } from './types';

/**
 * **Only part of this account's logbook is on this device** (#141): its first download has begun and not
 * ended. An error of its own since #216, because the page says it in its own words, with how many dives
 * are here, and offers them as a part.
 */
export class PartOfLogbook extends Error {
  /** Dives this device holds, made here or come down so far. */
  readonly dives: number;
  constructor(dives: number) {
    super('readExportSource: only part of this account’s logbook is here');
    this.name = 'PartOfLogbook';
    this.dives = dives;
  }
}

/**
 * **Everything §8's export is made of, read once** — the read half of M3i, where
 * `domain/dataExport.ts` is the deciding half.
 *
 * It is `cloud/localLogbook.ts`'s shape read backwards: that module is a *write* across every
 * repository in an order it owns, and this is a *read* across the same ones. Nothing here
 * selects a row itself. Every list below is the repository's own reader (§4.1), which is what
 * makes the export see exactly what the app sees — the tombstone filter on the private tables
 * and `pickable`'s active-and-live filter on the catalogue, applied here because they are
 * applied everywhere.
 *
 * **The diver's own places are read as held** (`listHeldDiveSites` / `listHeldDiveCenters`, #55),
 * not as the app shows them: a version the diver keeps of a place is their own record and goes
 * beside it, and a place exported with that version laid over it would claim the catalogue held
 * what only the diver did.
 *
 * ── One rejection loses the whole export, deliberately ────────────────────────────────────
 *
 * The reads go out together and **a single failure rejects all of them**. There is no
 * per-table `catch`, no "export what we could", and no partial result: a file that is missing
 * a diver's certifications but looks like a complete logbook is worse than no file at all,
 * because they keep it and throw away the original. §1's "never block" binds on the *logging*
 * path; an export that cannot be complete must say so instead.
 *
 * **And part of an account's download is refused** (#141): it arrives in pages, and until the last one is
 * in, the rows below are some of a logbook with nothing to say so. Asked before the reads and again after,
 * so a download that begins, or an erase that ends, while they run is caught too. The caller brings the
 * rest down first (`cloud/wholeLogbook.ts`).
 *
 * **Unless a part is what was asked for** (`part`, #216): a diver who has read that it is one may still
 * want it, and for some no more will ever come. The source is then marked, and both files say so. A
 * logbook that has come down whole in the meantime is given whole.
 *
 * **An account of which nothing has come is not refused.** What is here was made here, and it may be
 * nowhere else: the push goes first, so a row the server never accepts means no download ever starts, and
 * this file is then the only way out for those dives.
 *
 * ── The three things this decides ─────────────────────────────────────────────────────────
 *
 * · **Which community rows are the diver's** — `isOwnCatalogueRow` (domain/dataExport.ts) owns
 *   the rule and this applies it, for the account this device keeps the logbook for (`sync_state`,
 *   #115). Not for whoever is signed in: with no signal an expired session cannot be read, and the
 *   export then left out every place the diver had added, after 25 s of trying (#141). Everything
 *   else in `dive_sites` and `dive_centers` is everybody's.
 * · **What an unreadable `dives_before` means.** `readDivesBefore` rather than
 *   `getDivesBefore`, because that one *throws* on a stored value it cannot read — correct for
 *   a screen that can offer the diver a way to fix it, and wrong for an export, where it would
 *   turn one bad settings row into "you may not have a copy of your dives". The raw value goes
 *   through unchanged and `assignDiveNumbers` degrades it to an offset of 0, which is exactly
 *   what the dive list already shows for the same row.
 * · **When the export was taken** — the instant for the JSON's own header, and the diver's
 *   local calendar date (`todayCalendarDate`, §4.1's owner) for the two file names. Two
 *   values rather than one because slicing a date out of an ISO instant is UTC, and §4.1 bans
 *   exactly that outside `domain/datetime.ts`.
 *
 * **`diveSamples` rides beside `dives` rather than nested onto it** — `listDiveSamples`
 * (db/diveSamples.ts) is its own repository read, exactly like every table above, and
 * `domain/dataExport.ts`'s own docblock says why the shape stays a sibling collection rather
 * than a field grafted onto a `Dive` that has never had one. Filtered through the same
 * tombstone rule as everything else here: a dive the diver deleted took its profile with it
 * (`softDeleteDive` tombstones both), so this needs no extra join to keep the two in step.
 */
export async function readExportSource(db: Db, { part = false }: { part?: boolean } = {}): Promise<ExportSource> {
  const download = await accountDownload(db);
  if (download === 'part' && !part) throw new PartOfLogbook((await listDives(db)).length);

  const [ownerRows, dives, diveSamples, certifications, gearItems, diveSites, diveCenters, placeVersions, divesBeforeRows, nameRows] =
    await Promise.all([
      readAll(logbookOwnerQuery(db)),
      listDives(db),
      listDiveSamples(db),
      listCertifications(db),
      // Every live item, retired ones included (#58): a dive's `gear` names them by id.
      listGearItems(db),
      listHeldDiveSites(db),
      listHeldDiveCenters(db),
      // The diver's own versions of public places, live ones, as held (#55).
      listHeldVersions(db),
      // Short, as the owner's is, and through `readAll` for its other half: in a browser it holds a
      // read while room is being made, when Safari could answer none (`readAll.web.ts`, #141).
      readAll(divesBeforeQuery(db)),
      // Who the diver is to others, as the last sync said (#147).
      readAll(profileNamesQuery(db)),
    ]);
  const after = await accountDownload(db);
  if (after !== download) {
    if (after === 'part' && !part) throw new PartOfLogbook(dives.length);
    throw new Error('readExportSource: the logbook changed while it was being read');
  }

  const ownerId = readLogbookOwner(ownerRows)?.id ?? null;
  const names = readProfileNames(nameRows);
  return {
    dives,
    diveSamples,
    certifications,
    gearItems,
    diveSites: diveSites.filter((site) => isOwnCatalogueRow(site, ownerId)),
    diveCenters: diveCenters.filter((center) => isOwnCatalogueRow(center, ownerId)),
    placeVersions,
    divesBefore: readDivesBefore(divesBeforeRows),
    username: names.username,
    name: names.name,
    exportedAt: new Date().toISOString(),
    exportedOn: todayCalendarDate(),
    part: download === 'part',
  };
}
