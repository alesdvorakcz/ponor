import { StyleSheet } from 'react-native';

/** The state a `Pressable` hands its `style` function (`hovered` only on the web). */
export interface PressedState {
  pressed: boolean;
  hovered?: boolean;
}

/**
 * **The `style` a node's own Pressable was handed** (#5): a function of the pressed state
 * (`pressedStyle`, theme/pressed.ts), found up the node's fiber the way a suite finds the press
 * above a node — so a test can ask what a control draws while it is held without holding it.
 *
 * Shared rather than copied per suite, for `doubleTap`'s reason: two suites carried this
 * character for character, and a fix would have had to be found twice. Typed structurally, so it
 * imports no test library and needs no entry in either tsconfig.
 */
export function pressableStyleOf(node: object): (state: PressedState) => unknown {
  type Fiber = { memoizedProps?: { style?: unknown } | null; return: Fiber | null };
  let fiber = (node as { unstable_fiber?: Fiber }).unstable_fiber ?? null;
  for (; fiber !== null; fiber = fiber.return) {
    const style = fiber.memoizedProps?.style;
    if (typeof style === 'function') return style as (state: PressedState) => unknown;
  }
  throw new Error('no Pressable style above this node');
}

/** What a node's Pressable draws while it is held, flattened — the fill or the dim, beside its base. */
export function heldStyleOf(node: object): Record<string, unknown> {
  return (StyleSheet.flatten(pressableStyleOf(node)({ pressed: true, hovered: false }) as never) ?? {}) as Record<
    string,
    unknown
  >;
}
