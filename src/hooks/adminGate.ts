import { createContext } from 'react';

import type { AdminRefusal } from '../cloud/admin';

/**
 * **How a refusal deep in the admin area reaches the gate** (#56, Review Focus 1). `AdminScreen`
 * provides a handler; `useAdminQuery` and `useAdminAct` call it when the server answers
 * `notAdmin` or `signedOut`, so the session ending or changing under an open area shows the
 * gate's page and never a stale pane. Outside the screen (a test of one hook) it does nothing.
 */
export const AdminGateContext = createContext<(refusal: AdminRefusal) => void>(() => {});

/** The two answers that mean *this session may not be here any more*. */
export function endsTheSession(refusal: AdminRefusal): boolean {
  return refusal === 'notAdmin' || refusal === 'signedOut';
}
