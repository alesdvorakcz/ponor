import { Pressable, Text, View, useColorScheme } from 'react-native';

import { t, useT } from '../../i18n';
import { pressedStyle } from '../../theme/pressed';
import { resolveScheme } from '../../theme/resolve';
import { useStyles } from '../../theme/useStyles';
import type { AdminRefusal } from '../../cloud/admin';

/**
 * **The one-line state message** of the admin area, the board's line note: a bordered box at the
 * top of a pane, ink on the ground, left-aligned — a loading line, an empty list, a refusal in its
 * words. `text` is always the area's own sentence — never anything the server said. With
 * `onRetry` it carries *Try again*, which is how a read that could not reach the server is run
 * again.
 */
export function AdminLine({ text, onRetry }: { text: string; onRetry?: () => void }) {
  useT();
  const styles = useStyles(resolveScheme(useColorScheme()));
  return (
    <View style={styles.adminLineBox} accessibilityRole="alert">
      <Text style={styles.adminLine}>{text}</Text>
      {onRetry !== undefined && (
        <Pressable
          style={pressedStyle(styles, 'pill', styles.secondaryAction)}
          onPress={onRetry}
          accessibilityRole="button"
          accessibilityLabel={t('admin.refusal.tryAgain')}
        >
          <Text style={styles.secondaryActionLabel}>{t('admin.refusal.tryAgain')}</Text>
        </Pressable>
      )}
    </View>
  );
}

/** What a refusal says in one line, for a read or an act that was turned away. */
export function refusalText(refusal: AdminRefusal): string {
  return t(`admin.refusal.${refusal}`);
}
