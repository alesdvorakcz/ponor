import { type RefObject } from 'react';
import { type TextInputInstance } from 'react-native';

import type { CaretAtEnd } from './caretAtEnd';

/** How a press ends: a mouse and a tap with `mouseup`, a finger held on the field with one of the
 * others, since it focuses without any mouse event. */
const RELEASES = ['mouseup', 'pointerup', 'pointercancel'] as const;

/**
 * The browser's half of `caretAtEnd.ts` (#154): its input is an `<input>`, which says nothing when a
 * press places the caret, so it is asked, a frame after the focus. **A press still held down then is
 * waited out**: it may be the beginning of a drag over the value, and a caret moved under it leaves
 * nothing selected. **The release is listened for from the focus on**, not from that frame: a tap sends
 * its focus and its release in one go, before any frame, and Chrome calls the field `:active` for a
 * moment after both. An address field (`type="email"`) does not tell where its caret is and is left as
 * it is.
 */
export function useCaretAtEnd(input: RefObject<TextInputInstance | null>): CaretAtEnd {
  const field = () => input.current as unknown as HTMLInputElement | null;
  const settle = () => {
    const node = field();
    if (node === null || node.ownerDocument.activeElement !== node) return;
    if (node.selectionStart === 0 && node.selectionEnd === 0 && node.value !== '') {
      node.setSelectionRange(node.value.length, node.value.length);
    }
  };
  return {
    onFocus: () => {
      const page = field()?.ownerDocument;
      if (page === undefined) return;
      let released = false;
      let waiting = false;
      const stop = () => RELEASES.forEach((type) => page.removeEventListener(type, release, { capture: true }));
      const release = () => {
        released = true;
        stop();
        // A frame later again: the browser is still answering the release itself.
        if (waiting) requestAnimationFrame(settle);
      };
      RELEASES.forEach((type) => page.addEventListener(type, release, { capture: true }));
      requestAnimationFrame(() => {
        if (!released && field()?.matches(':active') === true) {
          waiting = true;
          return;
        }
        stop();
        settle();
      });
    },
    onSelectionChange: () => {},
  };
}
