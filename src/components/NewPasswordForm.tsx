import type { SupabaseClient } from '@supabase/supabase-js';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { setNewPassword } from '../cloud/auth';
import { useKeyboardShown } from '../hooks/useKeyboardShown';
import { t } from '../i18n';
import { holdNewPassword, newPasswordSaved } from '../platform/newPasswordOwed';
import { pressedStyle } from '../theme/pressed';
import { liftedBottomInset, makeStyles, screenTopInset } from '../theme/styles';
import { type ColorScheme } from '../theme/tokens';
import { AccountHead, ReadRow } from './AccountParts';
import { ActLabel } from './ActLabel';
import { FieldNote } from './FieldNote';
import { FormField } from './FormField';

interface NewPasswordFormProps {
  scheme: ColorScheme;
  client: SupabaseClient;
  /** The account the password is for, its address shown over the row. */
  userId: string;
  email: string | undefined;
  /** What stands in the row over the mark: the way out, or the row's room alone. */
  back: ReactNode;
  onSaved: () => void;
  /** Told while leaving would lose something: a password typed and not saved, or on its way. */
  onHolding?: (holding: boolean) => void;
}

/**
 * **The last step of a reset** (2026-11-14): the link has signed the diver in, and what they came for
 * is a new password. One row, marked as a NEW password so the platform can suggest a strong one and
 * save it, with the footer's own action — the sign-in form's arrangement, keyboard and all.
 *
 * The account screen's state and, in a browser, the whole page a reset mail opens beside the tab with
 * the logbook (#173), so the diver meets one form wherever the link lands.
 */
export function NewPasswordForm({ scheme, client, userId, email, back, onSaved, onHolding }: NewPasswordFormProps) {
  const styles = makeStyles(scheme);
  const insets = useSafeAreaInsets();
  const keyboardShown = useKeyboardShown();
  // Cleared the moment it is saved, for the sign-in form's own reason (`password`, AccountScreen.tsx).
  const [password, setPassword] = useState('');
  const [note, setNote] = useState<string | null>(null);
  // The guard and how it is shown, as on the account screen: the ref turns a second tap away.
  const busyRef = useRef(false);
  const [busy, setBusy] = useState(false);

  const holding = busy || password !== '';
  useEffect(() => {
    onHolding?.(holding);
    holdNewPassword(holding);
    return () => holdNewPassword(false);
  }, [holding, onHolding]);

  const save = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setNote(null);
    try {
      const outcome = await setNewPassword(client, password);
      if (!outcome.ok) {
        setNote(outcome.message);
        return;
      }
      setPassword('');
      // In this order: the record is what keeps the form up, and settling it first would leave a
      // moment with nothing to say, in which a browser's tab opens the app on the dives (#173).
      onSaved();
      newPasswordSaved(userId);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={[styles.screen, { paddingTop: screenTopInset(insets.top) }]}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      {back}
      <ScrollView style={styles.settingsScroll} contentContainerStyle={styles.settingsContent} keyboardShouldPersistTaps="handled">
        <AccountHead styles={styles} scheme={scheme} title={t('account.newPasswordHeading')} />
        <View style={styles.accountBody}>
          <View style={styles.accountFieldCard}>
            {email !== undefined && (
              <>
                <ReadRow styles={styles} label={t('account.signedInAs')} value={email} />
                <View style={styles.accountFieldDivider} />
              </>
            )}
            <FormField
              grouped
              label={t('account.newPassword')}
              // Blank, not *Not set* (#5): a credential is not a logbook value.
              emptyWord={null}
              value={password}
              onChange={(text) => {
                setNote(null);
                setPassword(text);
              }}
              scheme={scheme}
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
              textContentType="newPassword"
              autoComplete="new-password"
              returnKeyType="go"
              onSubmitEditing={() => void save()}
            />
            <FieldNote grouped message={note ?? undefined} scheme={scheme} />
          </View>
        </View>
      </ScrollView>
      <View style={[styles.formFooter, { paddingBottom: liftedBottomInset(insets.bottom, 24, keyboardShown) }]}>
        <Pressable
          style={pressedStyle(styles, 'dim', styles.action)}
          onPress={() => void save()}
          disabled={busy}
          accessibilityRole="button"
          accessibilityLabel={t('account.savePassword')}
          accessibilityState={{ disabled: busy, busy }}
        >
          <ActLabel styles={styles} running={busy} onAction labelStyle={styles.actionLabel} label={t('account.savePassword')} />
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}
