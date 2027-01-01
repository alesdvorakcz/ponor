import { Pressable, Text, View } from 'react-native';

import { pressedStyle } from '../theme/pressed';
import { type ColorScheme } from '../theme/tokens';
import { useLargeText, useStyles } from '../theme/useStyles';
import { RowMark } from './RowMark';

/**
 * **A row of the Settings hub that opens a page** (#163): its name, what is on that page in a
 * word or two (`value`), and the › that says a press opens a page (#5). It is the *Account &
 * sync* row's grammar with the *Location access* row's value in front of the mark — value and
 * mark travel together in `settingsValueEnd`, so the › stands the same 10 pt after it as there.
 *
 * **The label stays whole, and a value that does not fit beside it moves under it** (`settingsValueRow`):
 * in a narrow window it stands on a line of its own, still at the trailing edge with its mark, rather
 * than cut to *N…*, and only a value wider than the whole row ends in an ellipsis. **At a large text
 * size every value stands under its label**, at the leading edge and whole, its mark at the row's end
 * (#200, `theme/largeText.ts`); a row with no value keeps its one line. `mono` sets a
 * count or an address in the mono face, as the screen's other figures are; a summary of words
 * stays in sans. `announce` is what a screen reader says pressing does (*Open account & data*),
 * followed by the value — the label alone would only say what the row is called.
 */
export function SettingsHubRow({
  label,
  value,
  mono = false,
  announce,
  onPress,
  scheme,
}: {
  label: string;
  value?: string;
  mono?: boolean;
  announce: string;
  onPress: () => void;
  scheme: ColorScheme;
}) {
  const styles = useStyles(scheme);
  const largeText = useLargeText();
  return (
    <Pressable
      style={pressedStyle(styles, 'row', styles.formField)}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={value ? `${announce}, ${value}` : announce}
    >
      <View style={[value ? styles.formFieldRow : styles.formFieldLine, styles.settingsValueRow]}>
        <Text style={styles.settingsAccountLabel}>{label}</Text>
        <View style={[styles.settingsValueEnd, styles.settingsValueEndWrap]}>
          {value ? (
            <Text
              numberOfLines={largeText ? undefined : 1}
              style={[mono ? styles.settingsHelpAddress : styles.settingsLocationStatus, styles.settingsValueText]}
            >
              {value}
            </Text>
          ) : null}
          <RowMark kind="page" scheme={scheme} />
        </View>
      </View>
    </Pressable>
  );
}
