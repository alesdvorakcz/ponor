import { type StyleProp, type ViewStyle } from 'react-native';

import { type Styles } from './styles';

/** What a pressable sits on: a row on `bg`, a card on `surface`, a bordered pill, or an inverted
 * control / bare glyph that dims instead of filling. */
export type PressGround = 'row' | 'card' | 'pill' | 'dim';

/**
 * **Every pressable draws a pressed state** (#5, §0.6) — one owner for the fill, so a screen names
 * the ground it sits on rather than a colour (§0.1): row → `surface`, card → `border`,
 * pill → `surface`, dim → opacity 0.7. Pass the result as a `Pressable`'s `style`.
 *
 * The result reads `pressed` and nothing else, and asks for nothing else, so a row held through
 * another press can hand it a state of its own (`{ pressed: held }`) — under react-native-web's
 * types `PressableStateCallbackType` also demands `hovered`, which no such caller has.
 */
export function pressedStyle(styles: Styles, ground: PressGround, base?: StyleProp<ViewStyle>) {
  const fills = {
    row: styles.pressedRow,
    card: styles.pressedCard,
    pill: styles.pressedPill,
    dim: styles.pressedDim,
  };
  return (state: { readonly pressed: boolean }): StyleProp<ViewStyle> => [base, state.pressed && fills[ground]];
}
