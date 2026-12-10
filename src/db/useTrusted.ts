import { db } from './client';
import { readTrusted, trustedQuery } from './settings';
import { useLiveQuery } from './useLiveQuery';
import { useSuspended } from './useSuspended';

/**
 * Whether the server counts this diver as trusted (#54), live: a place a trusted diver adds
 * goes public on sync, any other is checked first. False until the first answer arrives, which
 * is the cautious thing to say (`readTrusted`). Its own hook for the reason `useUnitSystem` is.
 *
 * **False while suspended** (#57): a suspended diver's share goes nowhere public, trusted or not, so
 * the screens that read this never promise it.
 */
export function useTrusted(): boolean {
  const rows = useLiveQuery(trustedQuery(db));
  const suspended = useSuspended();
  return readTrusted(rows.data) && !suspended;
}
