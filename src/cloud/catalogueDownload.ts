import { useSyncExternalStore } from 'react';

import { useCatalogueDownloaded } from '../db/useCatalogueDownloaded';
import { useLogbookDownloaded } from '../db/useLogbookDownloaded';
import { forgetAnswer } from './askedDownload';
import { cloud } from './supabase';
import { useAuthSession } from './useAuthSession';
import { useLogbookOwner } from './useLogbookOwner';

/**
 * **How the first download of the catalogue is going, for a screen that would otherwise call an empty
 * device an empty catalogue** (#158).
 *
 * A new phone or browser holds no places until `pull_catalogue`'s last page is in, about 15 s in a
 * browser (#151). Until then *No community sites here yet* is false: they exist, and they are on
 * their way.
 *
 *  · `unread`: the device has not been asked yet. A screen says nothing then, in either direction (§10).
 *  · `done`: one has finished on this device, at any time, or this build has no backend.
 *  · `running`: none has finished, and nothing has gone wrong. Whether a cycle runs this very second is
 *    not asked: until the first one is over, one is running or about to (`syncTriggers.tsx`).
 *  · `failed`: none has finished, and the last cycle failed. The engine's own retry goes on
 *    (`RETRY_FIRST_MS`), and the word stays until a page lands or a cycle finishes, so what a screen
 *    says about it does not come and go with every try.
 */
export type CatalogueDownload = 'unread' | 'done' | 'running' | 'failed';

/** Whether the last word from the engine was a failure. In memory: after a restart the first cycle says it again. */
let failed = false;
/** Whether an account's cycle has gone all the way since the app opened. In memory for the same reason. */
let synced = false;
const listeners = new Set<() => void>();

function tell(): void {
  for (const listener of listeners) listener();
}

/** The sync engine's word (`SyncEngineDeps.onDownload`). */
export function noteDownload(didFail: boolean): void {
  if (failed === didFail) return;
  failed = didFail;
  // What a try the diver asked for had come to was said of the download before this (#106).
  forgetAnswer();
  tell();
}

/** The engine's word too (`SyncEngineDeps.onSynced`); `false` is a test's. */
export function noteSynced(now = true): void {
  if (synced === now) return;
  synced = now;
  tell();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const lastFailed = () => failed;
const sinceOpened = () => synced;

export function useCatalogueDownload(): CatalogueDownload {
  const didFail = useSyncExternalStore(subscribe, lastFailed, lastFailed);
  const finished = useCatalogueDownloaded();
  if (!cloud.configured || finished === true) return 'done';
  if (finished === undefined) return 'unread';
  return didFail ? 'failed' : 'running';
}

/**
 * **Whether the diver's own logbook has ever been here whole**, for a search that would otherwise call half
 * of it all of it (#165). Somebody who used Ponor as a guest has the catalogue already when they sign in, so
 * `useCatalogueDownload` is `done` while their dives are still on their way.
 *
 * `done` for a guest, whose logbook is here and nowhere else, and once a download has ended, until the server
 * asks for a whole one again (`forgetPull`): a
 * logbook a week old is whole enough to search, where `useLogbookDownload` below, asked about one dive that is
 * known to exist, waits for a cycle since the app opened. `failed` also where the account was signed out
 * before its logbook was in: nothing is asked for then either.
 */
export function useFirstLogbookDownload(): CatalogueDownload {
  const didFail = useSyncExternalStore(subscribe, lastFailed, lastFailed);
  const { session, resolved } = useAuthSession();
  const owner = useLogbookOwner();
  const finished = useLogbookDownloaded();
  if (!cloud.configured) return 'done';
  if (finished === undefined || !resolved) return 'unread';
  if (finished || (session === null && owner === null)) return 'done';
  return didFail || session === null ? 'failed' : 'running';
}

/**
 * How an account's logbook stands, for the page of a dive that is not here (#181). The website shows a
 * signed-in diver their dives and asks the server for them itself, so it can know of one that this device does
 * not: a press on it opens the app, perhaps for the first time in this browser, or with a logbook from last
 * week. *Dive not found* would be said of a dive that is only on its way. So `done` takes a cycle that went all
 * the way since the app opened, and not only a download that ended once.
 *
 * `done` for a guest, whose logbook is here and nowhere else. `signedOut` for a logbook that is somebody's while
 * nobody is signed in: the session ended by itself, and nothing is asked for until its diver is back. The library
 * says that there is nobody also when a session that has run out could not be renewed for want of a connection. It
 * is kept then and tried again, and the engine tells the two apart: its cycle has failed.
 */
export function useLogbookDownload(): CatalogueDownload | 'signedOut' {
  const didFail = useSyncExternalStore(subscribe, lastFailed, lastFailed);
  const didSync = useSyncExternalStore(subscribe, sinceOpened, sinceOpened);
  const { session, resolved } = useAuthSession();
  const owner = useLogbookOwner();
  const finished = useLogbookDownloaded();
  if (!cloud.configured) return 'done';
  if (finished === undefined || !resolved) return 'unread';
  if (session === null) return owner === null ? 'done' : didFail ? 'failed' : 'signedOut';
  if (finished && didSync) return 'done';
  return didFail ? 'failed' : 'running';
}
