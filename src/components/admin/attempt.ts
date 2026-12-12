import type { SupabaseClient } from '@supabase/supabase-js';

import { refusalOf, type AdminRefusal } from '../../cloud/admin';
import type { AdminAct } from '../../hooks/useAdminAct';

/** What an act came to: it went through, it was refused (and why), or the press was ignored (another act was running). */
export type Attempt = { kind: 'done' } | { kind: 'refused'; refusal: AdminRefusal } | { kind: 'ignored' };

/**
 * **Runs one act and says why it failed.** `useAdminAct.run` answers `true` or `false` and keeps the
 * reason in state, which a handler cannot read until the next render; a pane that must refetch and
 * word a `changed` refusal needs the reason now. The act runs through `run`, so the one-at-a-time
 * guard and the gate's notice of a session that ended are the hook's, unchanged. `value` carries what
 * the call returned (a merge's count of earlier merges); `name` is the act's name for `running`.
 */
export async function attempt<T = void>(
  act: AdminAct,
  call: (client: SupabaseClient) => Promise<T>,
  name?: string,
): Promise<Attempt & { value?: T }> {
  const held: { refusal: AdminRefusal | null; value?: T } = { refusal: null };
  const ok = await act.run(async (client) => {
    try {
      held.value = await call(client);
    } catch (error) {
      held.refusal = refusalOf(error);
      throw error;
    }
  }, name);
  if (ok) return { kind: 'done', value: held.value };
  return held.refusal === null ? { kind: 'ignored' } : { kind: 'refused', refusal: held.refusal };
}
