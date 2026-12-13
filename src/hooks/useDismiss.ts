import { useEffect } from 'react';
import { BackHandler, Platform } from 'react-native';

/**
 * **Android's Back for something the router knows nothing of** (#143): what a screen holds open as its
 * own state. Back must put it away and not leave the page under it. `close` may be a new function on
 * every render, but a steady one keeps its place among the listeners, and the last to come is the
 * first to be asked. A browser's Back is the router's and is not heard here.
 */
export function useBackPress(open: boolean, close: () => void): void {
  useEffect(() => {
    // react-native-web's BackHandler writes an error to the console when it is so much as asked.
    if (!open || Platform.OS === 'web') return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      close();
      return true;
    });
    return () => back.remove();
  }, [open, close]);
}

/**
 * **The ways out of something open over a page that are no button of its own** (the rail's drawer):
 * Android's Back, and Esc in a browser. A `Modal` has both by itself; this is for what is not one.
 */
export function useDismiss(open: boolean, close: () => void): void {
  useBackPress(open, close);
  useEffect(() => {
    if (!open || Platform.OS !== 'web') return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, close]);
}
