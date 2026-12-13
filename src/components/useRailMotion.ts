import { useEffect, useState } from 'react';
import { cancelAnimation, Easing, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { useReduceMotion } from '../hooks/useReduceMotion';

/** The fold from end to end, in milliseconds: long enough to see where the words went. */
const FOLD_MS = 220;

/**
 * **The rail on its way between its two widths** (#143, the owner's call). `open` runs from 0, the
 * glyphs alone, to 1, the whole rail, and `moving` says whether it is running, which is when the
 * rail needs both its words and its glyphs alone.
 *
 * **Only the diver's press moves it**, which is `whole` changing while `over`, where the rail stands
 * in this window, does not. A window that changed by itself jumps: an iPad's turn has the system's
 * own animation, and a window being dragged is already moving under the hand. Under *Reduce motion*
 * the press jumps too.
 *
 * The width is laid out and not only drawn, so a page beside the rail follows it frame by frame.
 * **Reanimated, and not React Native's own `Animated`**, for the same reason: that one lays out from
 * JavaScript, which at that moment is busy with the page's new width, and an iPad showed the first
 * frame and the last (measured with a list and a dive on screen).
 */
export function useRailMotion(whole: boolean, over: boolean): { open: SharedValue<number>; moving: boolean } {
  const reduce = useReduceMotion();
  const open = useSharedValue(whole ? 1 : 0);
  const [seen, setSeen] = useState({ whole, over });
  const [moving, setMoving] = useState(false);
  // React's own pattern for state derived from a changed input: an effect would be a frame late, and
  // that frame would draw the rail at the far end before it sets out.
  if (seen.whole !== whole || seen.over !== over) {
    setSeen({ whole, over });
    setMoving(seen.over === over && !reduce);
  }

  useEffect(() => {
    const toValue = whole ? 1 : 0;
    if (!moving) {
      open.set(toValue);
      return;
    }
    // From wherever it is: a press on the way turns it back.
    open.set(
      withTiming(toValue, { duration: FOLD_MS, easing: Easing.out(Easing.cubic) }, (finished) => {
        'worklet';
        if (finished) scheduleOnRN(setMoving, false);
      }),
    );
    return () => cancelAnimation(open);
  }, [moving, open, whole]);

  return { open, moving };
}
