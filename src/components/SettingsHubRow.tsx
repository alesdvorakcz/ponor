import { Pressable, Text, View } from 'react-native';

import { pressedStyle } from '../theme/pressed';
import { makeStyles } from '../theme/styles';
import { type ColorScheme } from '../theme/tokens';
import { RowMark } from './RowMark';

/**
 * **A row of the Settings hub that opens a page** (#163): its name, what is on that page in a
 * word or two (`value`), and the › that says a press opens a page (#5). It is the *Account &
 * sync* row's grammar with the *Location access* row's value in front of the mark — value and
 * mark travel together in `settingsValueEnd`, so the › stands the same 10 pt after it as there.
 *
 * **The label stays whole and the value gives way**: a diver's address or a long summary ends in
 * an ellipsis on one line, never wrapping the row taller or pushing the name out. `mono` sets a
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
  const styles = makeStyles(scheme);
  return (
    <Pressable
      style={pressedStyle(styles, 'row', styles.formField)}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={value ? `${announce}, ${value}` : announce}
    >
      <View style={styles.formFieldRow}>
        <Text style={[styles.settingsAccountLabel, styles.settingsHubLabel]}>{label}</Text>
        <View style={styles.settingsValueEnd}>
          {value ? (
            <Text
              numberOfLines={1}
              style={[mono ? styles.settingsHelpAddress : styles.settingsLocationStatus, styles.settingsHubValue]}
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
