import { type RefObject } from 'react';
import { type TextInputInstance } from 'react-native';

import type { CaretAtEnd } from './caretAtEnd';

/**
 * The browser's half of `caretAtEnd.ts` (#154): its input is an `<input>`, which says nothing when a
 * press places the caret, so it is asked once the press that focused it is over. An address field
 * (`type="email"`) does not tell where its caret is and is left as it is.
 */
export function useCaretAtEnd(input: RefObject<TextInputInstance | null>): CaretAtEnd {
  return {
    onFocus: () => {
      requestAnimationFrame(() => {
        const node = input.current as unknown as HTMLInputElement | null;
        if (node !== null && node.selectionStart === 0 && node.selectionEnd === 0 && node.value !== '') {
          node.setSelectionRange(node.value.length, node.value.length);
        }
      });
    },
    onSelectionChange: () => {},
  };
}
