import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text } from 'react-native';

import { type PlaceKind } from '../../domain/placePicker';
import { type PlaceState } from '../../domain/placeState';
import { t } from '../../i18n';
import { pressedStyle } from '../../theme/pressed';
import { type ColorScheme } from '../../theme/tokens';
import { useStyles } from '../../theme/useStyles';
import { ActionsSheet, useActionsSheet } from '../ActionsSheet';
import { ConfirmSheet } from '../ConfirmSheet';
import { MoreButton } from '../MoreButton';
import { type PlatformSymbol } from '../symbolName';

/**
 * The *Suggest a correction* glyph (#57): the pencil, as *Edit* is drawn elsewhere. Exported for
 * `symbolName.test.tsx`, whose census holds every symbol the app ships to a pin by the very object
 * the app draws (#49).
 */
export const SUGGEST_GLYPH: PlatformSymbol = { ios: 'pencil', android: 'edit' };

/** The *Report this site / centre* glyph (#57): a flag. Exported for the same census. */
export const REPORT_GLYPH: PlatformSymbol = { ios: 'flag', android: 'flag' };

/**
 * **The trailing control of a place's top row** (#54, #57), where the dive detail has *Edit*:
 * *Edit* on the diver's own place that is not public yet — they may change anything until it is
 * approved — and **⋯ on a public one**, which is nobody's to edit. `placeStateOf` is non-public
 * only for the viewer's own places, so the state alone says which.
 *
 * The ⋯ opens the dive detail's own sheet (`ActionsSheet`) under the place's name and the region
 * line the page shows beneath it: *Suggest a correction* — the page opens for a guest too (#55,
 * strip 6), their changes being their own version of the place on this phone, and the page says
 * that suggesting them needs an account — and *Report this site / centre* (#57), which is the one
 * thing a guest cannot do: reports come from signed-in divers, so a guest's *Report* closes the
 * sheet and opens the sign-in sheet that *Share* already uses, as it does. The report page itself
 * is its own route (`/{kind}/{id}/report`).
 *
 * **Whatever a row leads to waits for the sheet to have gone** (`useActionsSheet`): on iOS a second
 * `Modal` asked for while the first is still fading out can be dropped, so the sign-in sheet opens
 * from the first one's `onDismiss`; the two pushes go through the same handshake so all three rows
 * behave alike.
 */
export function PlaceTopWord({
  scheme,
  barScheme = scheme,
  kind,
  id,
  state,
  name,
  region,
  signedIn,
}: {
  scheme: ColorScheme;
  /** The bar's own, which over a picture is the dark one in both themes (#267). The sheets keep the page's. */
  barScheme?: ColorScheme;
  kind: PlaceKind;
  id: string;
  state: PlaceState;
  /** The sheet's title: what the page calls the place. */
  name: string;
  /** The line the page shows under the name (region and country; a centre's country); none when it shows none. */
  region: string | null;
  signedIn: boolean;
}) {
  const styles = useStyles(barScheme);
  const sheet = useActionsSheet();
  const [asking, setAsking] = useState(false);

  if (state !== 'public') {
    const label = t('place.edit');
    return (
      <Pressable
        style={pressedStyle(styles, 'dim', styles.detailAction)}
        onPress={() => router.push(`/${kind}/${id}/edit`)}
        accessibilityRole="button"
        accessibilityLabel={label}
      >
        <Text style={styles.detailActionLabel}>{label}</Text>
      </Pressable>
    );
  }

  return (
    <>
      <MoreButton scheme={barScheme} label={t('place.moreActions')} onPress={sheet.open} />
      <ActionsSheet
        scheme={scheme}
        visible={sheet.visible}
        title={name}
        meta={region ?? undefined}
        actions={[
          {
            key: 'suggest',
            label: t('place.suggest'),
            glyph: SUGGEST_GLYPH,
            onPress: () => sheet.closeThen(() => router.push(`/${kind}/${id}/suggest`)),
          },
          {
            key: 'report',
            label: t(`report.action.${kind}`),
            glyph: REPORT_GLYPH,
            onPress: () =>
              sheet.closeThen(() => {
                if (signedIn) router.push(`/${kind}/${id}/report`);
                else setAsking(true);
              }),
          },
        ]}
        onClose={sheet.close}
        onDismiss={sheet.dismissed}
      />
      <ConfirmSheet
        scheme={scheme}
        visible={asking}
        line={t('report.guestLine')}
        actions={[{ key: 'account', label: t('accountOffer.action'), onAction: () => router.push('/account') }]}
        onClose={() => setAsking(false)}
      />
    </>
  );
}
