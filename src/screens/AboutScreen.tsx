import { Pressable, Text, View, useColorScheme } from 'react-native';

import { RowMark } from '../components/RowMark';
import { SettingsPage } from '../components/SettingsPage';
import { SUPPORT_EMAIL } from '../domain/support';
import { t, useT } from '../i18n';
import { appVersion } from '../platform/appVersion';
import { mailtoUrl, openContactUrl } from '../platform/openContact';
import { openWebsite } from '../platform/openWebsite';
import { outsideLink } from '../platform/outsideLink';
import { pressedStyle } from '../theme/pressed';
import { resolveScheme } from '../theme/resolve';
import { useStyles } from '../theme/useStyles';

/** Help's address, checked once: a constant that passes `mailtoUrl` always does. */
const supportHref = mailtoUrl(SUPPORT_EMAIL);

/**
 * About (#163): the page Settings' *Help* section (#57) became. Settings is a hub of rows that
 * open pages; this one holds what is not a setting at all: a row to write to us, since #15 one that
 * leads to the privacy policy, and since #23 the version, which is what we ask for first when something
 * went wrong.
 * Its shell — the back control, the title, a scroll that ends on the device's bottom clearance —
 * is `SettingsPage`'s, which every page of the hub without a text field shares.
 */
export default function AboutScreen() {
  // Re-renders the page when the language changes; the words themselves come from `t`.
  useT();
  const scheme = resolveScheme(useColorScheme());
  const styles = useStyles(scheme);

  return (
    <SettingsPage title={t('settings.about')} scheme={scheme}>
      {/* *Contact us* (#57, §6.7): one row, with the support address as its value in mono;
          pressing it hands `mailtoUrl(SUPPORT_EMAIL)` to the mail app. The address is the one
          constant in `domain/support.ts`, and `mailtoUrl` is the same allowlist the centre page
          passes a centre's email through — a refusal (`null`) leaves a row with nothing to
          press rather than a link built from unchecked text. The caption says what it is for. */}
      <View>
        <Pressable
          style={pressedStyle(styles, 'row', styles.formField)}
          onPress={supportHref === null ? undefined : () => void openContactUrl(supportHref)}
          accessibilityRole="button"
          accessibilityLabel={`${t('settings.contactUs')}, ${SUPPORT_EMAIL}`}
        >
          <View style={[styles.formFieldRow, styles.settingsValueRow]}>
            <Text style={styles.settingsHelpLabel}>{t('settings.contactUs')}</Text>
            {/* The mail app is outside Ponor, so the row ends in ↗ (#5), travelling with the
                address as *Location access*'s does with its status — and only when it opens. Both
                move under the label when they do not fit beside it (`settingsValueRow`). */}
            <View style={[styles.settingsValueEnd, styles.settingsValueEndWrap]}>
              <Text style={[styles.settingsHelpAddress, styles.settingsValueText]}>{SUPPORT_EMAIL}</Text>
              {supportHref !== null && <RowMark kind="out" scheme={scheme} />}
            </View>
          </View>
        </Pressable>
        <View style={styles.settingsCaption}>
          <Text style={styles.settingsCaptionText}>{t('settings.helpNote')}</Text>
        </View>
      </View>
      {/* *Privacy* (#15): the website's page, in the app's language, since the App Store wants it inside
          the app. No address beside the name: nobody copies this one, as they do the mail's. The ↗ is
          not read out, so the label says that the press leads to the web. */}
      <Pressable
        {...outsideLink(t('settings.privacyUrl'), openWebsite)}
        style={pressedStyle(styles, 'row', styles.formField)}
        accessibilityLabel={t('settings.openPrivacy')}
      >
        <View style={[styles.formFieldLine, styles.settingsValueRow]}>
          <Text style={styles.settingsHelpLabel}>{t('settings.privacy')}</Text>
          <View style={[styles.settingsValueEnd, styles.settingsValueEndWrap]}>
            <RowMark kind="out" scheme={scheme} />
          </View>
        </View>
      </Pressable>
      {/* Nothing to press, so no mark and *Signed in as*'s muted name. The value can be selected, to
          paste into the mail above. */}
      <View style={styles.formField}>
        <View style={[styles.formFieldRow, styles.settingsValueRow]}>
          <Text style={styles.formFieldLabel}>{t('settings.version')}</Text>
          <View style={[styles.settingsValueEnd, styles.settingsValueEndWrap]}>
            <Text style={[styles.settingsHelpAddress, styles.settingsValueText]} selectable>
              {appVersion()}
            </Text>
          </View>
        </View>
      </View>
    </SettingsPage>
  );
}
