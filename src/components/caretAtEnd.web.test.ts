import { renderHook } from '@testing-library/react-native';
import { type RefObject } from 'react';
import { type TextInputInstance } from 'react-native';

import { useCaretAtEnd } from './caretAtEnd.web';

let frames: FrameRequestCallback[] = [];
beforeEach(() => {
  frames = [];
  jest.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((step) => frames.push(step));
});
afterEach(() => jest.restoreAllMocks());
const frame = () => frames.splice(0).forEach((step) => step(0));

// The browser's version, asked by its own name: Jest resolves the phone's otherwise.
async function field(start: number | null, end: number | null, value = 'Petr N.') {
  const page = new EventTarget() as EventTarget & { activeElement: unknown };
  const node = {
    value,
    selectionStart: start,
    selectionEnd: end,
    setSelectionRange: jest.fn(),
    // `:active` is the browser's word for a press on the field.
    pressed: false,
    matches: (selector: string) => selector === ':active' && node.pressed,
    ownerDocument: page,
  };
  page.activeElement = node;
  const { result } = await renderHook(() => useCaretAtEnd({ current: node } as unknown as RefObject<TextInputInstance | null>));
  return {
    node,
    moves: node.setSelectionRange.mock.calls,
    focus: () => result.current.onFocus(),
    release: (type = 'mouseup') => page.dispatchEvent(new Event(type)),
  };
}

it('puts a caret that landed before the value after it', async () => {
  const { focus, moves } = await field(0, 0);
  focus();
  frame();
  expect(moves).toEqual([[7, 7]]);
});

// Inside the value; the whole value, as the Tab key selects it; nothing to stand after; and an address
// field, which does not say.
it.each([
  [3, 3, 'Petr N.'],
  [0, 7, 'Petr N.'],
  [0, 0, ''],
  [null, null, 'a@b.cz'],
])('leaves %p–%p of %p alone', async (start, end, value) => {
  const { focus, moves } = await field(start, end, value);
  focus();
  frame();
  expect(moves).toEqual([]);
});

// A drag over the value begins with the very press that focuses the field, in the empty part left of it.
// Moved under the drag, the caret took the selection's beginning with it and nothing was selected.
describe('while the mouse is still down', () => {
  const pressed = async () => {
    const it = await field(0, 0, '200');
    it.node.pressed = true;
    it.focus();
    frame();
    return it;
  };

  // A finger held on the field focuses it with no mouse event at all, and then only lets go.
  it.each(['mouseup', 'pointerup', 'pointercancel'])('waits for the press to end with %s', async (type) => {
    const { moves, release } = await pressed();
    expect(moves).toEqual([]);
    release(type);
    frame();
    expect(moves).toEqual([[3, 3]]);
  });

  it('leaves what the drag selected', async () => {
    const { node, moves, release } = await pressed();
    node.selectionEnd = 3;
    release();
    frame();
    expect(moves).toEqual([]);
  });

  it('leaves a field the diver has left meanwhile', async () => {
    const { node, moves, release } = await pressed();
    node.ownerDocument.activeElement = null;
    release();
    frame();
    expect(moves).toEqual([]);
  });

  it('answers one release, not the next press too', async () => {
    const { moves, release } = await pressed();
    release('pointerup');
    release('mouseup');
    frame();
    release('pointerup');
    release('mouseup');
    frame();
    expect(moves).toEqual([[3, 3]]);
  });
});

// A tap sends the focus, the release and the click in one go, all before the frame, and Chrome calls the
// field `:active` for a moment longer.
it('does not wait for a tap that is already over', async () => {
  const { node, focus, moves, release } = await field(0, 0, '200');
  node.pressed = true;
  focus();
  release();
  frame();
  expect(moves).toEqual([[3, 3]]);
  // A later press at the very start is meant, and nothing may be left listening for its release.
  release();
  frame();
  expect(moves).toEqual([[3, 3]]);
});
