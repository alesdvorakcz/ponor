import type { SupabaseClient } from '@supabase/supabase-js';
import { useCallback, useContext, useEffect, useRef, useState } from 'react';

import { refusalOf, type AdminRefusal } from '../cloud/admin';
import { cloud } from '../cloud/supabase';
import { AdminGateContext, endsTheSession } from './adminGate';

export interface AdminQuery<T> {
  state: 'loading' | 'ready' | 'failed';
  data: T | null;
  refusal: AdminRefusal | null;
  reload(): void;
}

/**
 * **One read of the admin area, fetched on open and again on `reload()`** — no cache between
 * visits (spec, *Files*). `load` is called with the signed-in client whenever `deps` change; the
 * answer of a call that has been overtaken (new deps, a reload, unmount) is dropped, so a slow
 * old answer can never overwrite a newer one.
 *
 * A reload keeps the data it has while it loads (the list does not flash empty after an act); new
 * `deps` clear it, because that data was about something else. A failure keeps the refusal, and a
 * `notAdmin` / `signedOut` one also tells the gate (`adminGate.ts`).
 */
export function useAdminQuery<T>(load: (client: SupabaseClient) => Promise<T>, deps: readonly unknown[]): AdminQuery<T> {
  const gate = useContext(AdminGateContext);
  const gateRef = useRef(gate);
  const loadRef = useRef(load);
  // The latest of both, kept before the effect below runs (effects run in order).
  useEffect(() => {
    gateRef.current = gate;
    loadRef.current = load;
  });
  const [result, setResult] = useState<Omit<AdminQuery<T>, 'reload'>>({ state: 'loading', data: null, refusal: null });
  const [round, setRound] = useState(0);
  const keepData = useRef(false);

  useEffect(() => {
    let current = true;
    const keep = keepData.current;
    keepData.current = false;
    setResult((before) => ({ state: 'loading', data: keep ? before.data : null, refusal: null }));
    const settle = (refusal: AdminRefusal) => {
      if (!current) return;
      setResult((before) => ({ state: 'failed', data: keep ? before.data : null, refusal }));
      if (endsTheSession(refusal)) gateRef.current(refusal);
    };
    if (!cloud.configured) {
      settle('unreachable');
      return () => {
        current = false;
      };
    }
    loadRef
      .current(cloud.client)
      .then((data) => {
        if (current) setResult({ state: 'ready', data, refusal: null });
      })
      .catch((error: unknown) => settle(refusalOf(error)));
    return () => {
      current = false;
    };
    // `deps` is the caller's list, by contract.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [round, ...deps]);

  const reload = useCallback(() => {
    keepData.current = true;
    setRound((n) => n + 1);
  }, []);

  return { ...result, reload };
}
