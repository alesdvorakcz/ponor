import { type ViewProps } from 'react-native';

/**
 * **What lies under something and is still laid out** (#143): the Dives list under a dive that stayed
 * open, and the pages under the open rail. Both keep their place and everything in them, and nobody
 * reaches them: not a finger, not a screen reader, and in a browser not the Tab key, which walks
 * through `pointerEvents` and `aria-hidden` alike. `inert` is the browser's own word for that; React
 * Native has no such prop and its types do not know it, so it is said only while it is true.
 */
export function coveredProps(covered: boolean): ViewProps {
  return {
    pointerEvents: covered ? 'none' : 'auto',
    accessibilityElementsHidden: covered,
    importantForAccessibility: covered ? 'no-hide-descendants' : 'auto',
    'aria-hidden': covered,
    ...({ inert: covered || undefined } as object),
  };
}
