import { Text, View, useColorScheme } from 'react-native';

import { useT } from '../../i18n';
import { resolveScheme } from '../../theme/resolve';
import { makeStyles } from '../../theme/styles';
import { BusyRing } from '../BusyRing';

/**
 * **A read on its way**: the ring and the pane's own words, centred where the answer will appear,
 * in place of the boxed line the area used to show. It fills its parent; the row's top sits at
 * `top` of the parent's height (0.38 in a pane, 0.3 in a list). Used only while the read has no
 * answer and no refusal — a refused read is an `AdminLine` with *Try again*, never a ring that
 * turns for ever. A polite live region, so a screen reader hears the words once.
 */
export function AdminWaiting({ text, top = 0.38 }: { text: string; top?: number }) {
  useT();
  const styles = makeStyles(resolveScheme(useColorScheme()));
  return (
    <View style={styles.adminWaiting} accessibilityLiveRegion="polite" accessible accessibilityLabel={text}>
      <View style={[styles.adminWaitingRow, { top: `${top * 100}%` }]}>
        <BusyRing size={22} />
        <Text style={styles.adminWaitingText}>{text}</Text>
      </View>
    </View>
  );
}
