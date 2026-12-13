import { fireEvent, render } from '@testing-library/react-native';
import { useContext, useEffect } from 'react';
import { ScrollView, Text, type ViewInstance } from 'react-native';

import { makeStyles } from '../theme/styles';
import { caretLine, FormRevealContext, RevealingScrollView, REVEAL_MARGIN, revealOffset, type KeepInView } from './FormReveal';

// The arithmetic `RevealingScrollView` scrolls by, in content coordinates: `field` is where the
// focused field (card and list together) sits in the form, `view` is the part of the form the
// diver can see — its scroll offset and its height, which shrinks while the keyboard is up.

const view = (offset: number, height: number) => ({ offset, height });
const field = (top: number, bottom: number) => ({ top, bottom });

it('leaves a field alone when the whole of it is already in view', () => {
  expect(revealOffset(field(100, 200), view(0, 400))).toBeNull();
});

// The case found on a phone: a list growing under the keyboard. Just enough to bring its last
// row above the edge — not a jump that throws the field to the top of the screen.
it('scrolls up just far enough to bring the bottom of a field above the visible edge', () => {
  expect(revealOffset(field(300, 520), view(0, 400))).toBe(520 - 400 + REVEAL_MARGIN);
});

it('scrolls back to a field whose top has gone above the visible edge', () => {
  expect(revealOffset(field(100, 160), view(300, 400))).toBe(100 - REVEAL_MARGIN);
});

// The canvas's rule is that suggestions fit above the keyboard. When the list is taller than
// the whole visible half, it cannot — so the field goes to the top, and the list runs down from
// it as far as it can, rather than the field itself being scrolled out of sight to show rows.
it('puts a field taller than the visible area at the top, so its list runs down from it', () => {
  expect(revealOffset(field(300, 900), view(0, 400))).toBe(300 - REVEAL_MARGIN);
  expect(revealOffset(field(300, 900), view(300 - REVEAL_MARGIN, 400))).toBeNull();
});

it('never asks to scroll above the top of the form', () => {
  expect(revealOffset(field(4, 60), view(200, 400))).toBe(0);
});

// Before the scroll has been laid out it has no height, and every field would look out of
// view; scrolling on that would throw the form about on first render.
it('does nothing until the visible area has a height', () => {
  expect(revealOffset(field(300, 520), view(0, 0))).toBeNull();
});

// A block of text (issue #136) is different from a list: what the diver is looking at is the line the
// caret stands on, so a note taller than the visible half follows the caret instead of showing its
// first lines over and over.
it('follows the caret in a block taller than the visible area', () => {
  // Typing at the end: the caret's line is lifted just clear of the edge.
  expect(revealOffset(field(300, 900), view(0, 400), field(860, 882))).toBe(882 - 400 + REVEAL_MARGIN);
  // Going back up to a line above the visible part: just far enough down.
  expect(revealOffset(field(300, 900), view(480, 400), field(340, 362))).toBe(340 - REVEAL_MARGIN);
  // A line already in view moves nothing, wherever the block's own top and bottom are.
  expect(revealOffset(field(300, 900), view(480, 400), field(600, 622))).toBeNull();
});

it('still shows the whole of a block that fits, wherever its caret is', () => {
  expect(revealOffset(field(300, 520), view(0, 400), field(340, 362))).toBe(520 - 400 + REVEAL_MARGIN);
});

// The focus arrives a moment before the caret's place does. Going to the top of a long note in
// between would carry the diver away from the line they just pressed.
it('stays put in a block too tall to fit until it knows where the caret is', () => {
  expect(revealOffset(field(300, 900), view(480, 400), null)).toBeNull();
});

// The platform lays the block's text out and says where each line is; the caret is an index into it.
describe('the line the caret stands on', () => {
  const END = '\u200b';
  const lines = (...texts: string[]) => texts.map((text, i) => ({ text, y: i * 22, height: 22 }));

  it('is the line that holds the caret’s index', () => {
    const laid = lines('a wall and ', 'a cave', END);
    laid[1]!.text += END;
    laid.pop();
    expect(caretLine(laid, 'a wall and a cave', 3)).toEqual({ top: 0, height: 22 });
    // A wrapped line's end is the next one's start, which is where iOS draws the caret.
    expect(caretLine(laid, 'a wall and a cave', 11)).toEqual({ top: 22, height: 22 });
    expect(caretLine(laid, 'a wall and a cave', 17)).toEqual({ top: 22, height: 22 });
  });

  it('is the empty last line after a press of return', () => {
    expect(caretLine(lines('a wall\n', END), 'a wall\n', 7)).toEqual({ top: 22, height: 22 });
    expect(caretLine(lines(END), '', 0)).toEqual({ top: 0, height: 22 });
  });

  // Japanese, or a pasted address: a run with no spaces goes over many lines, and the caret is on one.
  it('is found inside a run without spaces', () => {
    const run = 'x'.repeat(280);
    const laid = lines(...Array.from({ length: 7 }, (_, i) => run.slice(i * 40, i * 40 + 40)), END);
    expect(caretLine(laid, run, 5)).toEqual({ top: 0, height: 22 });
    expect(caretLine(laid, run, 95)).toEqual({ top: 44, height: 22 });
  });

  // The lines come a moment after the text, so for that moment they are another text's.
  it('is not told by the lines of another text', () => {
    expect(caretLine(lines(`a wall${END}`), 'a wall!', 7)).toBeNull();
    expect(caretLine([], 'a wall', 2)).toBeNull();
  });
});

// React Native for iOS cuts a scroll off at the end of the content as the scroll's CURRENT height
// makes it, and while the keyboard slides in that height is still the old, taller one: a field near
// the end of a form was asked up by 130 pt and went 4 (issue #136). The pages end further below
// their last field than the margin asks for, so without that cut a reveal still never goes past the
// end.
it('lets a reveal go the whole way while the keyboard is still sliding in', async () => {
  const t = await render(
    <RevealingScrollView>
      <Text>form</Text>
    </RevealingScrollView>,
  );
  const scroll = t.root?.queryAll((n) => n.props.scrollToOverflowEnabled !== undefined, { includeSelf: true })[0];
  expect(scroll?.props.scrollToOverflowEnabled).toBe(true);
  const styles = makeStyles('light');
  expect(styles.formScrollContent.paddingBottom).toBeGreaterThanOrEqual(REVEAL_MARGIN);
  expect(styles.newPlaceContent.paddingBottom).toBeGreaterThanOrEqual(REVEAL_MARGIN);
});

// Without a provider a field's request goes nowhere, so a FormField outside a revealing scroll
// is exactly what it was. Inside one, the request reaches the scroll.
it('hands the fields inside it a real request, where outside one they get the inert default', async () => {
  const seen: unknown[] = [];
  function Probe() {
    seen.push(useContext(FormRevealContext));
    return <Text>probe</Text>;
  }
  await render(<Probe />);
  await render(
    <RevealingScrollView>
      <Probe />
    </RevealingScrollView>,
  );
  expect(seen).toHaveLength(2);
  expect(seen[1]).not.toBe(seen[0]);
});

// From a field's request to the scroll, with nodes of known places for the platform's: what the two
// causes of #136 broke was this road, not the sums on it.
describe('what the scroll does with a request', () => {
  const at = (top: number, height: number) =>
    ({ measureLayout: (_to: unknown, done: (x: number, y: number, w: number, h: number) => void) => done(0, top, 300, height) }) as unknown as ViewInstance;
  const scrollMethods = () => (ScrollView as unknown as { prototype: Record<'getInnerViewRef' | 'scrollTo', jest.Mock> }).prototype;

  async function asked(caret?: ViewInstance | null): Promise<unknown[]> {
    const { getInnerViewRef, scrollTo } = scrollMethods();
    getInnerViewRef.mockReturnValue({});
    scrollTo.mockClear();
    const seen: KeepInView[] = [];
    function Probe() {
      const keep = useContext(FormRevealContext);
      useEffect(() => {
        seen.push(keep);
      });
      return null;
    }
    const t = await render(
      <RevealingScrollView>
        <Probe />
      </RevealingScrollView>,
    );
    const scroll = t.container.queryAll((n) => n.props.scrollToOverflowEnabled === true)[0];
    if (!scroll || !seen[0]) throw new Error('no scroll, or no request to make');
    await fireEvent(scroll, 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 300, height: 400 } } });
    await fireEvent(scroll, 'scroll', { nativeEvent: { contentOffset: { x: 0, y: 480 } } });
    // A block from 300 to 1000: taller than the 400 in view.
    if (caret === undefined) seen[0](at(300, 700), true);
    else seen[0](at(300, 700), true, caret);
    getInnerViewRef.mockReset();
    return scrollTo.mock.calls.map(([to]) => to);
  }

  it('follows the caret it was handed', async () => {
    expect(await asked(at(940, 22))).toEqual([{ y: 962 - 400 + REVEAL_MARGIN, animated: true }]);
  });

  it('stays put while the caret’s place is not known', async () => {
    expect(await asked(null)).toEqual([]);
  });

  it('shows the top of a field that has no caret to follow', async () => {
    expect(await asked()).toEqual([{ y: 300 - REVEAL_MARGIN, animated: true }]);
  });
});
