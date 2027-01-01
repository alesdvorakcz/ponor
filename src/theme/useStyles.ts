import { useWindowDimensions } from 'react-native';

import { LARGE_TEXT } from './largeText';
import { makeStyles, type Styles } from './styles';
import { type ColorScheme } from './tokens';

/** Whether the diver's text is large enough for a row to stack (`LARGE_TEXT`). Heard at once when it changes. */
export function useLargeText(): boolean {
  return useWindowDimensions().fontScale >= LARGE_TEXT;
}

/**
 * **`makeStyles` at the diver's text size** (#200): the sheet for a component that draws anything
 * `theme/largeText.ts` says differently at a large one, or hands its styles to one that does. At the
 * ordinary sizes it is the very sheet `makeStyles` returns.
 */
export function useStyles(scheme: ColorScheme): Styles {
  return makeStyles(scheme, useWindowDimensions().fontScale);
}
