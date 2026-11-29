import { render, type RenderOptions, type RenderResult } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

/**
 * **`render`, inside the gesture root the app itself renders everything inside** (#86).
 *
 * react-native-gesture-handler 3 throws in development — and a Jest run is development — when a
 * `GestureDetector` renders with no `GestureHandlerRootView` above it. The app has exactly one,
 * in `src/app/_layout.tsx`, so every screen is always under it; a test rendering a screen or a
 * component on its own is not, and the depth profile's scrub gesture (the app's only gesture)
 * takes the render down. Wrapping here puts the test where the app puts the component, rather
 * than switching the library's check off.
 *
 * A caller's own `wrapper` still wins, so a test that needs a provider of its own can pass it
 * and is responsible for the root inside it.
 */
export function renderInGestureRoot(ui: ReactElement, options?: RenderOptions) {
  return render(ui, { wrapper: GestureRoot, ...options });
}

/** Names the root this module wraps a render in, so `renderedRoot` can see past it. */
export const GESTURE_ROOT_TEST_ID = 'test-gesture-root';

function GestureRoot({ children }: { children: ReactElement }) {
  return <GestureHandlerRootView testID={GESTURE_ROOT_TEST_ID}>{children}</GestureHandlerRootView>;
}

/**
 * **The root of what a test rendered, with the gesture root taken off.** Under
 * `renderInGestureRoot`, `t.root` is the root's own `View` — styled `flex: 1` by the library, not
 * by the app's sheet — and the element the test asked for sits inside it. This hands back that
 * element, which is what `t.root` was before the root was there; for a plain `render` it is
 * `t.root` unchanged. The root itself is the app's frame, drawn once in `_layout.tsx` for every
 * screen, and belongs to no screen a test is asking about.
 */
export function renderedRoot(t: Pick<RenderResult, 'root'>): RenderResult['root'] {
  const root = t.root;
  if (root?.props.testID !== GESTURE_ROOT_TEST_ID) return root;
  const [inner] = root.children;
  return inner === undefined || typeof inner === 'string' ? null : inner;
}
