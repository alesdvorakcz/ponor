import { useSyncExternalStore } from 'react';

import { useCatalogueDownloaded } from '../db/useCatalogueDownloaded';
import { cloud } from './supabase';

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
const listeners = new Set<() => void>();

/** The sync engine's word (`SyncEngineDeps.onDownload`). */
export function noteDownload(didFail: boolean): void {
  if (failed === didFail) return;
  failed = didFail;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const lastFailed = () => failed;

export function useCatalogueDownload(): CatalogueDownload {
  const didFail = useSyncExternalStore(subscribe, lastFailed, lastFailed);
  const finished = useCatalogueDownloaded();
  if (!cloud.configured || finished === true) return 'done';
  if (finished === undefined) return 'unread';
  return didFail ? 'failed' : 'running';
}
