import * as Linking from 'expo-linking';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';

import { isAuthLink } from '../cloud/auth';
import { t } from '../i18n';
import { passLinkToOtherTab } from '../platform/tabLinks';
import { makeStyles } from '../theme/styles';
import { type ColorScheme } from '../theme/tokens';
import { themeFor } from '../theme/resolve';

/**
 * **What a second browser tab shows while the first holds the logbook** (#26, `db/client.web.ts`),
 * and the one thing it does: a link from a confirmation or reset mail opens in a new tab, so when
 * this tab was opened by one, the link is handed to the tab that holds the logbook
 * (`platform/tabLinks.web.ts`), which signs in, and this tab says so once that tab has said it took
 * it, however late — rather than holding the link until the diver happens to close the other tab. A
 * link nobody took stays in this tab, which reads it itself when it gets the logbook.
 *
 * The app's own message state (`centerFill`, `messageText`), on the theme's ground, since nothing
 * else is drawn yet. Never on a phone, which runs one copy of the app.
 */
export function OpenElsewhere({ scheme }: { scheme: ColorScheme }) {
  const styles = makeStyles(scheme);
  const [passed, setPassed] = useState(false);
  useEffect(() => {
    let live = true;
    let stopWaiting = () => {};
    void Linking.getInitialURL().then((url) => {
      if (!live || url === null || !isAuthLink(url)) return;
      stopWaiting = passLinkToOtherTab(url, () => {
        if (live) setPassed(true);
      });
    });
    return () => {
      live = false;
      stopWaiting();
    };
  }, []);
  return (
    <View style={[styles.centerFill, { backgroundColor: themeFor(scheme).bg }]}>
      <Text style={styles.messageText}>{t(passed ? 'unreadable.linkPassedElsewhere' : 'unreadable.openElsewhere')}</Text>
    </View>
  );
}
