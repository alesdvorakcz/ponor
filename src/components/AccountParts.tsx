import { Image, Text, View, type ImageSourcePropType, type TextStyle } from 'react-native';

import { type Styles } from '../theme/styles';
import { type ColorScheme } from '../theme/tokens';
import { AccountPerks } from './AccountPerks';
import { BusyRing } from './BusyRing';

// What the account screen (`screens/AccountScreen.tsx`) and the page a mail's link opens beside it
// in a browser (`MailLinkPage.tsx`, #173) are both made of.

/**
 * The mark, monochrome and on a transparent ground — the first-run screen's (`EmptyState`), from
 * the same `assets/mark.svg` the app icons come from. The account screen opens the way the
 * first-run screen does, because the first-run card is now one of the two ways here (issue #24).
 */
const MARK: ImageSourcePropType = require('../../assets/images/mark-mono.png');

/**
 * **The head every state opens with** (issue #24, the canvas's screens 19–20): the mark at half
 * strength, a large title, a line under it, and — on sign in and new account — what an account
 * adds, in the first-run card's three said in full (`AccountPerks`, one list for both). The title
 * is the one screen title larger than 20, and on purpose (theme/styles.ts, `accountTitle`).
 */
export function AccountHead({
  styles,
  scheme,
  title,
  sub,
  perks = false,
  folded = false,
}: {
  styles: Styles;
  scheme: ColorScheme;
  title: string;
  sub?: string;
  perks?: boolean;
  /** The title and the line only — the sign-in form's head while the keyboard is up, so the
   * rows and a refusal under them stay above the footer. */
  folded?: boolean;
}) {
  return (
    <View style={styles.accountHead}>
      {/* Decorative: the title beside it says everything the mark does. */}
      {!folded && <Image source={MARK} style={styles.accountMark} accessible={false} />}
      <View style={styles.accountTitleBlock}>
        <Text style={styles.accountTitle}>{title}</Text>
        {sub !== undefined && <Text style={styles.accountSub}>{sub}</Text>}
      </View>
      {perks && !folded && <AccountPerks scheme={scheme} variant="sentences" />}
    </View>
  );
}

/** A row that is read, never typed — *Signed in as*, *Sent to* — at the grouped field's own
 * geometry, inside the field card. A `Text`, not a `FormField`: nothing here can be edited, and a
 * field that cannot be typed into must not look like one. */
export function ReadRow({ styles, label, value }: { styles: Styles; label: string; value: string }) {
  return (
    <View style={styles.accountReadRow}>
      <Text style={styles.accountReadLabel}>{label}</Text>
      <Text style={styles.accountEmail}>{value}</Text>
    </View>
  );
}

/**
 * **A button's word, with the ring before it while its own act is on its way** (#151, frame 6 of
 * the canvas's strip 9), as the admin area's buttons show it (`AdminButton`): the word stays, so
 * the button still says what it is doing. `onAction` on the inverted primary, whose ring takes the
 * label's colour.
 */
export function ActLabel({
  styles,
  running,
  onAction = false,
  labelStyle,
  label,
}: {
  styles: Styles;
  running: boolean;
  onAction?: boolean;
  labelStyle: TextStyle;
  label: string;
}) {
  return (
    <View style={styles.busyLabelRow}>
      {running && <BusyRing size={18} onAction={onAction} />}
      <Text style={labelStyle}>{label}</Text>
    </View>
  );
}
