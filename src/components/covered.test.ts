import { coveredProps } from './covered';

// Laid out and reachable by nobody: not a finger, not a screen reader, and in a browser not the Tab
// key, which `pointerEvents` and `aria-hidden` both let through (found in review of #143).
it('takes what lies under something out of every reach', () => {
  expect(coveredProps(true)).toEqual({
    pointerEvents: 'none',
    accessibilityElementsHidden: true,
    importantForAccessibility: 'no-hide-descendants',
    'aria-hidden': true,
    inert: true,
  });
});

// `inert={false}` is not said at all: React Native has no such prop, and a browser needs none.
it('leaves everything else alone', () => {
  expect(coveredProps(false)).toEqual({
    pointerEvents: 'auto',
    accessibilityElementsHidden: false,
    importantForAccessibility: 'auto',
    'aria-hidden': false,
    inert: undefined,
  });
});
