import { Text, View } from 'react-native';

import { t } from '../i18n';
import { type ColorScheme } from '../theme/tokens';
import { useStyles } from '../theme/useStyles';
import { BusyRing } from './BusyRing';

/**
 * **What the web app shows while the logbook opens** (#151, frame 5 of strip 9 on the canvas's
 * board b56): the mark, a word, and under it *Opening your logbook…* beside the turning ring, in the
 * middle of the theme's ground. In ink only (§0.1). The root layout drew nothing here before, and in
 * a browser opening the database and running the migrations takes a second or two on a first
 * visit, so the page read as broken.
 *
 * The browser's alone (`app/_layout.tsx`): on a phone the native splash covers this moment and
 * migrations take milliseconds, so the page would only flash. The words are the device language's,
 * as `OpenElsewhere`'s are, because the language setting lives in the database that is opening.
 */
export function StartPage({ scheme }: { scheme: ColorScheme }) {
  const styles = useStyles(scheme);
  return (
    <View style={styles.startPage}>
      <Text style={styles.startMark}>{t('start.mark')}</Text>
      <View style={styles.startRow}>
        <BusyRing size={22} />
        <Text style={styles.startText}>{t('start.opening')}</Text>
      </View>
    </View>
  );
}
