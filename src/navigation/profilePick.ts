import { router } from 'expo-router';

import { newId } from '../domain/ids';
import type { ImportedDive } from '../domain/import/types';
import { addProfileHref } from './editDiveLink';

/**
 * Handing a read dive-computer file to the *Add profile* page (issue #25). The dive page reads
 * the picked file, then pushes the page; a route's params are strings in a URL, so the parsed
 * file goes through a registry here and only a token travels in the link.
 *
 * Module state on purpose, and an unknown token must not throw — the same reasoning as
 * `placePick.ts`, which see. Here a JS reload under the open page loses the entry, and
 * `pendingProfile` then answers null so the page can step back instead of crashing. There is no
 * completion callback: the page reads the entry, and forgets it when it closes.
 */

/** A file read and matched to a dive, waiting for the diver to confirm what it adds. */
export interface PendingProfile {
  diveId: string;
  source: string;
  label: string;
  fileName: string;
  imported: ImportedDive;
  same: boolean;
}

const pending = new Map<string, PendingProfile>();

/** Registers the file under a fresh token and pushes the *Add profile* page for its dive. */
export function openAddProfile(entry: PendingProfile): void {
  const token = newId();
  pending.set(token, entry);
  router.push(addProfileHref(entry.diveId, token));
}

/** The file behind a token, or null when it was forgotten or lost to a reload. */
export function pendingProfile(token: string): PendingProfile | null {
  return pending.get(token) ?? null;
}

/** Drops the entry once the page is done with it. */
export function forgetProfile(token: string): void {
  pending.delete(token);
}
