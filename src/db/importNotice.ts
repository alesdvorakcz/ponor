import { useSyncExternalStore } from 'react';

import { t, type TranslationKey } from '../i18n';
import { dismissExportNotice } from './exportNotice';
import type { ImportOutcome } from './importDives';

/**
 * **What an import said, and — when the page it was started on had gone — where it waits** (#163, the
 * owner's call of 15 Dec).
 *
 * *Data import* on *Account & data* reads the files, writes the dives and says what came of it, under
 * its pill. An import takes a while, and a diver can leave the page while it runs: the dives are
 * written all the same, and the sentences — which files could not be read — used to go with the page.
 * Now the page says them itself while it is on screen, and **only when it is gone** they wait here and
 * the Dives list pins them above itself, as it pins what a sign-in did (`cloud/signInNotice.ts`): at
 * once when the list is under the page, otherwise the first time it is opened. Pressing the notice
 * puts it away, and a later import's takes its place — the page puts it away as the next import
 * starts, as it clears its own sentence, so what is said is always about the last import.
 *
 * **Here, beside `importDives.ts`, rather than in `cloud/` with the sign-in's.** That one is about a
 * sign-in and its session; this is about the local logbook's import, which `importDives.ts` owns — the
 * outcome reported and the sentence for each reason a file failed. It is module state for the sign-in
 * notice's reason: the writer is a page that is gone by the time the reader draws. It lives for the
 * app's run and no longer, and it is about this phone's logbook, so it ends when another account's
 * session takes the place of the one here (`AuthLinks.tsx`, beside the sign-in's) and whenever that
 * logbook is erased (`eraseLocalLogbook`, cloud/claim.ts): a sign-out, a start over, a deletion, and a
 * sign-in that replaces another account's logbook among them. Not when a session ends by itself, which
 * leaves the logbook here. `logbookChanged`, below, which also keeps an import still on its way from leaving a
 * notice about the logbook it started in.
 *
 * **What is kept is the outcome, not its sentences**, which are made at the draw: a change of language
 * says them in the new one, as `signInNoticeLines` does.
 */
export type ImportReport =
  /** The files were read and written: `importFiles`' own account of it. */
  | { readonly kind: 'done'; readonly outcome: ImportOutcome }
  /** This device has no file picker (`platform/pickImportFiles.ts`). */
  | { readonly kind: 'unavailable' }
  /** The picker or the write failed outright, so nothing was written. */
  | { readonly kind: 'unexpected' };

/** One failed *file*'s reason, read off `ImportOutcome` rather than retyped here, so a fourth reason
 * added to `importDives.ts` cannot leave `IMPORT_FAILURE_KEYS` incomplete without TypeScript saying so. */
type ImportFailureReason = ImportOutcome['failed'][number]['reason'];

/**
 * **Which sentence each import failure reason gets.** `importDives.ts`'s own docblock on
 * `ImportOutcome['failed']` is the reason there are three rather than one: an unrecognised file is a
 * diver's fixable mistake, an unreadable one is the file's own fault, and an unwritable one is this
 * device's — three different things to read, not one failure with a footnote.
 *
 * Ordered from the diver's own mistake to this device's, which `importSaid` reports them in for the
 * same reason `importDives.ts` lists them in that order: it is also the order a diver can act on them
 * in, from "pick a different file" down to "nothing to do but retry".
 */
const IMPORT_FAILURE_KEYS: Record<ImportFailureReason, TranslationKey> = {
  unrecognised: 'settings.importUnrecognised',
  unreadable: 'settings.importFailed',
  unwritable: 'settings.importUnwritable',
};

/**
 * **What an import says, as one paragraph** — on the page under its pill, and on the Dives list in the
 * notice, the same words in both places.
 *
 * The two counts first — `t()` takes a flat `{{key}}` dictionary, so `outcome.failed` is read after
 * them, grouped by reason rather than interpolated as a list. Grouped by reason and reported in
 * `IMPORT_FAILURE_KEYS`' own order, never joined into one list: folding "picked the wrong file" in
 * with "this file is damaged" would turn a fixable mistake into something as final-looking as one that
 * is not. The order comes from that object itself rather than a second list beside it, so a fourth
 * reason gets a required entry there and is reported here without anyone remembering to.
 */
export function importSaid(report: ImportReport): string {
  if (report.kind === 'unavailable') return t('settings.importUnavailable');
  if (report.kind === 'unexpected') return t('settings.importUnexpected');
  const { outcome } = report;
  const said = [t('settings.importDone', { imported: outcome.imported, alreadyThere: outcome.alreadyThere })];
  for (const reason of Object.keys(IMPORT_FAILURE_KEYS) as ImportFailureReason[]) {
    const files = outcome.failed.filter((file) => file.reason === reason).map((file) => file.name);
    if (files.length > 0) said.push(t(IMPORT_FAILURE_KEYS[reason], { files: files.join(', ') }));
  }
  return said.join(' ');
}

let current: ImportReport | null = null;
const listeners = new Set<() => void>();
/** How many times this phone's logbook has stopped being the one an act was started on. */
let changes = 0;

function set(next: ImportReport | null): void {
  current = next;
  for (const listener of listeners) listener();
}

/**
 * Left by an import that answered after its page had gone. A later one's takes its place.
 *
 * **Not if this phone's logbook changed while it ran** (review of PR #201): `since` is `logbookChanges()`
 * as the import started, and a `logbookChanged()` since then means the answer is about a logbook that is
 * gone or someone else's — it would be pinned for whoever is there now. A notice already standing would
 * have been put away by that change, so one still on its way is not left.
 */
export function leaveImportNotice(report: ImportReport, since?: number): void {
  if (since !== undefined && since !== changes) return;
  set(report);
}

/** Pressed away on the Dives list, or put away as the next import starts. */
export function dismissImportNotice(): void {
  if (current !== null) set(null);
}

/**
 * **This phone's logbook is no longer the one an import's or an export's notice is about**: another
 * account's session took the place of the one here (`AuthLinks.tsx`), or the logbook is being erased (`eraseLocalLogbook`,
 * cloud/claim.ts). The notices standing go, and an import or an export still on its way leaves none
 * (`leaveImportNotice`'s `since`; `cloud/logbookExport.ts`, #216).
 */
export function logbookChanged(): void {
  changes += 1;
  dismissImportNotice();
  dismissExportNotice();
}

/** Taken as an import or an export starts, to tell whether the logbook changed meanwhile. */
export function logbookChanges(): number {
  return changes;
}

export function importNotice(): ImportReport | null {
  return current;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useImportNotice(): ImportReport | null {
  return useSyncExternalStore(subscribe, importNotice, importNotice);
}
