import { Text, View } from 'react-native';

import { themeFor } from '../theme/resolve';
import { type ColorScheme } from '../theme/tokens';
import { useStyles } from '../theme/useStyles';

/**
 * **One sentence in the middle of the page, where the app cannot open the logbook here**: another tab
 * has it (`OpenElsewhere`, #26), or this page is older than the logbook (`app/_layout.tsx`, #142).
 */
export function SentencePage({ scheme, sentence }: { scheme: ColorScheme; sentence: string }) {
  const styles = useStyles(scheme);
  return (
    <View style={[styles.centerFill, { backgroundColor: themeFor(scheme).bg }]}>
      <Text style={styles.messageText}>{sentence}</Text>
    </View>
  );
}
