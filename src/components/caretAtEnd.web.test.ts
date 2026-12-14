import { renderHook } from '@testing-library/react-native';
import { type RefObject } from 'react';
import { type TextInputInstance } from 'react-native';

import { useCaretAtEnd } from './caretAtEnd.web';

// The browser's version, asked by its own name: Jest resolves the phone's otherwise.
async function focusOn(start: number | null, end: number | null, value = 'Petr N.', held = false) {
  const releases: (() => void)[] = [];
  const node = {
    value,
    selectionStart: start,
    selectionEnd: end,
    setSelectionRange: jest.fn(),
    // `:active` is the browser's word for a press still held on the field.
    matches: (selector: string) => selector === ':active' && held,
    ownerDocument: {
      activeElement: null as unknown,
      addEventListener: (type: string, run: () => void) => {
        if (type === 'mouseup') releases.push(run);
      },
    },
  };
  node.ownerDocument.activeElement = node;
  const { result } = await renderHook(() => useCaretAtEnd({ current: node } as unknown as RefObject<TextInputInstance | null>));
  const atFrame = (run: () => void) => {
    const frame = jest.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((step) => {
      step(0);
      return 0;
    });
    run();
    frame.mockRestore();
  };
  atFrame(() => result.current.onFocus());
  return { node, moves: node.setSelectionRange.mock.calls, release: () => atFrame(() => releases.splice(0).forEach((run) => run())) };
}

it('puts a caret that landed before the value after it', async () => {
  expect((await focusOn(0, 0)).moves).toEqual([[7, 7]]);
});

// Inside the value; the whole value, as the Tab key selects it; nothing to stand after; and an address
// field, which does not say.
it.each([
  [3, 3, 'Petr N.'],
  [0, 7, 'Petr N.'],
  [0, 0, ''],
  [null, null, 'a@b.cz'],
])('leaves %p–%p of %p alone', async (start, end, value) => {
  expect((await focusOn(start, end, value)).moves).toEqual([]);
});

// A drag over the value begins with the very press that focuses the field, in the empty part left of it.
// Moved under the drag, the caret took the selection's beginning with it and nothing was selected.
describe('while the mouse is still down', () => {
  it('waits for the press to end', async () => {
    const { moves, release } = await focusOn(0, 0, '200', true);
    expect(moves).toEqual([]);
    release();
    expect(moves).toEqual([[3, 3]]);
  });

  it('leaves what the drag selected', async () => {
    const { node, moves, release } = await focusOn(0, 0, '200', true);
    node.selectionEnd = 3;
    release();
    expect(moves).toEqual([]);
  });

  it('leaves a field the diver has left meanwhile', async () => {
    const { node, moves, release } = await focusOn(0, 0, '200', true);
    node.ownerDocument.activeElement = null;
    release();
    expect(moves).toEqual([]);
  });
});
