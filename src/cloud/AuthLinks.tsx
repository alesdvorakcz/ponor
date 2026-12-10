import * as Linking from 'expo-linking';
import { router } from 'expo-router';
import { useEffect } from 'react';

import { onLinkFromOtherTab } from '../platform/tabLinks';
import { completeAuthLink, isAuthLink } from './auth';
import { setAuthLinkState } from './authLinkState';
import { localLogbook } from './localLogbook';
import { cloud } from './supabase';

/**
 * **Where the links in the confirmation and reset mails land** (2026-11-14). Both mails send the
 * diver back to `ponor://` (`CONFIRMATION_REDIRECT`, cloud/auth.ts); before this, the app opened
 * and nothing happened — the address was confirmed on the server and the diver had to find the
 * account screen and type everything again, and a reset mail had no way back in at all.
 *
 * **In a browser the mails come back to the page's own address** (`authRedirect.web.ts`, #26), and
 * the same reading serves: the link the page was opened with is the page's address, code and all,
 * and the move to the account screen takes the code out of the address bar, so a reload does not
 * spend it twice. A link that opened a second tab, while this one holds the logbook, is handed
 * over here instead (`platform/tabLinks.web.ts`).
 *
 * Mounted once at the root (app/_layout.tsx), beside `SyncTriggers`, and draws nothing. It reads
 * the link the app was opened with and every link that arrives while it runs, ignores all but
 * the mail links (`isAuthLink`), takes the diver to the account screen, and leaves the outcome
 * in `authLinkState` for that screen to say. Each link is used once: a code is good once, and a
 * platform may deliver the launch link twice.
 *
 * §1's rule holds — with no backend configured it listens for nothing.
 */
export function AuthLinks() {
  useEffect(() => {
    if (!cloud.configured) return undefined;
    const client = cloud.client;
    const used = new Set<string>();
    let live = true;

    const take = (url: string | null) => {
      if (url === null || !isAuthLink(url) || used.has(url)) return;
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

    void Linking.getInitialURL().then(take);
    const subscription = Linking.addEventListener('url', ({ url }) => take(url));
    // A browser's second tab, opened by a mail link while this tab holds the logbook, hands the
    // link here (`components/OpenElsewhere.tsx`, `platform/tabLinks.web.ts`). Never on a phone.
    const stopTabLinks = onLinkFromOtherTab(take);
    return () => {
      live = false;
      subscription.remove();
      stopTabLinks();
    };
  }, []);

  return null;
}
