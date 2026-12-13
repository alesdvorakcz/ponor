import { Text, View } from 'react-native';

import { t } from '../i18n';
import { type Styles } from '../theme/styles';

/**
 * **What *New account* shows in place of its form on a day whose mails are used up** (#14, the
 * owner's pick B on the canvas): what is so, why, when to come back, and that the logbook goes on
 * working. No button — the one thing left to do here, *I already have an account*, is the screen's
 * footer — and no colour: nothing is wrong with what the diver did.
 */
export function NoNewAccounts({ styles }: { styles: Styles }) {
  return (
    <View style={styles.noNewAccounts}>
      <Text style={styles.noNewAccountsTitle}>{t('account.noNewAccountsTitle')}</Text>
      <Text style={styles.noNewAccountsText}>{t('account.noNewAccountsText')}</Text>
    </View>
  );
}
