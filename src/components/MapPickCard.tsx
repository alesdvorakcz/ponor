import { Pressable, Text, View } from 'react-native';

import { t } from '../i18n';
import { pressedStyle } from '../theme/pressed';
import { makeStyles, sheetBottomInset } from '../theme/styles';
import { type ColorScheme } from '../theme/tokens';

/** Under the button where the device has nothing there: the same as beside it. */
const FOOT = 16;

/**
 * **The card a pick on a map stands on** (issue #30): the place's name, its line, and one action —
 * *Use this site* under a chosen mark, *Create a site here* under a dropped pin, *Use this
 * position* on the placing screen. The line is whatever the caller says the place is (a list row's
 * own line for a mark, the coordinates for a pin), so a mark's card and that place's list row read
 * alike.
 *
 * *Close* is offered only where the card can go away and leave the map usable — the picker's; on
 * the placing screen the card is the way off, and `‹ Cancel` is the other. `disabled` holds the
 * action while the map is too far out to keep the point (`preciseEnough`, domain/pickerMap.ts):
 * dimmed rather than hidden, so the diver sees what the button will do once they zoom in.
 *
 * It stands on the map's bottom edge, clear of the device's safe area (`bottomInset`), absolutely, so
 * the map keeps its size when the card comes and goes — a map that shrank under a card would move
 * every mark on it.
 */
export function MapPickCard({
  scheme,
  name,
  meta,
  action,
  onAction,
  onClose,
  disabled = false,
  bottomInset,
}: {
  scheme: ColorScheme;
  name: string;
  meta: string | null;
  action: string;
  onAction: () => void;
  onClose?: () => void;
  disabled?: boolean;
  bottomInset: number;
}) {
  const styles = makeStyles(scheme);
  return (
    <View style={[styles.mapPickCard, { paddingBottom: sheetBottomInset(bottomInset, FOOT) }]}>
      <View style={styles.mapPickCardHead}>
        <View style={styles.mapPickCardText}>
          <Text style={styles.mapPickCardName}>{name}</Text>
          {meta !== null && <Text style={styles.mapPickCardMeta}>{meta}</Text>}
        </View>
        {onClose !== undefined && (
          <Pressable style={pressedStyle(styles, 'dim', styles.mapPickCardClose)} onPress={onClose} accessibilityRole="button" accessibilityLabel={t('common.close')}>
            <Text style={styles.mapPickCardCloseLabel}>{t('common.close')}</Text>
          </Pressable>
        )}
      </View>
      <Pressable
        style={pressedStyle(styles, 'dim', [styles.action, disabled && styles.mapPickCardWaiting])}
        onPress={onAction}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel={action}
        accessibilityState={{ disabled }}
      >
        <Text style={styles.actionLabel}>{action}</Text>
      </Pressable>
    </View>
  );
}
