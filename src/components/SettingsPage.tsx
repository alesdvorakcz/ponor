import { type ReactNode } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { screenBottomInset, screenTopInset } from '../theme/styles';
import { type ColorScheme } from '../theme/tokens';
import { useStyles } from '../theme/useStyles';
import { BackControl } from './BackControl';

export interface SettingsPageProps {
  /** The page's name, which is its only heading: a section heading that repeats it is not drawn. */
  title: string;
  scheme: ColorScheme;
  /** The page's sections, each a `View` holding its own heading and rows, under the title. */
  children?: ReactNode;
  /** Where *‹ Back* leads, when it is not the hub. */
  onBack?: () => void;
}

/**
 * **One of the pages Settings' hub opens** (#163) — the shell they share, written once: *Account &
 * data*, *Certifications*, *My gear* and *About* each drew it for themselves, and four copies of one
 * rule are the codebase's most-repeated defect (§4.1, `navigation/leaveScreen.ts`). *Preferences*
 * has a text field and so is a `FormPage` (#154), which draws the same parts around a scroll that
 * answers the keyboard.
 *
 * A root-stack screen over the tabs: the root clears the device's top (`screenTopInset`), the way
 * out stands above the scroll (`BackControl`, which leaves for the hub), and the scroll's content
 * is the page's column (`settingsContent`, #143), ending on the device's bottom clearance
 * (`screenBottomInset`) because the scroll runs to the bottom of the display. The title is the
 * page's name in `settingsHeading`, scrolling with the rows under it.
 *
 * Drawn whole from the first frame, the title included, so a page that waits for a read (*Account
 * & data* waits for the session's) is this with nothing under the title, and fills in under it.
 */
export function SettingsPage({ title, scheme, onBack, children }: SettingsPageProps) {
  const styles = useStyles(scheme);
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.screen, { paddingTop: screenTopInset(insets.top) }]}>
      <BackControl styles={styles} onPress={onBack} />
      <ScrollView
        style={styles.settingsScroll}
        contentContainerStyle={[styles.settingsContent, { paddingBottom: screenBottomInset(insets.bottom) }]}
      >
        <Text style={styles.settingsHeading}>{title}</Text>
        {children}
      </ScrollView>
    </View>
  );
}
