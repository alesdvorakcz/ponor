import { useRef, type RefObject } from 'react';
import { type TextInputInstance } from 'react-native';

/** How long after the focus a report of the caret still belongs to it. The two come in one breath,
 * with a busy form's re-render at most between them; a second press takes longer than this. */
export const CARET_WITH_FOCUS_MS = 300;

export interface CaretAtEnd {
  onFocus(): void;
  /** `length` is the field's value's. */
  onSelectionChange(selection: { start: number; end: number }, length: number): void;
}

/**
 * **A press on a row puts the caret after its value** (#154, the owner's call). Values stand at the
 * row's right end, so a press in the empty part left of one lands at the nearest place the text has,
 * which is in front of it: the digits typed next went before the old ones, and backspace did nothing.
 * The platform says where the caret landed right after the focus, and a caret it put at the start is
 * moved to the end.
 *
 * Only that one report is answered. A press inside the value lands where it was aimed, so a long name
 * can still be corrected in its middle, and any later press at the very start is meant. A press on the
 * label reports nothing: the platform has already put the caret at the end.
 */
export function useCaretAtEnd(input: RefObject<TextInputInstance | null>): CaretAtEnd {
  const focusedAt = useRef<number | null>(null);
  return {
    onFocus: () => {
      focusedAt.current = Date.now();
    },
    onSelectionChange: ({ start, end }, length) => {
      const since = focusedAt.current;
      focusedAt.current = null;
      if (since === null || Date.now() - since > CARET_WITH_FOCUS_MS) return;
      if (start === 0 && end === 0 && length > 0) input.current?.setSelection(length, length);
    },
  };
}
