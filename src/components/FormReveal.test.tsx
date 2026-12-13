import { render } from '@testing-library/react-native';
import { useContext } from 'react';
import { Text } from 'react-native';

import { makeStyles } from '../theme/styles';
import { caretMeasureText, FormRevealContext, RevealingScrollView, REVEAL_MARGIN, revealOffset } from './FormReveal';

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

it('measures the caret\'s line by the text up to it, finishing the word it stands in', () => {
  // The word decides where the line wraps, so a caret inside it must not cut it short.
  expect(caretMeasureText('a wall and a cave', 9)).toBe('a wall and\u200b');
  expect(caretMeasureText('a wall and a cave', 17)).toBe('a wall and a cave\u200b');
  // The zero-width space is what makes an empty last line count.
  expect(caretMeasureText('a wall\n', 7)).toBe('a wall\n\u200b');
  expect(caretMeasureText('', 0)).toBe('\u200b');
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
