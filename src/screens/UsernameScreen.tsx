import { useNavigation } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Text, View, useColorScheme } from 'react-native';
import { ActionButton } from '../components/ActionButton';
import { FieldNote } from '../components/FieldNote';
import { FormPage } from '../components/FormPage';
import { WalkField } from '../components/WalkField';
import { accountClient } from '../cloud/accountClient';
import { keepTakenUsername, saveUsername } from '../cloud/profileNames';
import { cloud } from '../cloud/supabase';
import { useAuthSession } from '../cloud/useAuthSession';
import { db } from '../db/client';
import { useProfileNames } from '../db/useProfileNames';
import { useSuspended } from '../db/useSuspended';
import { SUPPORT_EMAIL } from '../domain/support';
import { typeUsername, USERNAME_MAX, usernameProblem } from '../domain/username';
import { useDiscardGuard } from '../hooks/useDiscardGuard';
import { t, useT } from '../i18n';
import { backToAccountData } from '../navigation/leaveScreen';
import { resolveScheme } from '../theme/resolve';
import { useStyles } from '../theme/useStyles';
import { BackControl } from './NameScreen';

/**
 * **The username every account has** (#147, DESIGN.md §0.6), opened from its row on *Account & data*.
 * One field and *Save username*. Capitals become small and accents fall off as the diver types, so
 * nobody is told off for either; the rest of the shape is checked here before anything is sent, and
 * whether the username is taken only the server knows, so saving needs a connection (§1's one bend,
 * as *Start over* since #194) and the button turns while it asks. A suspended diver reads what is set,
 * the share sheet's sentence, and no *Save*; so does a guest who reached the page by its address.
 *
 * **Leaving while the server is asked is allowed, and nothing is asked about it** (found in the PR's
 * review): the username is on its way and cannot be taken back, so *Your username will stay as it was*
 * would be untrue. The answer is kept wherever the diver is by then, and moves nobody: only this page, on
 * top, goes back by itself.
 */
export default function UsernameScreen() {
  useT();
  const scheme = resolveScheme(useColorScheme());
  const styles = useStyles(scheme);
  const here = useProfileNames();
  const suspended = useSuspended();
  const { session, resolved } = useAuthSession();
  // A guest only once the session read has answered: each opening of the page starts without one (M1f).
  const readOnly = suspended || (resolved && session === null);
  const [typed, setTyped] = useState<string | undefined>(undefined);
  const value = typed ?? here.username ?? '';
  const [note, setNote] = useState<string | undefined>(undefined);
  const [running, setRunning] = useState(false);
  const runningRef = useRef(false);
  const navigation = useNavigation();
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const leaveFreely = useDiscardGuard({
    dirty: !readOnly && !running && typed !== undefined && typed !== (here.username ?? ''),
    subject: 'username',
    editing: true,
  });

  const leave = () => {
    leaveFreely();
    backToAccountData();
  };

  const save = async () => {
    if (runningRef.current || readOnly) return;
    if (value === here.username) {
      leave();
      return;
    }
    const problem = usernameProblem(value);
    if (problem !== null) {
      setNote(t(`names.${problem}`));
      return;
    }
    if (session === null || !cloud.configured) {
      setNote(t('auth.serverUnreachable'));
      return;
    }
    runningRef.current = true;
    setRunning(true);
    setNote(undefined);
    try {
      const accountId = session.user.id;
      const answer = await saveUsername(accountClient(cloud.client, accountId), value);
      if (answer.kind === 'ok') {
        // The account has it whatever the phone does: one it could not write comes with the next sync.
        await keepTakenUsername(db, accountId, answer.username).catch(() => {});
        if (alive.current && navigation.isFocused()) leave();
      } else if (answer.kind === 'unreachable') {
        setNote(t('auth.serverUnreachable'));
      } else if (answer.kind === 'suspended') {
        setNote(t('newPlace.sharing.suspended', { address: SUPPORT_EMAIL }));
      } else {
        setNote(t(`names.${answer.kind}`));
      }
    } finally {
      runningRef.current = false;
      setRunning(false);
    }
  };

  return (
    <FormPage
      scheme={scheme}
      top={<BackControl styles={styles} suspended={readOnly} />}
      scrollStyle={styles.formScroll}
      contentStyle={styles.formScrollContent}
      footer={
        readOnly ? undefined : (
          <ActionButton kind="primary" label={t('names.saveUsername')} onPress={() => void save()} running={running} busy={running} />
        )
      }
    >
      <Text style={styles.certificationHeading}>{t('names.username')}</Text>
      <WalkField
        name="username"
        label={t('names.username')}
        value={value}
        onChange={(text) => {
          setTyped(typeUsername(text));
          setNote(undefined);
        }}
        scheme={scheme}
        mono
        maxLength={USERNAME_MAX}
        autoCapitalize="none"
        autoCorrect={false}
        spellCheck={false}
        textContentType="none"
        autoComplete="off"
        returnKeyType="go"
        onSubmitEditing={() => void save()}
        editable={!readOnly && !running}
      />
      <FieldNote message={note} scheme={scheme} />
      <View style={styles.settingsCaption}>
        <Text style={styles.settingsCaptionText}>
          {suspended ? t('newPlace.sharing.suspended', { address: SUPPORT_EMAIL }) : t('names.usernameCaption')}
        </Text>
      </View>
    </FormPage>
  );
}
