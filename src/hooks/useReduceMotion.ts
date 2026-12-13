import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';

/**
 * **Whether the person asked the system for less motion** (*Reduce motion* on iOS and Android, the
 * `prefers-reduced-motion` setting in a browser). Read once when the component mounts and kept
 * current through `reduceMotionChanged`, so a ring that is turning stops when the setting is
 * switched on and nothing has to be remounted. False until the first answer, so the first frame
 * turns; the answer follows within a tick.
 */
export function useReduceMotion(): boolean {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    let alive = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((on) => {
      if (alive) setReduce(on);
    });
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduce);
    return () => {
      alive = false;
      subscription.remove();
    };
  }, []);
  return reduce;
}
