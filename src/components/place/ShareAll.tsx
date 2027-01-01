import { useState } from 'react';
import { router } from 'expo-router';
import { Text, View } from 'react-native';

import { sharePlaces } from '../../db/catalogue';
import { db } from '../../db/client';
import { useSuspended } from '../../db/useSuspended';
import { useTrusted } from '../../db/useTrusted';
import { type AddedPlace } from '../../domain/addedPlaces';
import { SUPPORT_EMAIL } from '../../domain/support';
import { t } from '../../i18n';
import { makeStyles } from '../../theme/styles';
import { type ColorScheme } from '../../theme/tokens';
import { ConfirmSheet } from '../ConfirmSheet';
import { OutlinePill } from '../OutlinePill';

/**
 * **A group's heading on the page of what the diver added, and *Share all* beside it** (#126): every place
 * only they see, sites and centres, shared with one press and one confirmation.
 *
 * It does what *Share with the community* does on one place's page (`PlaceStateSection`) and asks as that
 * does: what sharing means for this diver, checked first or public with the next sync, and for a guest why an
 * account is needed. The confirmation says how many go, and how many stay for want of a position, since
 * nobody else could find those (§5). **Not a selection** (the owner's call): whoever keeps one place back
 * shares the others from their own pages.
 *
 * `places` are the ones *all* would mean, and none where the group is not about sharing or the page does not
 * hold them all. From two up there is a button; a single place has its own.
 */
export function ShareAll({
  scheme,
  title,
  places,
  signedIn,
}: {
  scheme: ColorScheme;
  title: string;
  places: readonly AddedPlace[];
  signedIn: boolean;
}) {
  const styles = makeStyles(scheme);
  const trusted = useTrusted();
  const suspended = useSuspended();
  const [asking, setAsking] = useState(false);

  const shared = places.filter((place) => place.hasPosition);
  const staying = places.length - shared.length;
  // The suspension first, as on a place's page: a position would not help.
  const why = suspended
    ? t('newPlace.sharing.suspended', { address: SUPPORT_EMAIL })
    : shared.length === 0
      ? t('added.shareNeedsPositions')
      : null;
  const offered = places.length > 1;
  // A sync can settle the places while the question is open. It goes then, and does not come back by itself
  // when there is something to share again.
  if (asking && (!offered || why !== null)) setAsking(false);

  const heading = <Text style={styles.searchGroupTitle}>{title}</Text>;
  if (!offered) return heading;
  const line = [t(trusted ? 'added.shareTrusted' : 'added.shareChecked'), ...(staying === 0 ? [] : [t('added.shareStays', { count: staying })])].join(' ');

  return (
    <View>
      <View style={styles.searchGroupHead}>
        {heading}
        <View style={styles.searchGroupAct}>
          <OutlinePill label={t('added.shareAll')} onPress={() => setAsking(true)} scheme={scheme} disabled={why !== null} />
        </View>
      </View>
      {why !== null && <Text style={styles.searchGroupWhy}>{why}</Text>}
      <ConfirmSheet
        scheme={scheme}
        visible={asking}
        line={signedIn ? line : t('placeState.guestShare')}
        actions={[
          {
            key: 'share',
            label: signedIn ? t('added.shareAct', { count: shared.length }) : t('accountOffer.action'),
            onAction: () => {
              if (!signedIn) {
                router.push('/account');
                return;
              }
              // The rows are read live: what was written shows under *In review*, and what was not stays here.
              sharePlaces(db, shared.map(({ kind, place }) => ({ kind, id: place.id }))).catch(() => {});
            },
          },
        ]}
        onClose={() => setAsking(false)}
      />
    </View>
  );
}
