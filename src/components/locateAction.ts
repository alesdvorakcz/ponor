import { t } from '../i18n';
import { type CapsuleAction } from './ActionCapsule';
import { type PlatformSymbol } from './symbolName';

/** *Show where I am*'s glyph (#162), monochrome, through `symbolName` like every other in the app.
 * Exported so `symbolName.test.tsx` can pin its Android and web names. */
export const LOCATE_GLYPH: PlatformSymbol = { ios: 'location', android: 'near_me' };

/**
 * ***Show where I am*, as a map's capsule draws it** — one glyph, the same on all three maps (#162,
 * #159); `useLocate` (hooks/useLocate.ts) is what a press does.
 */
export function locateAction({ on, locating, onPress }: { on: boolean; locating: boolean; onPress: () => void }): CapsuleAction {
  return {
    key: 'locate',
    symbol: LOCATE_GLYPH,
    label: t('placing.showWhereIAm'),
    // Stands on while the map is on the phone's position, as a map's own locate arrow fills in:
    // §0.6's chosen-thing ink, never a colour (§0.1). Off it, absent rather than false, so a screen
    // reader hears the trigger it is and not a switch that is off (`CapsuleAction.selected`).
    selected: on ? true : undefined,
    running: locating,
    onPress,
  };
}
