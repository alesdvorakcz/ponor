import { Pressable, Text } from 'react-native';

import { backToSettings } from '../navigation/leaveScreen';
import { pressedStyle } from '../theme/pressed';
import { type Styles } from '../theme/styles';
import { t } from '../i18n';

/**
 * The way out (§0.6: "Leaving a screen has one treatment everywhere") — `formBack`, the
 * definition the dive form's `‹ Cancel` and the dive detail's `‹ Back` already share, so this
 * cannot invent a second treatment for the same kind of object. Rendered in **every** state,
 * including the two that have nothing else on them: a screen with no backend, and one waiting
 * on a session read, are exactly the ones a diver most needs to leave.
 *
 * **It says `‹ Back`, and no longer `‹ Settings`** (issue #24). M3k's rule is that a way out names
 * a destination only when the screen has exactly one way in, and the first-run card is a second
 * one: a diver who came from the empty logbook and read *‹ Settings* would be told the wrong
 * place. The pop goes wherever they came from.
 *
 * **The way out of Settings' pages** (#163) — *Account & data*, *Preferences*, *Certifications*,
 * *My gear*, *About* — **and of the account screen**, in each of its states. A screen with
 * somewhere else to go hands its own `onPress`, as *Reset password* does to go back to the
 * sign-in form.
 *
 * It writes NOTHING. `backToSettings` (navigation/leaveScreen.ts) pops the stack to whatever opened
 * the page — the hub, or for the account screen any of the cards and links that lead to it — or,
 * for a cold deep link with no history (a mail's link, a reload in the browser), replaces to the
 * hub, which every one of these pages sits on.
 */
export function BackControl({ styles, onPress = backToSettings }: { styles: Styles; onPress?: () => void }) {
  return (
    <Pressable
      style={pressedStyle(styles, 'dim', styles.formBack)}
      onPress={onPress}
      accessibilityRole="button"
      // Says what leaving does, and deliberately free of the words that name this screen's own
      // controls, so it can never be mistaken — by a screen reader or by a test query — for
      // *Sign in* or *Sign out*.
      accessibilityLabel={t('back.anyLabel')}
    >
      <Text style={styles.formBackLabel}>{t('back.any')}</Text>
    </Pressable>
  );
}
