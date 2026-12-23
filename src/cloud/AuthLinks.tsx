import * as Linking from 'expo-linking';
import { router } from 'expo-router';
import { useEffect, useRef } from 'react';

import { logbookChanged } from '../db/importNotice';
import { linkUsedHere } from '../platform/linkTab';
import { completeAuthLink, isAuthLink } from './auth';
import { endSignInNews, setAuthLinkState } from './authLinkState';
import { linkPage } from './linkPage';
import { localLogbook } from './localLogbook';
import { dismissSignInNotice } from './signInNotice';
import { cloud } from './supabase';
import { useAuthSession } from './useAuthSession';

/**
 * **Where the links in the confirmation and reset mails land** (2026-11-14). Both mails send the
 * diver back to `ponor://` (`CONFIRMATION_REDIRECT`, cloud/auth.ts); before this, the app opened
 * and nothing happened — the address was confirmed on the server and the diver had to find the
 * account screen and type everything again, and a reset mail had no way back in at all.
 *
 * **In a browser the mails come back to the page's own address** (`authRedirect.web.ts`, #26), and
 * the same reading serves: the link the page was opened with is the page's address, code and all,
 * and the move to the account screen takes the code out of the address bar. The router writes it back
 * when the tabs first mount, so after a reload it is what this tab has already used that tells
 * (`platform/linkTab.web.ts`). A link that opened a second tab, while another holds the logbook, is
 * used by that tab without this component (`components/OpenElsewhere.tsx`, #173). If the logbook comes
 * to it later, this mounts there with nothing left to use, and only takes the diver to the account
 * screen.
 *
 * Mounted once at the root (app/_layout.tsx), beside `SyncTriggers`, and draws nothing. It reads
 * the link the app was opened with and every link that arrives while it runs, ignores all but
 * the mail links (`isAuthLink`), takes the diver to the account screen, and leaves the outcome
 * in `authLinkState` for that screen to say, until the session it made ends. Each link is used once: a code is good once, and a
 * platform may deliver the launch link twice.
 *
 * §1's rule holds — with no backend configured it listens for nothing.
 */
export function AuthLinks() {
  // Only once the session has been read: until then nobody signed in means nobody knows yet.
  const { session, resolved } = useAuthSession();
  const signedOut = resolved && session === null;
  useEffect(() => {
    if (!signedOut) return;
    endSignInNews();
    // And what the form's sign-in left on the Dives list (#152): it was about this session.
    dismissSignInNotice();
    // Not what an import or an export left there (#163, #216): that is about this phone's logbook. A sign-out
    // erases it, and the erase says so itself (`eraseLocalLogbook`, cloud/claim.ts). A session that ends by
    // itself, its account deleted from another device say, leaves the logbook here, and the diver is still
    // owed the answer (review of PR #217).
  }, [signedOut]);
  // **Another account's session can take this one's place with nobody signed out between** (review of PR
  // #195): a mail's link is exchanged over a live session, which replaces it. What the last sign-in left on
  // the Dives list was about the first account, so it goes then too, and so does what an import or an export
  // left there (#163, #216): the logbook it was about was that account's. A sign-in from nobody keeps both: that is the
  // sign-in the one is about, and a guest's imported dives go into the account it makes (§7.4) — unless
  // it removed a logbook kept for another account (#115), whose erase takes those two notices itself
  // (`eraseLocalLogbook`, cloud/claim.ts). A renewed session is the same account's.
  const account = resolved ? (session?.user.id ?? null) : undefined;
  const lastAccount = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (account === undefined) return;
    const was = lastAccount.current;
    lastAccount.current = account;
    if (typeof was === 'string' && account !== null && account !== was) {
      dismissSignInNotice();
      logbookChanged();
    }
  }, [account]);

  useEffect(() => {
    if (!cloud.configured) return undefined;
    const client = cloud.client;
    const used = new Set<string>();
    let live = true;

    const take = (url: string | null) => {
      if (url === null || !isAuthLink(url) || used.has(url) || linkUsedHere(url)) return;
      used.add(url);
      setAuthLinkState({ kind: 'working' });
      router.navigate('/account');
      void completeAuthLink(client, url, localLogbook).then((outcome) => {
        if (!live) return;
        if (outcome.kind === 'notAuthLink') setAuthLinkState({ kind: 'idle' });
        else if (outcome.kind === 'refused') {
          // The sentence is the screen's to make (#115): the state keeps what it is about.
          const { previous, pending, email, recovery } = outcome;
          setAuthLinkState({ kind: 'refused', previous, pending, email, recovery });
        } else setAuthLinkState(outcome);
      });
    };

    void Linking.getInitialURL().then((url) => {
      if (!linkPage().showing) take(url);
      else if (live) router.navigate('/account');
    });
    const subscription = Linking.addEventListener('url', ({ url }) => take(url));
    return () => {
      live = false;
      subscription.remove();
    };
  }, []);

  return null;
}
