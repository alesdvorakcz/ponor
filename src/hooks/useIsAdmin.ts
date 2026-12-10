import { useEffect, useState } from 'react';

import { isAdmin } from '../cloud/admin';
import { cloud } from '../cloud/supabase';
import { useAuthSession } from '../cloud/useAuthSession';
import { ADMIN_AREA } from '../platform/adminArea';

/**
 * **Whether this signed-in session is the admin**, asked once per session and only where there
 * is an admin area (the web) and a backend. Any failure — not signed in, not the admin, a server
 * that cannot be reached or has not got the function yet — is `false`: Settings then simply shows
 * nothing, and the area's own gate says the rest if the admin opens it by address.
 */
export function useIsAdmin(): boolean {
  const { session } = useAuthSession();
  const userId = session?.user.id ?? null;
  const [admin, setAdmin] = useState<{ userId: string; is: boolean } | null>(null);

  useEffect(() => {
    if (!ADMIN_AREA || !cloud.configured || userId === null) return;
    let current = true;
    isAdmin(cloud.client).then(
      (is) => {
        if (current) setAdmin({ userId, is });
      },
      () => {
        if (current) setAdmin({ userId, is: false });
      },
    );
    return () => {
      current = false;
    };
  }, [userId]);

  return ADMIN_AREA && userId !== null && admin?.userId === userId && admin.is;
}
