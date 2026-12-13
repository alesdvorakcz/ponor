import { type ViewStyle } from 'react-native';

import { useWideLayout } from '../hooks/useWideLayout';
import { type Styles } from '../theme/styles';

/**
 * **What slides up from the bottom of a phone is a card in the middle of a wide window** (#143, §0.6):
 * the ⋯ menu, a field's explanation, the map's layers, the pairing of a gas and the confirm sheet.
 * Each composes this last on its own frame; its words and buttons are the same either way, and so
 * are its two ways out, the scrim and *Cancel* (and Esc in a browser, `Modal`'s own).
 */
export function useSheetCard(styles: Styles): ViewStyle | undefined {
  return useWideLayout() ? styles.sheetCard : undefined;
}
