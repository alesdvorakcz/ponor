import { Pressable, Text, View, useColorScheme } from 'react-native';
import { router } from 'expo-router';

import { OutlinePill, PillRow } from '../components/OutlinePill';
import { RowMark } from '../components/RowMark';
import { SettingsPage } from '../components/SettingsPage';
import { useCertifications } from '../db/useCertifications';
import { certificationExpiry } from '../domain/certifications';
import { todayCalendarDate } from '../domain/datetime';
import { type Certification } from '../domain/types';
import { certificationLabel, formatCertificationSummary } from '../format/display';
import { t, useT } from '../i18n';
import { pressedStyle } from '../theme/pressed';
import { resolveScheme } from '../theme/resolve';
import { type Styles } from '../theme/styles';
import { type ColorScheme } from '../theme/tokens';
import { useStyles } from '../theme/useStyles';
import { certificationsUnreadable } from './CertificationScreen';

/**
 * One certification: what it is called (`certificationLabel`), and what its number and dates
 * say (`formatCertificationSummary`) — both from `format/display.ts`, the module §4.1 makes
 * the one owner of turning a stored value into diver-facing text.
 *
 * **One grammar for the wallet's rows**: the whole row opens the editor, the
 * row carries no delete (that sits at the end of the editor, behind a deliberate reach), and
 * the name takes full `fg` where a setting's label is muted, because it is the diver's own
 * data. §3 lists both under Settings and §0.6 gives them one grammar; a second kind of row for
 * another list would be exactly the extra vocabulary §0.6 exists to prevent.
 *
 * **The expiry is a fact and not a nudge.** A card past its date reads `expired 3 Mar 2024` in
 * the summary and nothing else changes — no colour (§0.1 spends hue on depth alone), no icon,
 * no banner. §3 gives *currency* and its refresher sentence to the **Stats** screen, which is
 * where a sentence telling a diver to go and do something belongs; a wallet is a record of
 * what they hold. `today` is passed in rather than read here so this component stays a pure
 * function of its props (`useUnitSystem`'s rule) and a test can put the clock where it likes.
 *
 * The summary is omitted rather than shown as a dash when there is nothing to say, 
 * an empty second line under a name reads as a
 * value that failed to load.
 */
function CertificationRow({
  certification,
  today,
  scheme,
  styles,
}: {
  certification: Certification;
  today: string;
  scheme: ColorScheme;
  styles: Styles;
}) {
  const summary = formatCertificationSummary(
    certification,
    certificationExpiry(certification.expiresOn, today),
  );
  return (
    <Pressable
      style={pressedStyle(styles, 'row', styles.formField)}
      // Absolute and interpolated, for the reason `DivesScreen`'s own `openDive` records: expo-router's typed
      // routes check an absolute path against the routes that exist on disk, where a relative
      // one is resolved at runtime and checked against nothing at all.
      onPress={() => router.push(`/certification/${certification.id}`)}
      accessibilityRole="button"
      // Says what pressing it does, not merely what it is called — the same
      // shape every pressable row on this screen uses.
      accessibilityLabel={t('settings.editCertification', {
        name: certificationLabel(certification),
      })}
    >
      {/* The › is the row's last child and the row centres it (#5), as iOS does. */}
      <View style={styles.settingsMarkedRow}>
        <View style={styles.settingsGearText}>
          <View style={styles.formFieldRow}>
            <Text style={styles.settingsCertificationName}>{certificationLabel(certification)}</Text>
          </View>
          {summary !== null && <Text style={styles.settingsCertificationSummary}>{summary}</Text>}
        </View>
        <RowMark kind="page" scheme={scheme} />
      </View>
    </Pressable>
  );
}

/**
 * Certifications (#163): the page Settings' *Certifications* section (§3's wallet, M3b) became.
 * The cards, *+ Add a certification*, and the one sentence for a read that failed all moved here
 * with their rationale; Settings keeps a row that says how many cards there are. The page's
 * title already says *Certifications*, so no heading of the same word is drawn above the rows.
 *
 * **A list, not a setting**: a `formField` row per card, and the editor one route deeper.
 *
 * **Only one sentence stands where the rows would be.** The empty case needs none: the *+ Add*
 * pill below is on screen whether or not the wallet holds anything, so a diver who has never
 * added a card is looking at a control that says what to do rather than at a page with no
 * visible way in. The read-failure case still needs saying, because "couldn't read them" and
 * "you have none" are the distinction `useCertifications`' `error` field exists for, and it is
 * `certificationsUnreadable` rather than a literal here because the editor says the same
 * sentence about the same event one route deeper.
 *
 * `resolved` still gates it, on M1f's rule — a page with no answer must not state one — and
 * that works in this order only because a failed read counts as an answer (`isResolved`,
 * db/liveQuery.ts).
 */
export default function CertificationsScreen() {
  // Re-renders the page when the language changes; the words themselves come from `t`.
  useT();
  const scheme = resolveScheme(useColorScheme());
  const styles = useStyles(scheme);
  const { certifications, error, resolved } = useCertifications();
  /**
   * What day it is where the diver is, read once per render and handed down.
   *
   * `todayCalendarDate` (domain/datetime.ts) owns that question — §4.1 — and it is asked HERE
   * rather than inside `CertificationRow` so every row of the wallet is judged against one
   * day. Asked per row, a wallet rendered across local midnight could report two cards with
   * the same expiry differently, which is the kind of thing nobody would ever reproduce.
   *
   * It is also what keeps `CertificationRow` a pure function of its props (`useUnitSystem`'s
   * rule), so a test can put the clock wherever it needs it without mocking a module.
   */
  const today = todayCalendarDate();

  return (
    <SettingsPage title={t('settings.certificationsSection')} scheme={scheme}>
      <View>
        {certifications.map((certification) => (
          <CertificationRow
            key={certification.id}
            certification={certification}
            today={today}
            scheme={scheme}
            styles={styles}
          />
        ))}
        <PillRow scheme={scheme}>
          <OutlinePill
            label={t('settings.addCertification')}
            announce={t('settings.addCertificationSpoken')}
            onPress={() => router.push('/certification/new')}
            scheme={scheme}
          />
        </PillRow>
        {resolved && error !== undefined && (
          <View style={styles.settingsCertificationEmpty}>
            <Text style={styles.settingsCaptionText}>{certificationsUnreadable()}</Text>
          </View>
        )}
      </View>
    </SettingsPage>
  );
}
