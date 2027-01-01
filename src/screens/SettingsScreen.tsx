import { ScrollView, Text, View, useColorScheme } from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AccountOfferCard } from '../components/AccountOfferCard';
import { SettingsHubRow } from '../components/SettingsHubRow';
import { offersAccount } from '../cloud/accountOffer';
import { useAuthSession } from '../cloud/useAuthSession';
import { useIsAdmin } from '../hooks/useIsAdmin';
import { useCertifications } from '../db/useCertifications';
import { useGearItems } from '../db/useGearItems';
import { useLanguagePreferenceRead } from '../db/useLanguage';
import { useProfileNames } from '../db/useProfileNames';
import { useUnitSystemRead } from '../db/useUnitSystem';
import { offeredGear } from '../domain/gear';
import { formatUnitSystem } from '../format/display';
import { languageLabel, resolveLanguage, t, useT } from '../i18n';
import { resolveScheme } from '../theme/resolve';
import { screenBottomInset, screenTopInset } from '../theme/styles';
import { useStyles } from '../theme/useStyles';

/**
 * The Settings screen (DESIGN.md §3), at route `/settings` via a thin re-export in
 * `src/app/(tabs)/settings.tsx` — this file lives outside expo-router's swept `src/app/`
 * tree for the reason `DivesScreen.tsx` records: a test colocated with a route would be
 * bundled into the app.
 *
 * **A hub of rows that open pages (#163).** Every section Settings once held is a page of its
 * own, and this screen is one row for each, saying in a word or two what is on its page: the
 * address signed in on *Account & data* (§3's data export and delete-account (M3), §7.4's *start
 * over* and import (M3o) — the acts are one decision, and §3's own ordering, export then
 * deletion, is what makes offering them side by side right), the counts on *Certifications*
 * (M3b's wallet) and *My gear* (#58), the units and the language in force on *Preferences*
 * (§3's *Units*, *Language*, *Dives before Ponor* and **location access** (M2m), with their
 * rationale), and *About* (#57's help). The admin's *Admin* (#56) comes last, for the admin
 * alone. **A guest's screen opens with the account offer** (issue #24), the same card the empty
 * logbook carries.
 *
 * §3 listed a **"Fields I use"** screen here until M1i dropped it: §2.2's collapse rule
 * already hides a group nobody fills, and a carried field that keeps one open can be
 * cleared. It is on §9's shelf with the signal that would bring it back, so its absence
 * is a decision rather than a milestone boundary.
 *
 * **The hub only reads.** The units and the language preference come through the live reads
 * `useUnitSystemRead` and `useLanguagePreferenceRead`; writing them is `PreferencesScreen`'s, through
 * `db/settings.ts` and nowhere else, on that module's own one-writer reasoning.
 */
export default function SettingsScreen() {
  const scheme = resolveScheme(useColorScheme());
  const styles = useStyles(scheme);
  // §3's language, read as a subscription (src/i18n): the Preferences row says the language in
  // force, and the page that changes it is another one, so this one must repaint when it changes.
  useT();
  // How far down this screen's content begins, from the device rather than from a constant
  // (`screenTopInset`, theme/styles.ts — the app's one owner of that rule). The reported
  // defect: with the sheet's old flat 48, "Settings" sat at 56.3 pt on an iPhone 17 Pro,
  // above the 62 pt line the Dives capsule and iOS 26's own apps both use, i.e. inside the
  // safe area and crowding the Dynamic Island.
  const insets = useSafeAreaInsets();
  // Two live reads, so the Preferences row says what is actually stored (#163) — the units, and
  // §3's language as the diver's PREFERENCE, which `resolveLanguage` turns into the language it
  // means (*Device* into the device's own). Both are only read here; the page writes them. With
  // whether each has answered (review of PR #201): until both have, the row says nothing after its
  // name, rather than the stand-ins the reads degrade to (*Metric*, the device's language).
  const { units, resolved: unitsResolved } = useUnitSystemRead();
  const { language, resolved: languageResolved } = useLanguagePreferenceRead();
  // §3's certification wallet (M3b), from its own hook so that a failed read of this list
  // cannot blank anything else on the screen. Only the count reaches this screen now (#163);
  // the cards are `CertificationsScreen`'s.
  const {
    certifications,
    error: certificationsError,
    resolved: certificationsResolved,
  } = useCertifications();

  // The diver's own gear (#58), from its own hook for the wallet's reason: a failed read of the
  // list blanks nothing else here. Only the count of items in use reaches this screen now (#163);
  // the rows, the fold and the dives counted against each are `GearScreen`'s.
  const { items: gearItems, error: gearError, resolved: gearResolved } = useGearItems();
  const liveGear = offeredGear(gearItems);

  /**
   * The one live session read this screen makes, which the *Account & data* row says the address
   * of — a second reader of the session than `AccountDataScreen`'s, which is fine: `useAuthSession`
   * is the one owner of the answer (§4.1 is about a second *implementation*, not a second caller).
   */
  const authSession = useAuthSession();
  const names = useProfileNames();
  const { session, resolved: sessionResolved } = authSession;
  // Issue #24: a guest's Settings opens with the offer card. Asked of the one read above, never of
  // a second subscription (§4.1, the review of PR #52): two reads could disagree for a moment and
  // draw the card for a diver who the row beneath says is signed in.
  const offerAccount = offersAccount(authSession);
  // #56: the admin's own row, on the web only and only for the admin (`useIsAdmin`).
  const showAdmin = useIsAdmin();

  return (
    // A plain scroll since #163: the one text field this page had, *Dives before Ponor*, moved to
    // Preferences with the `FormPage` that closes its number pad (#154), so nothing here opens a
    // keyboard. The root and the scroll are `FormPage`'s own, less the keyboard.
    <View style={[styles.screen, { paddingTop: screenTopInset(insets.top) }]}>
      <ScrollView
        style={styles.settingsScroll}
        // **The last row's clearance is the device's** (M1h — `screenBottomInset`,
        // theme/styles.ts). This scroll runs to the bottom of the display and its content scrolls
        // under the tab bar; the 40 pt it inherited while `settingsContent` was shared with the dive
        // form is 43 short of the 83 a screen inside `(tabs)` reports. The form's copy keeps its
        // constant and is right to: its scroll stops at the footer, which spends the inset itself.
        // Nothing stops this one. Easy to miss while the rows do not reach the bottom of the display
        // — which is exactly how the same defect stayed hidden on the Dives list until a logbook
        // was long enough to scroll.
        contentContainerStyle={[styles.settingsContent, { paddingBottom: screenBottomInset(insets.bottom) }]}
      >
        <Text style={styles.settingsHeading}>{t('settings.title')}</Text>

        {/* **A guest's Settings opens with the account offer** (issue #24, the owner's call) —
            the first-run screen's card, at the top, where a phone puts its own account. Whether
            it shows is `offersAccount`'s answer, the same one the empty logbook reads. Nothing
            to dismiss: signing in is what takes it away. */}
        {offerAccount && (
          <View style={styles.settingsAccountOffer}>
            <AccountOfferCard scheme={scheme} onPress={() => router.push('/account')} />
          </View>
        )}

        {/* **Four groups, no heading** (#163): each is a `View`, so this scroll's own gap is what
            separates them, and a heading over a group of one — or two — would be the row's words
            written twice. The order is the diver's own: who they are and what is theirs (the
            account and its data), then what they carry (the wallet, the gear), then how the app
            behaves, then what it says about itself. The admin's way in is last, where a diver
            who is not the admin has nothing to find. **Words in sans, figures in mono**: a count
            or an address is a figure, a summary or *Not signed in* is words. */}

        {/* Account & data: the diver's name once they have given one (#147), else the address signed in,
            in mono; or *Not signed in*. **Nothing while the session
            read has not answered**: a screen must not say "not signed in" before anything has
            looked (M1f). Signing in is the card above, for a guest, and the account screen's. */}
        <View>
          <SettingsHubRow
            label={t('settings.accountData')}
            value={
              session !== null
                ? (names.name ?? session.user.email ?? undefined)
                : sessionResolved
                  ? t('settings.notSignedIn')
                  : undefined
            }
            mono={session !== null && names.name === null}
            announce={t('settings.openAccountData')}
            onPress={() => router.push('/account-data')}
            scheme={scheme}
          />
        </View>

        {/* The wallet and the gear, together: what the diver carries. Each page says in a word how
            many there are. **A count that could not be read is never drawn as 0**: the value shows
            only for a read that has answered, without an error, and holding a card or an item in
            use — otherwise the row shows its › alone. The retired are not counted (they are not
            offered on the dive form either). */}
        <View>
          <SettingsHubRow
            label={t('settings.certificationsSection')}
            value={
              certificationsResolved && certificationsError === undefined && certifications.length > 0
                ? String(certifications.length)
                : undefined
            }
            mono
            announce={t('settings.openCertifications')}
            onPress={() => router.push('/certifications')}
            scheme={scheme}
          />
          <SettingsHubRow
            label={t('settings.gearSection')}
            value={
              gearResolved && gearError === undefined && liveGear.length > 0 ? String(liveGear.length) : undefined
            }
            mono
            announce={t('settings.openGear')}
            onPress={() => router.push('/gear')}
            scheme={scheme}
          />
        </View>

        {/* Preferences says the two settings a diver most wants to see at a glance, the units and
            the language in force. The language is the one in force (`resolveLanguage`), so *Device*
            reads as the language it lands on rather than as a word that says nothing here; each
            is named as its own chip names it. **Nothing until both reads have answered**, as the
            *Account & data* row waits for the session read (M1f). */}
        <View>
          <SettingsHubRow
            label={t('settings.preferences')}
            value={
              unitsResolved && languageResolved
                ? `${formatUnitSystem(units)} · ${languageLabel(resolveLanguage(language))}`
                : undefined
            }
            announce={t('settings.openPreferences')}
            onPress={() => router.push('/preferences')}
            scheme={scheme}
          />
        </View>

        <View>
          <SettingsHubRow
            label={t('settings.about')}
            announce={t('settings.openAbout')}
            onPress={() => router.push('/about')}
            scheme={scheme}
          />
        </View>

        {/* **The admin's way in** (#56), last: a row that opens a page like the others, with no
            value to say. Drawn for the admin alone, on the web alone; everyone else sees no trace
            of it. */}
        {showAdmin && (
          <View>
            <SettingsHubRow
              label={t('settings.adminSection')}
              announce={t('settings.openAdmin')}
              onPress={() => router.push('/admin')}
              scheme={scheme}
            />
          </View>
        )}
      </ScrollView>
    </View>
  );
}
