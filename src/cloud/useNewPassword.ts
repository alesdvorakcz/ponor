import { useNewPasswordOwed } from '../platform/newPasswordOwed';
import { useAuthLinkState } from './authLinkState';

/** `ask`: the form for a new password is what the diver came for. `changed`: it has just been saved. */
export type NewPasswordStep = 'ask' | 'changed' | 'none';

/**
 * **Where a reset stands for the account signed in**, on the account screen and on the page a mail's
 * link opens beside it (#173).
 *
 * On a phone this copy of the app knows what its own link did (`authLinkState.ts`), and that is all
 * there is. **In a browser the record decides** (`platform/newPasswordOwed.web.ts`), not the link:
 * it names the account, ends with it, and is the same in every tab. What a tab's link once did has no
 * name on it, and would ask the next account to sign in for a new password of its own.
 */
export function useNewPassword(userId: string | null): NewPasswordStep {
  const link = useAuthLinkState();
  const owed = useNewPasswordOwed(userId);
  if (userId === null) return 'none';
  const own = link.kind === 'recovery' ? 'ask' : link.kind === 'passwordChanged' ? 'changed' : 'none';
  switch (owed) {
    case 'notKept':
      return own;
    case 'owed':
      return 'ask';
    case 'saved':
      return own === 'none' ? 'none' : 'changed';
    case 'none':
      return 'none';
  }
}
