import { Pressable, Text, View } from 'react-native';

import { t } from '../i18n';
import { pressedStyle } from '../theme/pressed';
import { sheetBottomInset } from '../theme/styles';
import { type ColorScheme } from '../theme/tokens';
import { useStyles } from '../theme/useStyles';
import { ActionButton } from './ActionButton';
import { RowMark } from './RowMark';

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
 * The list's card (#161) may also carry the place's `description` (four lines at most) and two rows
 * that open something: `onPage` (*See its page ›*) and `onMap` (*Show on map ›*). Each shows only
 * with its handler, so the map's own cards are as they were.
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
  description,
  onPage,
  onMap,
}: {
  scheme: ColorScheme;
  name: string;
  meta: string | null;
  action: string;
  onAction: () => void;
  onClose?: () => void;
  disabled?: boolean;
  bottomInset: number;
  description?: string | null;
  onPage?: () => void;
  onMap?: () => void;
}) {
  const styles = useStyles(scheme);
  const hasBody = (description != null && description !== '') || onPage !== undefined || onMap !== undefined;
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
      {hasBody && (
        <View style={styles.mapPickCardBody}>
          {description != null && description !== '' && (
            <Text style={styles.mapPickCardDescription} numberOfLines={4}>
              {description}
            </Text>
          )}
          {onPage !== undefined && (
            <Pressable style={pressedStyle(styles, 'row', styles.mapPickCardLink)} onPress={onPage} accessibilityRole="button">
              <Text style={styles.allRowLabel}>{t('picker.seeItsPage')}</Text>
              <RowMark kind="page" scheme={scheme} />
            </Pressable>
          )}
          {onMap !== undefined && (
            <Pressable style={pressedStyle(styles, 'row', styles.mapPickCardLink)} onPress={onMap} accessibilityRole="button">
              <Text style={styles.allRowLabel}>{t('picker.showOnMap')}</Text>
              <RowMark kind="page" scheme={scheme} />
            </Pressable>
          )}
        </View>
      )}
      <ActionButton kind="primary" label={action} onPress={onAction} running={false} unavailable={disabled} scheme={scheme} />
    </View>
  );
}
