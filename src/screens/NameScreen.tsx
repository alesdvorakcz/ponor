import { useRef, useState } from 'react';
import { Pressable, Text, View, useColorScheme } from 'react-native';
import { ActionButton } from '../components/ActionButton';
import { FieldNote } from '../components/FieldNote';
import { FormPage } from '../components/FormPage';
import { WalkField } from '../components/WalkField';
import { syncEngine } from '../cloud/syncEngine';
import { useAuthSession } from '../cloud/useAuthSession';
import { db } from '../db/client';
import { saveNameHere } from '../db/settings';
import { useProfileNames } from '../db/useProfileNames';
import { useSuspended } from '../db/useSuspended';
import { NAME_MAX, nameProblem, tidyName } from '../domain/displayName';
import { SUPPORT_EMAIL } from '../domain/support';
import { useDiscardGuard } from '../hooks/useDiscardGuard';
import { t, useT } from '../i18n';
import { backToAccountData } from '../navigation/leaveScreen';
import { pressedStyle } from '../theme/pressed';
import { resolveScheme } from '../theme/resolve';
import { type Styles } from '../theme/styles';
import { useStyles } from '../theme/useStyles';

/**
 * **The name a diver may give** (#147, DESIGN.md §0.6), opened from its row on *Account & data*. One
 * field and *Save name*. Optional, and anyone may have any, so nothing here asks the server: the name is
 * kept on the phone at once and goes with the next sync (`sendQueuedName`), offline like the logbook. An
 * empty field clears it. A suspended diver reads what is set, the share sheet's sentence, and no *Save*:
 * nothing they write would reach anyone. Nor does a guest who reached the page by its address (found in
 * the PR's review): a name belongs to an account, and one saved here would go to whoever signs in next.
 */
export default function NameScreen() {
  useT();
  const scheme = resolveScheme(useColorScheme());
  const styles = useStyles(scheme);
  const here = useProfileNames();
  const suspended = useSuspended();
  const { session, resolved } = useAuthSession();
  // Nothing to save to: suspended, or nobody signed in — known only once the session read has answered,
  // since each opening of the page starts without a session (M1f).
  const readOnly = suspended || (resolved && session === null);
  // `undefined` until the diver types: the field shows the kept name, which a live read may bring a frame late.
  const [typed, setTyped] = useState<string | undefined>(undefined);
  const value = typed ?? here.name ?? '';
  const [note, setNote] = useState<string | undefined>(undefined);
  const busyRef = useRef(false);

  const leaveFreely = useDiscardGuard({
    dirty: !readOnly && typed !== undefined && tidyName(typed) !== (here.name ?? ''),
    subject: 'name',
    editing: true,
  });

  const save = async () => {
    if (busyRef.current || readOnly) return;
    const tidied = tidyName(value);
    if (nameProblem(tidied) !== null) {
      setNote(t('names.nameInvalid'));
      return;
    }
    busyRef.current = true;
    try {
      if (tidied !== (here.name ?? '')) {
        await saveNameHere(db, tidied === '' ? null : tidied);
        void syncEngine.request();
      }
      leaveFreely();
      backToAccountData();
    } catch {
      setNote(t('names.saveFailed'));
    } finally {
      busyRef.current = false;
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
          // Written to the phone: nothing to wait for, so no ring (#153).
          <ActionButton kind="primary" label={t('names.saveName')} onPress={() => void save()} running={false} />
        )
      }
    >
      <Text style={styles.certificationHeading}>{t('names.name')}</Text>
      <WalkField
        name="name"
        label={t('names.name')}
        value={value}
        onChange={(text) => {
          setTyped(text);
          setNote(undefined);
        }}
        scheme={scheme}
        maxLength={NAME_MAX}
        autoCapitalize="words"
        textContentType="none"
        autoComplete="off"
        returnKeyType="go"
        onSubmitEditing={() => void save()}
        editable={!readOnly}
      />
      <FieldNote message={note} scheme={scheme} />
      <View style={styles.settingsCaption}>
        <Text style={styles.settingsCaptionText}>
          {suspended ? t('newPlace.sharing.suspended', { address: SUPPORT_EMAIL }) : t('names.nameCaption')}
        </Text>
      </View>
    </FormPage>
  );
}

/** `‹ Cancel`, or `‹ Back` for a suspended diver, who has nothing to cancel. It writes nothing. */
export function BackControl({ styles, suspended }: { styles: Styles; suspended: boolean }) {
  return (
    <Pressable
      style={pressedStyle(styles, 'dim', styles.formBack)}
      onPress={backToAccountData}
      accessibilityRole="button"
      accessibilityLabel={t(suspended ? 'back.anyLabel' : 'back.cancelLabel')}
    >
      <Text style={styles.formBackLabel}>{t(suspended ? 'back.any' : 'back.cancel')}</Text>
    </Pressable>
  );
}
