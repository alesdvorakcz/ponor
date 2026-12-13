import { useEffect, useState } from 'react';
import { Animated, Easing } from 'react-native';

import { useReduceMotion } from '../hooks/useReduceMotion';

/** The fold from end to end, in milliseconds: long enough to see where the words went. */
const FOLD_MS = 220;

/**
 * **The rail on its way between its two widths** (#143, the owner's call). `open` runs from 0, the
 * glyphs alone, to 1, the whole rail, and `moving` says whether it is running: at rest the rail is
 * drawn from its plain styles and nothing here has a say.
 *
 * **Only the diver's press moves it**, which is `whole` changing while `over`, where the rail stands
 * in this window, does not. A window that changed by itself jumps: an iPad's turn has the system's
 * own animation, and a window being dragged is already moving under the hand. Under *Reduce motion*
 * the press jumps too.
 *
 * The width is laid out and not only drawn, so a page beside the rail follows it frame by frame;
 * that is also why there is no native driver here, which cannot lay out.
 */
export function useRailMotion(whole: boolean, over: boolean): { open: Animated.Value; moving: boolean } {
  const reduce = useReduceMotion();
  const [open] = useState(() => new Animated.Value(whole ? 1 : 0));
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
      open.setValue(toValue);
      return;
    }
    // From wherever it is: a press on the way turns it back.
    const run = Animated.timing(open, { toValue, duration: FOLD_MS, easing: Easing.out(Easing.cubic), useNativeDriver: false });
    run.start(({ finished }) => {
      if (finished) setMoving(false);
    });
    return () => run.stop();
  }, [moving, open, whole]);

  return { open, moving };
}
