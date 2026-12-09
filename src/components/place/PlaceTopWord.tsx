import { router } from 'expo-router';
import { Pressable, Text } from 'react-native';

import { type PlaceKind } from '../../domain/placePicker';
import { type PlaceState } from '../../domain/placeState';
import { t } from '../../i18n';
import { makeStyles } from '../../theme/styles';
import { type ColorScheme } from '../../theme/tokens';

/**
 * **The trailing word of a place's top row** (#54), where the dive detail has *Edit*: *Edit* on the
 * diver's own place that is not public yet — they may change anything until it is approved — and
 * *Suggest a correction* on a public one, which is nobody's to edit. `placeStateOf` is non-public
 * only for the viewer's own places, so the state alone says which.
 *
 * *Suggest a correction* opens the page for a guest too (#55, strip 6): their changes are their own
 * version of the place, on this phone, and the page says that suggesting them needs an account.
 */
export function PlaceTopWord({ scheme, kind, id, state }: { scheme: ColorScheme; kind: PlaceKind; id: string; state: PlaceState }) {
  const styles = makeStyles(scheme);
  const suggesting = state === 'public';
  const label = t(suggesting ? 'place.suggest' : 'place.edit');
  const press = () => router.push(`/${kind}/${id}/${suggesting ? 'suggest' : 'edit'}`);
  return (
    <Pressable style={styles.detailAction} onPress={press} accessibilityRole="button" accessibilityLabel={label}>
      <Text style={styles.detailActionLabel}>{label}</Text>
    </Pressable>
  );
}
