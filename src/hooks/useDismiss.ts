import { useEffect } from 'react';
import { BackHandler, Platform } from 'react-native';

/**
 * **The ways out of something open over a page that are no button of its own** (#143, the rail's
 * drawer): Android's Back, which must put it away and not leave the page under it, and Esc in a
 * browser. A `Modal` has both by itself; this is for what is not one. `close` may be a new function
 * on every render: the listener is moved, not missed.
 */
export function useDismiss(open: boolean, close: () => void): void {
  useEffect(() => {
    if (!open) return;
    if (Platform.OS === 'web') {
      const onKey = (event: KeyboardEvent) => {
        if (event.key === 'Escape') close();
      };
      document.addEventListener('keydown', onKey);
      return () => document.removeEventListener('keydown', onKey);
    }
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      close();
      return true;
    });
    return () => back.remove();
  }, [open, close]);
}
