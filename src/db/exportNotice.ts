import { useSyncExternalStore } from 'react';

import type { ExportKind } from '../domain/dataExport';
import { t } from '../i18n';

/**
 * **What the last export said, and where: on *Account & data* while the page is in front, and on the
 * Dives list once it is not** (#216, the owner's picks of 2026-12-22).
 *
 * An export of an account's first download waits for it (`cloud/wholeLogbook.ts`), for minutes on a weak
 * signal, and a diver leaves the page meanwhile. The file used to open a phone's share sheet over
 * whatever was on screen by then, and a failure was said to nobody. Now what came of it waits on the
 * Dives list, as an import's answer does (`importNotice.ts`), and a file that is ready is made again when
 * the diver asks for it there: what is kept is which file, never its text, so it holds the logbook as it
 * is at the press and not as it was minutes before.
 *
 * **In front, not merely open.** In a wide window *New dive* stands beside the page and opens over it, so
 * the page can be open and unseen. The page says both (`exportPageOpened`, `exportPageInFront`), counted
 * and not flagged, because a mail's link can open the account screen, which draws the page too, over one
 * already open.
 *
 * **What was said on the page goes with it; what was left for the list stays** until it is pressed away,
 * another export starts, or this phone's logbook is no longer the one it was about (`logbookChanged`,
 * importNotice.ts, which puts both notices away). That only part of the logbook is here goes from both
 * once the rest has come (`logbookArrived`). Module state, for `importNotice.ts`'s reason, and like
 * it for the app's run and no longer.
 */
export type ExportReport =
  /** Made while nobody was looking at the page, so not handed over: a press on the list does that. */
  | { readonly kind: 'ready'; readonly file: ExportKind; readonly part: boolean }
  /** Refused: only part of the account's logbook is here, and this many dives of it. */
  | { readonly kind: 'part'; readonly file: ExportKind; readonly dives: number }
  /** This phone cannot share a file at all (`platform/shareFile.ts`). */
  | { readonly kind: 'unavailable' }
  /** Anything else: nothing was written. */
  | { readonly kind: 'failed' };

export interface SaidExport {
  readonly report: ExportReport;
  /** Left for the Dives list, rather than said on the page. */
  readonly onList: boolean;
}

/** The two files by the names divers know them by, which are no language's. */
const FORMAT: Record<ExportKind, string> = { csv: 'CSV', json: 'JSON' };

/**
 * What a report says, made as it is drawn, so a change of language says it in the new one. `signedIn` is
 * the reader's session now: whether the rest of a logbook comes with another try or with signing in.
 */
export function exportSaid(report: ExportReport, signedIn: boolean): string {
  switch (report.kind) {
    case 'ready':
      return t('settings.exportReady', { format: FORMAT[report.file] });
    case 'part':
      return t(signedIn ? 'settings.exportPart' : 'settings.exportPartSignedOut', { count: report.dives });
    case 'unavailable':
      return t('settings.exportUnavailable');
    case 'failed':
      return t('settings.exportFailed');
  }
}

let said: SaidExport | null = null;
let waits = false;
/** Pages open, and pages in front of the diver. */
let open = 0;
let inFront = 0;
const listeners = new Set<() => void>();

function changed(): void {
  for (const listener of listeners) listener();
}

/** Once, however often it is called: an effect's clean-up must not count twice. */
function once(undo: () => void): () => void {
  let done = false;
  return () => {
    if (done) return;
    done = true;
    undo();
  };
}

/** The page is open; its own way to say it closed. The last one takes what was said on it along. */
export function exportPageOpened(): () => void {
  open += 1;
  return once(() => {
    open -= 1;
    if (open === 0 && said !== null && !said.onList) dismissExportNotice();
  });
}

/** The page is what the diver is looking at; its own way to say it no longer is. */
export function exportPageInFront(): () => void {
  inFront += 1;
  return once(() => {
    inFront -= 1;
  });
}

/** Whether what an export says now is said on the page. */
export function exportsToThePage(): boolean {
  return inFront > 0;
}

/** Says what came of an export: on the page if it is in front, on the Dives list if not. */
export function sayExport(report: ExportReport): void {
  said = { report, onList: !exportsToThePage() };
  changed();
}

/**
 * A download of the account's logbook has ended, so all of it is here (`pullChanges`, cloud/sync.ts). That
 * only part of it was is no longer true, wherever it is said; anything else an export said still is.
 */
export function logbookArrived(): void {
  if (said?.report.kind === 'part') dismissExportNotice();
}

/** Pressed away on the list, handed over, or put away as the next export starts. */
export function dismissExportNotice(): void {
  if (said === null) return;
  said = null;
  changed();
}

export function exportReport(): SaidExport | null {
  return said;
}

/** Whether the export running is waiting for the account's download, for the page to say so. */
export function setExportWaits(next: boolean): void {
  if (waits === next) return;
  waits = next;
  changed();
}

export function exportWaits(): boolean {
  return waits;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useExportReport(): SaidExport | null {
  return useSyncExternalStore(subscribe, exportReport, exportReport);
}

export function useExportWaits(): boolean {
  return useSyncExternalStore(subscribe, exportWaits, exportWaits);
}
