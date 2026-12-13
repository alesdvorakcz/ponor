import { renderHook } from '@testing-library/react-native';
import { type RefObject } from 'react';
import { type TextInputInstance } from 'react-native';

import { useCaretAtEnd } from './caretAtEnd.web';

// The browser's version, asked by its own name: Jest resolves the phone's otherwise.
async function caretAfterFocus(start: number | null, end: number | null, value = 'Petr N.') {
  const node = { value, selectionStart: start, selectionEnd: end, setSelectionRange: jest.fn() };
  const { result } = await renderHook(() => useCaretAtEnd({ current: node } as unknown as RefObject<TextInputInstance | null>));
  const frame = jest.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((run) => {
    run(0);
    return 0;
  });
  result.current.onFocus();
  frame.mockRestore();
  return node.setSelectionRange.mock.calls;
}

it('puts a caret that landed before the value after it', async () => {
  expect(await caretAfterFocus(0, 0)).toEqual([[7, 7]]);
});

// Inside the value; the whole value, as the Tab key selects it; nothing to stand after; and an address
// field, which does not say.
it.each([
  [3, 3, 'Petr N.'],
  [0, 7, 'Petr N.'],
  [0, 0, ''],
  [null, null, 'a@b.cz'],
])('leaves %p–%p of %p alone', async (start, end, value) => {
  expect(await caretAfterFocus(start, end, value)).toEqual([]);
});
