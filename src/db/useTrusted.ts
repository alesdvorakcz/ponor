import { db } from './client';
import { readTrusted, trustedQuery } from './settings';
import { useLiveQuery } from './useLiveQuery';

/**
 * Whether the server counts this diver as trusted (#54), live: a place a trusted diver adds
 * goes public on sync, any other is checked first. False until the first answer arrives, which
 * is the cautious thing to say (`readTrusted`). Its own hook for the reason `useUnitSystem` is.
 */
export function useTrusted(): boolean {
  const rows = useLiveQuery(trustedQuery(db));
  return readTrusted(rows.data);
}
