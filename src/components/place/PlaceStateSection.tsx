import { useState } from 'react';
import { router } from 'expo-router';

import { db } from '../../db/client';
import { setPlaceSharing } from '../../db/catalogue';
import { useSuspended } from '../../db/useSuspended';
import { useTrusted } from '../../db/useTrusted';
import { type PlaceKind } from '../../domain/placePicker';
import { type PlaceState } from '../../domain/placeState';
import { t } from '../../i18n';
import { type ColorScheme } from '../../theme/tokens';
import { ConfirmSheet } from '../ConfirmSheet';
import { PlaceStateCard } from './PlaceStateCard';

/**
 * **The state card and what *Share* does** (#54), for the diver's own non-public place. *Share*
 * asks first, in a sheet that says what sharing means for this diver — checked first, or public on
 * the next sync for a trusted one — and only then writes `pending`; the push's answer decides the
 * rest, and the card re-reads the row. A guest's *Share* says why an account is needed and offers
 * sign-in: their place goes up when they have one.
 */
export function PlaceStateSection({
  scheme,
  kind,
  id,
  state,
  signedIn,
  hasPosition,
  rejectionNote,
}: {
  scheme: ColorScheme;
  kind: PlaceKind;
  id: string;
  state: Exclude<PlaceState, 'public'>;
  signedIn: boolean;
  hasPosition: boolean;
  rejectionNote: string | null;
}) {
  const trusted = useTrusted();
  const suspended = useSuspended();
  const [asking, setAsking] = useState(false);
  const line = !signedIn
    ? t('placeState.guestShare')
    : t(trusted ? `newPlace.sharing.${kind}.trusted` : `newPlace.sharing.${kind}.everyone`);
  return (
    <>
      <PlaceStateCard
        scheme={scheme}
        kind={kind}
        state={state}
        hasPosition={hasPosition}
        suspended={suspended}
        rejectionNote={rejectionNote}
        onShare={() => setAsking(true)}
      />
      <ConfirmSheet
        scheme={scheme}
        visible={asking}
        line={line}
        actions={[
          {
            key: 'share',
            label: signedIn ? t('placeState.share') : t('accountOffer.action'),
            onAction: () => {
              if (!signedIn) {
                router.push('/account');
                return;
              }
              // The write refuses a row that is no longer pending or private (the sync may have
              // settled it while the sheet was open); the card already shows the truth then, so
              // there is nothing to add to it.
              setPlaceSharing(db, kind, id, 'pending').catch(() => {});
            },
          },
        ]}
        onClose={() => setAsking(false)}
      />
    </>
  );
}
