import { Pressable, Text, View } from 'react-native';

import { type PlaceState } from '../../domain/placeState';
import { type PlaceKind } from '../../domain/placePicker';
import { SUPPORT_EMAIL } from '../../domain/support';
import { t } from '../../i18n';
import { pressedStyle } from '../../theme/pressed';
import { type ColorScheme } from '../../theme/tokens';
import { useStyles } from '../../theme/useStyles';

/**
 * **Where a diver's own place stands, on its page** (#54, strip 3's pick A): `NoticeCard`'s surface
 * without the ink ring, under the name — a title and one sentence, and by state:
 *
 * - *In review* — the sentence only; the top row's *Edit* is the way to change it.
 * - *Only yours* — *Share with the community*. Quiet (0.35, and not pressable) while the place has
 *   no position, with what it waits for under it in ink: nobody can find a place nobody can locate.
 * - *Not added* — the sentence, and the admin's note as written when there is one. No button: the
 *   decision stands, and the place stays the diver's.
 *
 * A suspended diver's *Share* (#57) is quiet the same way, with the suspended line in ink ahead of any
 * position reason: the server would keep the place private whatever they pressed.
 *
 * A public place has no card, so `state` excludes it; the page decides whether to draw one.
 */
export function PlaceStateCard({
  scheme,
  kind,
  state,
  hasPosition,
  suspended,
  rejectionNote,
  onShare,
}: {
  scheme: ColorScheme;
  kind: PlaceKind;
  state: Exclude<PlaceState, 'public'>;
  hasPosition: boolean;
  /** Sharing is off for the account (#57): *Share* is quiet, and the line says why. */
  suspended: boolean;
  rejectionNote: string | null;
  onShare: () => void;
}) {
  const styles = useStyles(scheme);
  const canShare = hasPosition && !suspended;
  const note = state === 'notAdded' && rejectionNote !== null && rejectionNote.trim() !== '' ? rejectionNote : null;
  return (
    <View style={styles.placeStateCard}>
      <View style={styles.placeStateCardBox}>
        <Text style={styles.placeStateCardTitle}>{t(`placeState.title.${state}`)}</Text>
        <Text style={styles.placeStateCardText}>{t(`placeState.text.${kind}.${state}`)}</Text>
        {state === 'onlyYours' && (
          <>
            <Pressable
              // On the card's `surface`, so held it fills `border` (#5): a `surface` fill would not show.
              style={pressedStyle(styles, 'card', [styles.placeStateCardButton, !canShare && styles.placeStateCardButtonQuiet])}
              onPress={onShare}
              disabled={!canShare}
              accessibilityRole="button"
              accessibilityLabel={t('placeState.share')}
              accessibilityState={{ disabled: !canShare }}
            >
              <Text style={styles.placeStateCardButtonLabel}>{t('placeState.share')}</Text>
            </Pressable>
            {suspended ? (
              <Text style={styles.placeStateCardWhy}>{t('newPlace.sharing.suspended', { address: SUPPORT_EMAIL })}</Text>
            ) : (
              !hasPosition && <Text style={styles.placeStateCardWhy}>{t(`placeState.shareNeedsPosition.${kind}`)}</Text>
            )}
          </>
        )}
        {note !== null && (
          <View style={styles.placeStateCardNote}>
            <Text style={styles.placeStateCardNoteLabel}>{t('placeState.ourNote')}</Text>
            <Text style={styles.placeStateCardText}>{note}</Text>
          </View>
        )}
      </View>
    </View>
  );
}
