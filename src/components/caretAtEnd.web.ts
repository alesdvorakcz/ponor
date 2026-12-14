import { type RefObject } from 'react';
import { type TextInputInstance } from 'react-native';

import type { CaretAtEnd } from './caretAtEnd';

/**
 * The browser's half of `caretAtEnd.ts` (#154): its input is an `<input>`, which says nothing when a
 * press places the caret, so it is asked, a frame after the focus. **A mouse still held down then is
 * waited out**: the press that focused the field may be the beginning of a drag over its value, and a
 * caret moved under it leaves nothing selected. An address field (`type="email"`) does not tell where
 * its caret is and is left as it is.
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
      requestAnimationFrame(() => {
        const node = field();
        if (node === null) return;
        if (node.matches(':active')) {
          // A frame later again: the browser is still answering the release itself.
          node.ownerDocument.addEventListener('mouseup', () => requestAnimationFrame(settle), { once: true });
        } else settle();
      });
    },
    onSelectionChange: () => {},
  };
}
