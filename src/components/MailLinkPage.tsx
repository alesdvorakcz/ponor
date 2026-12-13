import { Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { t } from '../i18n';
import { pressedStyle } from '../theme/pressed';
import { liftedBottomInset, makeStyles, screenTopInset } from '../theme/styles';
import { type ColorScheme } from '../theme/tokens';
import { AccountHead, ReadRow } from './AccountParts';

interface MailLinkPageProps {
  scheme: ColorScheme;
  /** What the link did, as the page's heading, and one line about it. */
  title: string;
  sub: string;
  /** The account it signed in, when it did. */
  email?: string;
  /** Says where the logbook is: the diver can go on there, or close that tab. */
  elsewhere?: boolean;
  /** Tries the link again, while it has not been used. */
  onAgain?: () => void;
}

/**
 * **What a mail's link did, on the page it opened** (#173, the canvas's board *Where a mail's link
 * lands*, pick A): the account screen's own head and card, with the result as the heading. A browser
 * tab that has no logbook shows it (`OpenElsewhere.tsx`), so there is no *‹ Back*, since nothing is
 * behind it, and no *Sign out*, which erases a logbook this tab does not have. The row *‹ Back* stands
 * in keeps its room, so the head is where the account screen has it.
 */
export function MailLinkPage({ scheme, title, sub, email, elsewhere = false, onAgain }: MailLinkPageProps) {
  const styles = makeStyles(scheme);
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.screen, { paddingTop: screenTopInset(insets.top) }]}>
      <View style={styles.formBack} />
      <ScrollView style={styles.settingsScroll} contentContainerStyle={styles.settingsContent}>
        <AccountHead styles={styles} scheme={scheme} title={title} sub={sub} />
        {email !== undefined && (
          <View style={styles.accountBody}>
            <View style={styles.accountFieldCard}>
              <ReadRow styles={styles} label={t('account.signedInAs')} value={email} />
            </View>
          </View>
        )}
        {elsewhere && (
          <View style={styles.accountNotice}>
            <Text style={styles.accountNoticeText}>{t('linkPage.logbookElsewhere')}</Text>
          </View>
        )}
      </ScrollView>
      {onAgain !== undefined && (
        <View style={[styles.formFooter, { paddingBottom: liftedBottomInset(insets.bottom, 24, false) }]}>
          <Pressable
            style={pressedStyle(styles, 'dim', styles.action)}
            onPress={onAgain}
            accessibilityRole="button"
            accessibilityLabel={t('linkPage.again')}
          >
            <Text style={styles.actionLabel}>{t('linkPage.again')}</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}
