import type { SupabaseClient } from '@supabase/supabase-js';
import { useCallback, useContext, useEffect, useRef, useState } from 'react';

import { AdminCallError, refusalOf, type AdminRefusal } from '../cloud/admin';
import { cloud } from '../cloud/supabase';
import { AdminGateContext, endsTheSession } from './adminGate';

export interface AdminAct {
  /** Runs one act. Resolves `true` when it went through, `false` when it was refused or another act was running. */
  run(act: (client: SupabaseClient) => Promise<unknown>): Promise<boolean>;
  busy: boolean;
  /** Why the last act was refused; cleared when the next one starts. */
  refusal: AdminRefusal | null;
}

/**
 * **One act at a time** (Review Focus 2): the guard is a ref, set before anything renders, so a
 * double press that lands before the first press has repainted still makes exactly one call — a
 * `disabled` flag would only be read by the second press after a render. A `notAdmin` /
 * `signedOut` refusal also tells the gate (`adminGate.ts`).
 */
export function useAdminAct(): AdminAct {
  const gate = useContext(AdminGateContext);
  const gateRef = useRef(gate);
  useEffect(() => {
    gateRef.current = gate;
  });
  const running = useRef(false);
  const mounted = useRef(true);
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<AdminRefusal | null>(null);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const run = useCallback(async (act: (client: SupabaseClient) => Promise<unknown>): Promise<boolean> => {
    if (running.current) return false;
    running.current = true;
    setBusy(true);
    setRefusal(null);
    try {
      if (!cloud.configured) throw new Error('no backend');
      await act(cloud.client);
      return true;
    } catch (error) {
      const why = error instanceof AdminCallError ? error.refusal : refusalOf(error);
      if (mounted.current) setRefusal(why);
      if (endsTheSession(why)) gateRef.current(why);
      return false;
    } finally {
      running.current = false;
      if (mounted.current) setBusy(false);
    }
  }, []);

  return { run, busy, refusal };
}
