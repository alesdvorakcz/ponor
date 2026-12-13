import type { SupabaseClient } from '@supabase/supabase-js';
import * as Linking from 'expo-linking';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';

import { isAuthLink, openAuthLink } from '../cloud/auth';
import { setAuthLinkState, useAuthLinkState } from '../cloud/authLinkState';
import { setLinkPage } from '../cloud/linkPage';
import { cloud } from '../cloud/supabase';
import { useAuthSession } from '../cloud/useAuthSession';
import { useNewPassword } from '../cloud/useNewPassword';
import { t } from '../i18n';
import { dropLinkFromAddress, onTurnedAway } from '../platform/linkTab';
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
 * account away (#115) it says so, and this page passes that on.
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
  const { session } = useAuthSession();
  const newPassword = useNewPassword(session?.user.id ?? null);
  /** The link nobody has answered about yet, to try again. */
  const [unanswered, setUnanswered] = useState<string | null>(null);
  const [turnedAway, setTurnedAway] = useState(false);
  const [typing, setTyping] = useState(false);
  // Whether this tab has used a link: only its own sign-in can be turned away in front of the diver.
  const used = useRef(false);
  const away = useRef(false);

  const use = useCallback(async (by: SupabaseClient, url: string) => {
    used.current = true;
    setUnanswered(null);
    setAuthLinkState({ kind: 'working' });
    const opened = await openAuthLink(by, url);
    if (opened.kind === 'failed' && !opened.used) {
      setUnanswered(url);
      setAuthLinkState({ kind: 'idle' });
      return;
    }
    dropLinkFromAddress();
    if (away.current || opened.kind === 'notAuthLink') setAuthLinkState({ kind: 'idle' });
    else if (opened.kind === 'failed') setAuthLinkState({ kind: 'failed', message: opened.message });
    else setAuthLinkState({ kind: opened.recovery ? 'recovery' : 'signedIn', adopted: 0, replaced: null });
  }, []);

  useEffect(() => {
    if (client === null) return undefined;
    let live = true;
    void Linking.getInitialURL().then((url) => {
      if (live && url !== null && isAuthLink(url)) void use(client, url);
    });
    const stopListening = onTurnedAway(() => {
      if (!used.current) return;
      away.current = true;
      setTurnedAway(true);
      setAuthLinkState({ kind: 'idle' });
    });
    return () => {
      live = false;
      stopListening();
    };
  }, [client, use]);

  const signedIn = session !== null;
  const asking = !turnedAway && link.kind !== 'working' && newPassword === 'ask';
  const result =
    turnedAway || link.kind === 'working' || link.kind === 'failed' || asking || newPassword === 'changed' || (signedIn && link.kind === 'signedIn');
  const holding = !turnedAway && (link.kind === 'working' || (asking && typing));
  useEffect(() => setLinkPage({ showing: result, holding }), [result, holding]);

  const email = session?.user.email;
  if (turnedAway) return <MailLinkPage scheme={scheme} title={t('linkPage.turnedAway')} sub={t('linkPage.turnedAwaySub')} />;
  if (link.kind === 'working') return <MailLinkPage scheme={scheme} title={t('account.heading')} sub={t('account.signingIn')} />;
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
  if (link.kind === 'failed') return <MailLinkPage scheme={scheme} title={t('linkPage.failed')} sub={link.message} elsewhere />;
  if (asking && client !== null) {
    return (
      <NewPasswordForm
        scheme={scheme}
        client={client}
        email={email}
        back={<View style={styles.formBack} />}
        onSaved={() => setAuthLinkState({ kind: 'passwordChanged' })}
        onHolding={setTyping}
      />
    );
  }
  if (newPassword === 'changed') {
    return <MailLinkPage scheme={scheme} title={t('linkPage.passwordChanged')} sub={t('linkPage.signedIn')} email={email} elsewhere />;
  }
  if (signedIn && link.kind === 'signedIn') {
    return <MailLinkPage scheme={scheme} title={t('linkPage.confirmed')} sub={t('linkPage.signedIn')} email={email} elsewhere />;
  }
  return (
    <View style={[styles.centerFill, { backgroundColor: themeFor(scheme).bg }]}>
      <Text style={styles.messageText}>{t('unreadable.openElsewhere')}</Text>
    </View>
  );
}
