import type { Session, SupabaseClient } from '@supabase/supabase-js';
import * as Linking from 'expo-linking';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';

import { isAuthLink, openAuthLink } from '../cloud/auth';
import { authLinkState, passwordSaved, setAuthLinkState, useAuthLinkState } from '../cloud/authLinkState';
import { setLinkPage } from '../cloud/linkPage';
import { cloud } from '../cloud/supabase';
import { useAuthSession } from '../cloud/useAuthSession';
import { useNewPassword } from '../cloud/useNewPassword';
import { t } from '../i18n';
import { dropLinkFromAddress, linkUsedHere, onLookedAt, turnedAwaySince, useTurnedAwayAt } from '../platform/linkTab';
import { forgetNewPassword } from '../platform/newPasswordOwed';
import { makeStyles } from '../theme/styles';
import { type ColorScheme } from '../theme/tokens';
import { themeFor } from '../theme/resolve';
import { MailLinkPage } from './MailLinkPage';
import { NewPasswordForm } from './NewPasswordForm';

/**
 * **What a second browser tab shows while another holds the logbook** (#26, `db/client.web.ts`).
 * Opened plainly, one sentence: where the logbook is, and that it opens here when that tab closes.
 *
 * **Opened by a mail's link, it does what the link is for** (#173). The link signs in right here,
 * which needs no logbook, and the page says so, or asks for the new password, in the account screen's
 * own words and look (`MailLinkPage`, `NewPasswordForm`). Until #173 the link was handed to the tab
 * with the logbook, which used it out of sight, and which an iPhone puts to sleep, so there nobody
 * used it. Now that tab only learns that somebody has signed in, as it would from any other tab, and
 * claims its logbook for the account at its next cycle (`cloud/syncEngine.ts`). If it turns the
 * account away (#115) it leaves word, and this page passes that on.
 *
 * **Everything said here is about the account the link signed in.** The other tab can sign out, or
 * sign somebody else in, while this page stands; then it is the plain sentence again, and nothing of
 * the first account is left for the second, its form for a new password least of all.
 *
 * A link is used once and its result is always on screen: the address loses the link when the server
 * has answered, and keeps it when there was no answer, for *Try again* and for the app, should the
 * logbook come to this tab first. When it does come, the app opens on the account screen, and waits
 * while a password is being typed (`cloud/linkPage.ts`).
 *
 * The words are the browser's language, since the app's own setting is in the logbook. Never on a
 * phone, which runs one copy of the app.
 */
export function OpenElsewhere({ scheme }: { scheme: ColorScheme }) {
  const styles = makeStyles(scheme);
  const client = cloud.configured ? cloud.client : null;
  const link = useAuthLinkState();
  const { session: heard } = useAuthSession();
  // A session this tab still holds and the browser's store no longer does: whatever ended it was said
  // while the tab slept.
  const [ended, setEnded] = useState<Session | null>(null);
  const session = heard === ended ? null : heard;
  const newPassword = useNewPassword(session?.user.id ?? null);
  /** Whose the link turned out to be, and when it was used. */
  const [account, setAccount] = useState<{ id: string; since: number } | null>(null);
  const turnedAwayAt = useTurnedAwayAt(account?.id ?? null);
  const turnedAway = account !== null && turnedAwayAt >= account.since;
  /** The link nobody has answered about yet, to try again. */
  const [unanswered, setUnanswered] = useState<string | null>(null);
  const [typing, setTyping] = useState(false);

  const use = useCallback(async (by: SupabaseClient, url: string) => {
    const since = Date.now();
    setUnanswered(null);
    setAuthLinkState({ kind: 'working' });
    const opened = await openAuthLink(by, url);
    if (opened.kind === 'failed' && !opened.used) {
      setUnanswered(url);
      setAuthLinkState({ kind: 'idle' });
      return;
    }
    dropLinkFromAddress();
    if (opened.kind === 'opened') {
      // The tab with the logbook may have turned the account away before this one had its answer, and
      // settled what the link asks for before it was asked. Here and not when the diver looks: by then
      // the record may be a newer link's.
      if (turnedAwaySince(opened.session.user.id, since)) forgetNewPassword(opened.session.user.id);
      setAccount({ id: opened.session.user.id, since });
      setAuthLinkState({ kind: opened.recovery ? 'recovery' : 'signedIn', adopted: 0, replaced: null });
    } else setAuthLinkState(opened.kind === 'failed' ? { kind: 'failed', message: opened.message, confirmed: opened.confirmed } : { kind: 'idle' });
  }, []);

  useEffect(() => {
    if (client === null) return undefined;
    let live = true;
    void Linking.getInitialURL().then((url) => {
      if (live && url !== null && isAuthLink(url) && !linkUsedHere(url)) void use(client, url);
    });
    return () => {
      live = false;
    };
  }, [client, use]);

  useEffect(() => {
    if (client === null || heard === null) return undefined;
    return onLookedAt(() => {
      // An error is a session that could not be renewed, as with no signal, and not one that ended.
      void client.auth.getSession().then(({ data, error }) => {
        if (data.session === null && error === null) setEnded(heard);
      });
    });
  }, [client, heard]);

  // The sign-in did not hold, so nothing of it may wait for whoever signs in next.
  useEffect(() => {
    if (turnedAway) setAuthLinkState({ kind: 'idle' });
  }, [turnedAway]);

  // The link's word reaches this page a render before the session and the account do (a store's update
  // is drawn at once, a state's when React gets to it), and until they are here it is still working.
  const arriving = account === null && (link.kind === 'signedIn' || link.kind === 'recovery');
  const working = !turnedAway && (link.kind === 'working' || arriving);
  const asking = !turnedAway && !working && newPassword === 'ask';
  const confirmed = link.kind === 'signedIn' && session !== null && session.user.id === account?.id;
  const showing = turnedAway || working || asking || link.kind === 'failed' || newPassword === 'changed' || confirmed;
  const holding = working || (asking && typing);
  // When the app opens here it repeats what this page said last, and only that.
  const said = useRef(showing);
  useEffect(() => {
    said.current = showing;
    setLinkPage({ showing, holding });
  }, [showing, holding]);
  useEffect(
    () => () => {
      if (!said.current) setAuthLinkState({ kind: 'idle' });
    },
    [],
  );

  const email = session?.user.email;
  if (turnedAway) return <MailLinkPage scheme={scheme} title={t('linkPage.turnedAway')} sub={t('linkPage.turnedAwaySub')} />;
  if (working) return <MailLinkPage scheme={scheme} title={t('account.heading')} sub={t('account.signingIn')} />;
  if (unanswered !== null && client !== null) {
    return (
      <MailLinkPage
        scheme={scheme}
        title={t('linkPage.unreachable')}
        sub={t('linkPage.unreachableSub')}
        onAgain={() => void use(client, unanswered)}
      />
    );
  }
  if (asking && client !== null && session !== null) {
    return (
      <NewPasswordForm
        scheme={scheme}
        client={client}
        userId={session.user.id}
        email={email}
        back={<View style={styles.formBack} />}
        onSaved={() => setAuthLinkState(passwordSaved(authLinkState()))}
        onHolding={setTyping}
      />
    );
  }
  if (link.kind === 'failed') {
    // A late confirmation does not say whose address it was, so it names nobody, signed in or not.
    const late = link.confirmed === true;
    const usedUp = !late && session !== null;
    return (
      <MailLinkPage
        scheme={scheme}
        title={t(late ? 'linkPage.confirmed' : 'linkPage.failed')}
        sub={usedUp ? t('linkPage.usedSignedIn') : link.message}
        email={usedUp ? email : undefined}
        elsewhere
      />
    );
  }
  if (newPassword === 'changed') {
    return <MailLinkPage scheme={scheme} title={t('linkPage.passwordChanged')} sub={t('linkPage.signedIn')} email={email} elsewhere />;
  }
  if (confirmed) {
    return <MailLinkPage scheme={scheme} title={t('linkPage.confirmed')} sub={t('linkPage.signedIn')} email={email} elsewhere />;
  }
  return (
    <View style={[styles.centerFill, { backgroundColor: themeFor(scheme).bg }]}>
      <Text style={styles.messageText}>{t('unreadable.openElsewhere')}</Text>
    </View>
  );
}
