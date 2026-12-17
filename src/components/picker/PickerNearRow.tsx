import { SymbolView } from 'expo-symbols';
import { Platform, Pressable, Text, View } from 'react-native';

import { type NearRefusal, type PickerLocation } from '../../hooks/usePickerLocation';
import { t } from '../../i18n';
import { pressedStyle } from '../../theme/pressed';
import { type Styles } from '../../theme/styles';
import { type ColorScheme } from '../../theme/tokens';
import { BusyRing } from '../BusyRing';
import { symbolName, type PlatformSymbol } from '../symbolName';

/** The row's trailing arrow, muted: where you are. Exported so `symbolName.test.tsx` pins its
 * Android and web name. */
export const NEAR_ROW_GLYPH: PlatformSymbol = { ios: 'location', android: 'near_me' };

/**
 * **The row that asks: *Places near you*** (#161, the picker spec's section 2) — what stands in the
 * picker's near slot, or at the end of its list, while Ponor does not know where the diver is.
 *
 * It is the *Create* row's grammar: the name in ink, a muted line under it saying what a press will
 * do, and a muted glyph trailing — the turning ring in its place while the phone answers (#153), when
 * a press asks nothing more. Each line names its own way out, so the row is never a dead control:
 *
 * - **asks** (`ask`, or a fix that did not come — `failed`): a press asks, and only a press may raise
 *   the system sheet (§0.6).
 * - **denied, or Location Services off**: the sheet will not show again on iOS, so a press opens the
 *   phone's Settings instead. **In a browser** there is no settings page to open: a denied row says
 *   where the switch is and a press asks again, which the browser answers.
 *
 * It draws nothing for the states in which Ponor knows, or is still finding out (`reading`,
 * `locating`, `on`): those are the near slot's own to draw. Where it stands is the page's to decide.
 */
export function PickerNearRow({
  location,
  onAsk,
  onOpenSettings,
  styles,
  scheme,
}: {
  location: PickerLocation;
  onAsk: () => void;
  onOpenSettings: () => void;
  styles: Styles;
  scheme: ColorScheme;
}) {
  const row = rowFor(location, onAsk, onOpenSettings);
  if (row === null) return null;
  const asking = location.state === 'asking';
  return (
    <Pressable
      style={pressedStyle(styles, 'row', styles.pickerRow)}
      onPress={row.onPress}
      accessibilityRole="button"
      accessibilityState={{ busy: asking }}
    >
      <View style={styles.pickerRowBody}>
        <Text style={styles.pickerRowName}>{t('picker.nearAskName')}</Text>
        <Text style={styles.pickerRowMeta}>{row.line}</Text>
      </View>
      {asking ? (
        <BusyRing size={18} scheme={scheme} />
      ) : (
        <SymbolView name={symbolName(NEAR_ROW_GLYPH)} size={16} tintColor={styles.pickerGlyphMuted.color} />
      )}
    </Pressable>
  );
}

/** The row's line and its press for one state, or null where the row is not drawn. */
function rowFor(
  location: PickerLocation,
  onAsk: () => void,
  onOpenSettings: () => void,
): { line: string; onPress: () => void } | null {
  switch (location.state) {
    case 'ask':
      return { line: t('picker.nearAsk'), onPress: onAsk };
    case 'asking':
      // The phone is answering: a second press asks nothing (the hook would drop it too).
      return { line: t('picker.nearAsk'), onPress: () => {} };
    case 'refused':
      return refusedRow(location.reason, onAsk, onOpenSettings);
    case 'reading':
    case 'locating':
    case 'on':
      return null;
  }
}

/** A refusal's line and press: Settings where a switch is off, another ask where none is. */
function refusedRow(
  reason: NearRefusal,
  onAsk: () => void,
  onOpenSettings: () => void,
): { line: string; onPress: () => void } {
  switch (reason) {
    case 'denied':
      return Platform.OS === 'web'
        ? { line: t('picker.nearDeniedWeb'), onPress: onAsk }
        : { line: t('picker.nearDenied'), onPress: onOpenSettings };
    case 'servicesOff':
      return { line: t('picker.nearServicesOff'), onPress: onOpenSettings };
    case 'failed':
      return { line: t('picker.nearFailed'), onPress: onAsk };
  }
}
