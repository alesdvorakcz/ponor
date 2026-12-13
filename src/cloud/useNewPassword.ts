import { useNewPasswordOwed } from '../platform/newPasswordOwed';
import { useAuthLinkState } from './authLinkState';

/** `ask`: the form for a new password is what the diver came for. `changed`: it has just been saved. */
export type NewPasswordStep = 'ask' | 'changed' | 'none';

/**
 * **Where a reset stands for the account signed in**, on the account screen and on the page a mail's
 * link opens beside it (#173). This copy of the app knows what its own link did (`authLinkState.ts`),
 * which is all there is on a phone. A browser also remembers it across a reload and between tabs
 * (`platform/newPasswordOwed.web.ts`): a password saved in one tab is no longer asked for in another.
 */
export function useNewPassword(userId: string | null): NewPasswordStep {
  const link = useAuthLinkState();
  const owed = useNewPasswordOwed(userId);
  if (userId === null) return 'none';
  if (link.kind === 'passwordChanged') return 'changed';
  if (link.kind === 'recovery') return owed === 'saved' ? 'changed' : 'ask';
  return owed === 'owed' ? 'ask' : 'none';
}
