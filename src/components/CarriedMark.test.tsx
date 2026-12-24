import { render, type RenderResult } from '@testing-library/react-native';
import { StyleSheet, useWindowDimensions } from 'react-native';

import { themeFor } from '../theme/resolve';
import { makeStyles } from '../theme/styles';
import { unexpectedGraphics } from '../testing/unexpectedGraphics';
import { CarriedMark, CarriedValue, clearedAnnouncement, clearedTag, WORD_JOINER } from './CarriedMark';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ __esModule: true, default: jest.fn() }));

const textSize = (fontScale: number) =>
  (useWindowDimensions as jest.Mock).mockReturnValue({ width: 375, height: 812, scale: 3, fontScale });
beforeEach(() => textSize(1));

// Same RTL adaptation every component test in this repo notes: `render` is async and its
// `root` is a test-renderer `TestInstance` exposing `queryAll(predicate)` over HOST elements
// only — a composite component (`SymbolView` itself) never appears as its own node.
//
// `t.root` is INCLUDED in the sweep: `queryAll` walks descendants and never returns the
// instance it is called on, and this component renders the symbol as its own outermost element
// — so the one node that matters would be the one node the query could never see.
//
// The `SymbolModule` match is what separates "a real platform symbol" from "some drawn
// approximation of one": a hand-rolled glyph, a PNG or a `Text` character would never produce
// a `SymbolModule`-named host node at all, and §0.6 asks for the real thing ("drawn, not
// typed", for the reason a typed `↵` renders as tofu in a face that has no such code point).
function symbolsIn(t: RenderResult) {
  if (!t.root) return [];
  return [t.root, ...t.root.queryAll(() => true)].filter(
    (n) => typeof n.type === 'string' && n.type.includes('SymbolModule'),
  );
}

// §0.6: the mark is DRAWN. The name is asserted rather than merely "a symbol appeared",
// because a return arrow is the one thing this mark can be — an arrow pointing anywhere else
// says something different about where the value came from, and every other assertion in this
// file would pass just as well for `arrow.right`.
it('draws a real return symbol, resolved through to the native layer', async () => {
  const t = await render(<CarriedMark scheme="dark" />);
  const [symbol] = symbolsIn(t);
  expect(symbol).toBeDefined();
  expect(symbol?.props.name).toBe('return');
});

// The sheet's own 16 pt slot, and the size a caller may override for a line that is not a
// field row (the form's carried caption asks for 12 against its 11 px text). Both, side by
// side, because a component that ignored the prop would pass either one alone.
it('draws at the sheet’s 16, and at whatever a caller asks for instead', async () => {
  const standard = await render(<CarriedMark scheme="dark" />);
  expect(symbolsIn(standard)[0]?.props.size).toBe(16);

  const smaller = await render(<CarriedMark scheme="dark" size={12} />);
  expect(symbolsIn(smaller)[0]?.props.size).toBe(12);
});

// §0.1: colour encodes depth and nothing else, so this is muted ink — and §4.1 puts the
// token-to-property binding in the sheet rather than in the component, which is what
// `carriedMarkInk` is. Both themes, because a mark hard-coded to one scheme's muted ink would
// be invisible against the other's ground and this component takes `scheme` for exactly that.
it.each(['dark', 'light'] as const)('takes its ink from the %s sheet, never a literal', async (scheme) => {
  const t = await render(<CarriedMark scheme={scheme} />);
  expect(symbolsIn(t)[0]?.props.tintColor).toBe(makeStyles(scheme).carriedMarkInk.color);
  // ...and that style really is the muted token rather than something that merely differs per
  // scheme: a mark in full `fg` would out-shout the value it qualifies.
  expect(makeStyles(scheme).carriedMarkInk.color).toBe(themeFor(scheme).fgMuted);
});

it('draws nothing outside its own treatment (§0.4/§0.1)', async () => {
  const t = await render(<CarriedMark scheme="light" />);
  expect(unexpectedGraphics(t, 'light')).toHaveLength(0);
});

// The tag this module owns beside the mark. Written out here rather than imported into the
// assertion, which would compare the constant with itself: what is pinned is the form's empty
// word, the dot and the tag (#5) — the reading §0.6 asks the row for.
it('spells the cleared tag as Not set · cleared, and says only the word out loud', () => {
  expect(clearedTag()).toBe('Not set · cleared');
  expect(clearedAnnouncement()).toBe('cleared');
  // The announcement is the tag minus its typography, not a second wording that could drift
  // from it — a screen reader and a diver must be told the same thing.
  expect(clearedTag().endsWith(clearedAnnouncement())).toBe(true);
});

// --- #156: a value read back on a form row, the mark on its own first line -----------------------

describe('CarriedValue', () => {
  const styles = makeStyles('light');
  const value = (carried: boolean) => (
    <CarriedValue carried={carried} scheme="light" style={styles.formFieldPlaceName}>
      Silfra
    </CarriedValue>
  );

  // Inside the text, so a name that wraps keeps the mark at the start of its first line. A box may not
  // open a paragraph on iOS, which would then set the whole text from the leading edge. And a line may
  // break beside a box: the joiner on its other side holds it to the first word, or a long word at a large
  // text size went under the mark (seen on an iPhone SE).
  it('draws the mark in the text itself, joined to the first word', async () => {
    const t = await render(value(true));
    expect(t.root?.type).toBe('Text');
    const [first, box, joiner, last, ...more] = t.root?.children ?? [];
    expect(first).toBe(WORD_JOINER);
    expect(typeof box === 'string' ? box : StyleSheet.flatten(box?.props.style as never)).toEqual(styles.formCarriedInline);
    expect(joiner).toBe(WORD_JOINER);
    expect(last).toBe('Silfra');
    expect(more).toHaveLength(0);
    expect(symbolsIn(t).map((n) => n.props.name)).toEqual(['return']);
  });

  it('is the words alone when nothing was carried', async () => {
    const t = await render(value(false));
    expect(t.root?.children).toEqual(['Silfra']);
  });

  // The mark keeps its size while the letters grow, so it goes up with their middle.
  it.each([1, 1.5, 2])('keeps the mark level with the middle of the letters at text size %s', async (fontScale) => {
    textSize(fontScale);
    const [symbol] = symbolsIn(await render(value(true)));
    const { bottom } = StyleSheet.flatten(symbol?.parent?.props.style as never) as { bottom: number };
    expect(bottom + 16 / 2).toBeCloseTo((styles.formCarriedInline.height * fontScale) / 2);
  });

  // A browser draws the mark as a letter of its icon font, and stands an inline box on the baseline of
  // the text in it: in the box's flow the mark set it 2.5 too high. Out of it, the box stands on its edge.
  it('keeps the mark out of its box’s flow', async () => {
    const [symbol] = symbolsIn(await render(value(true)));
    expect(StyleSheet.flatten(symbol?.parent?.props.style as never)).toMatchObject({ position: 'absolute' });
  });

  it('draws nothing outside its own treatment (§0.4/§0.1)', async () => {
    textSize(2);
    expect(unexpectedGraphics(await render(value(true)), 'light')).toHaveLength(0);
  });
});
