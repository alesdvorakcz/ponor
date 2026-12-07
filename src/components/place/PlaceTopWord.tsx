import { useState } from 'react';
import { router } from 'expo-router';
import { Pressable, Text } from 'react-native';

import { type PlaceKind } from '../../domain/placePicker';
import { type PlaceState } from '../../domain/placeState';
import { t } from '../../i18n';
import { makeStyles } from '../../theme/styles';
import { type ColorScheme } from '../../theme/tokens';
import { ConfirmSheet } from '../ConfirmSheet';

/**
 * **The trailing word of a place's top row** (#54), where the dive detail has *Edit*: *Edit* on the
 * diver's own place that is not public yet — they may change anything until it is approved — and
 * *Suggest a correction* on a public one, which is nobody's to edit. `placeStateOf` is non-public
 * only for the viewer's own places, so the state alone says which.
 *
 * A guest cannot send a suggestion: the word opens a sheet that says so and offers sign-in.
 */
export function PlaceTopWord({
  scheme,
  kind,
  id,
  state,
  signedIn,
}: {
  scheme: ColorScheme;
  kind: PlaceKind;
  id: string;
  state: PlaceState;
  signedIn: boolean;
}) {
  const styles = makeStyles(scheme);
  const [guestSheet, setGuestSheet] = useState(false);
  const suggesting = state === 'public';
  const label = t(suggesting ? 'place.suggest' : 'place.edit');
  const press = () => {
    if (!suggesting) router.push(`/${kind}/${id}/edit`);
    else if (signedIn) router.push(`/${kind}/${id}/suggest`);
    else setGuestSheet(true);
  };
  return (
    <>
      <Pressable style={styles.detailAction} onPress={press} accessibilityRole="button" accessibilityLabel={label}>
        <Text style={styles.detailActionLabel}>{label}</Text>
      </Pressable>
      <ConfirmSheet
        scheme={scheme}
        visible={guestSheet}
        line={t('suggest.guestSheet')}
        actionLabel={t('accountOffer.action')}
        onAction={() => router.push('/account')}
        onClose={() => setGuestSheet(false)}
      />
    </>
  );
}
