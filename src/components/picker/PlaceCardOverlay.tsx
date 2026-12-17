import { useIsFocused } from 'expo-router';
import { Pressable, View } from 'react-native';

import { useDismiss } from '../../hooks/useDismiss';
import { t } from '../../i18n';
import { makeStyles } from '../../theme/styles';
import { type ColorScheme } from '../../theme/tokens';
import { MapPickCard } from '../MapPickCard';

/**
 * **A place's card over the picker's list** (#161, the picker spec's section 3): what a tap on a
 * place opens, so that two places with similar names can be told apart before one is picked. It is
 * the map's own card (`MapPickCard`) with what the list cannot say in a row: the place's
 * description, *See its page ›*, *Show on map ›* where the place has a position, and *Use this site*
 * / *Use this centre*.
 *
 * The card stands on the page's bottom edge over the list, which the sheets' scrim dims. A press on
 * the scrim shuts the card as a sheet's does: a thumb aiming at the list behind it should not have
 * to find *Close* first. The layer covers the whole page, so nothing under the card answers a press
 * while it is open, and VoiceOver reads the card and not the rows behind it. The card itself stands
 * in the page's column, which lets every press beside the card through to the scrim.
 *
 * The card is the page's own state, which the router knows nothing of, so Android's Back shuts it
 * and does not leave the page, and Esc shuts it in a browser (`useDismiss`). Both are heard only while
 * the card is open and the picker is the page on screen. The card stays up under a page pushed from it
 * (*See its page*, *Show on map*), with the picker mounted beneath, and a listener kept there would be
 * asked first and shut a card nobody can see while the page on screen did not move (`DivesScreen`'s
 * open dive, the same rule). iOS's edge swipe stays the router's and leaves the page, card and all:
 * no gesture of our own is laid over the native one.
 *
 * What each press does is the page's (`PlacePickerScreen`): this draws the card and says which was
 * pressed.
 */
export function PlaceCardOverlay({
  scheme,
  name,
  meta,
  description,
  actionLabel,
  onUse,
  onPage,
  onMap,
  onClose,
  bottomInset,
}: {
  scheme: ColorScheme;
  name: string;
  meta: string | null;
  description: string | null;
  actionLabel: string;
  onUse: () => void;
  onPage: () => void;
  /** Left out for a place with no position: a map opened on it would open on nothing. */
  onMap?: () => void;
  onClose: () => void;
  bottomInset: number;
}) {
  const styles = makeStyles(scheme);
  useDismiss(useIsFocused(), onClose);
  return (
    <View style={styles.pickerCardLayer} accessibilityViewIsModal>
      <Pressable
        // pressable-parity: scrim
        style={styles.pickerCardScrim}
        onPress={onClose}
        accessibilityRole="button"
        accessibilityLabel={t('common.close')}
      />
      <View style={styles.pickerCardColumn} pointerEvents="box-none">
        <MapPickCard
          scheme={scheme}
          name={name}
          meta={meta}
          description={description}
          action={actionLabel}
          onAction={onUse}
          onPage={onPage}
          onMap={onMap}
          onClose={onClose}
          bottomInset={bottomInset}
        />
      </View>
    </View>
  );
}
