import { StyleSheet } from 'react-native';

import { pressedStyle, type PressGround } from './pressed';
import { themeFor } from './resolve';
import { makeStyles } from './styles';

const styles = makeStyles('dark');
const theme = themeFor('dark');
const base = { padding: 3 };
const flat = (s: unknown) => StyleSheet.flatten(s as never);
const state = (pressed: boolean) => ({ pressed, hovered: false });

const fills: Record<PressGround, object> = {
  row: { backgroundColor: theme.surface },
  card: { backgroundColor: theme.border },
  pill: { backgroundColor: theme.surface },
  dim: { opacity: 0.7 },
};

it.each(['row', 'card', 'pill', 'dim'] as const)('%s: base alone at rest, its fill while pressed', (ground) => {
  const style = pressedStyle(styles, ground, base);
  expect(flat(style(state(false)))).toEqual(base);
  expect(flat(style(state(true)))).toEqual({ ...base, ...fills[ground] });
});

// A row held through another press composes its own state (`DateTimeField`): it reads `pressed`
// alone, so the caller need not invent `hovered`, which react-native-web's types (CI's
// `expo-env.d.ts`) add to `PressableStateCallbackType`.
it('reads only pressed, so a composed hold needs nothing else', () => {
  const held: Parameters<ReturnType<typeof pressedStyle>>[0] = { pressed: true };
  expect(flat(pressedStyle(styles, 'row', base)(held))).toEqual({ ...base, ...fills.row });
});
