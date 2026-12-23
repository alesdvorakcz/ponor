import { act, cleanup, fireEvent, render, type RenderResult } from '@testing-library/react-native';
import { createRef, useState, type Ref } from 'react';
import { Platform, StyleSheet, Text, type TextInputInstance, View } from 'react-native';

import { type Suggestion } from '../domain/suggest';
import { setActiveLanguage } from '../i18n';
import { themeFor } from '../theme/resolve';
import { makeStyles } from '../theme/styles';
import { unexpectedGraphics } from '../testing/unexpectedGraphics';
import { CARET_WITH_FOCUS_MS } from './caretAtEnd';
import { CARET_REPORT_MS, FormField, type FormFieldProps, type OfferedSuggestion } from './FormField';
import { FormRevealContext } from './FormReveal';

// Same RTL adaptation every test file in this codebase uses (DiveRow.test.tsx,
// DiveDetailScreen.test.tsx): `render` is async and its `root` is a test-renderer
// `TestInstance` exposing `queryAll(predicate)`, not `findAllByType`.
function textNodesOf(t: RenderResult) {
  return t.root ? t.root.queryAll((n) => n.type === 'Text') : [];
}

function textIn(t: RenderResult): string[] {
  return textNodesOf(t)
    .flatMap((n) => n.children)
    .filter((c): c is string => typeof c === 'string');
}

function inputsOf(t: RenderResult) {
  return t.root ? t.root.queryAll((n) => n.type === 'TextInput') : [];
}

/** Every control this component declares to a screen reader — the same query
 * DiveFormScreen.test.tsx uses, kept local per this codebase's own no-shared-test-utils
 * convention (`src/testing/` is for guards, not for three-line queries). */
function buttonsOf(t: RenderResult) {
  return t.root ? t.root.queryAll((n) => n.props?.accessibilityRole === 'button') : [];
}

// The §0.4/§0.1 guard now lives in `src/testing/unexpectedGraphics.ts` — one owner, because
// five files carried the same copy and all five were wrong in the same way: the check read
// `!style.some(known.includes)`, so one known style excused every literal beside it and
// `[styles.x, { backgroundColor: '#f00' }]` — the only shape anyone writes — passed. See that
// module and its own test for what it enforces and why the scheme is now explicit here.

it('shows the label and the current value, and labels its input for typeInto helpers', async () => {
  const t = await render(<FormField label="Site" value="Blue Hole" onChange={() => {}} scheme="light" />);
  expect(textIn(t)).toContain('Site');
  const input = inputsOf(t)[0];
  expect(input?.props.value).toBe('Blue Hole');
  // Task 6's own `typeInto` helper (m1d-task-6-brief.md) finds a field by exact
  // `accessibilityLabel` match against the field's label — this is what makes that work.
  expect(input?.props.accessibilityLabel).toBe('Site');
});

// Issue #6's figure glyphs lead a depth row's label; the label is still the row's name, and still
// what the input announces, since a glyph supplements the word and never replaces it (§0.6).
it('draws a leading mark before the label and announces the label unchanged', async () => {
  const t = await render(
    <FormField label="Max depth" value="28" onChange={() => {}} scheme="light" leading={<Text>glyph</Text>} />,
  );
  const words = textIn(t);
  expect(words.indexOf('glyph')).toBeGreaterThanOrEqual(0);
  expect(words.indexOf('glyph')).toBeLessThan(words.indexOf('Max depth'));
  expect(inputsOf(t)[0]?.props.accessibilityLabel).toBe('Max depth');
});

it("calls onChange with what the diver typed, not a stale value it already held", async () => {
  const onChange = jest.fn();
  const t = await render(<FormField label="Buddy" value="" onChange={onChange} scheme="light" />);
  const input = inputsOf(t)[0];
  if (!input) throw new Error('no TextInput found');
  fireEvent.changeText(input, 'Jana');
  expect(onChange).toHaveBeenCalledWith('Jana');
});

// Testing one field's keyboardType in isolation would pass whether or not the prop is
// actually wired — RN's own TextInput default is 'default' either way. Rendering a
// numeric and a non-numeric field side by side, and checking them against each other, is
// what proves `keyboardType` is read from THIS field's own prop rather than always being
// the same value. A real `<View>` root (not a bare `<>...</>` Fragment) is required here:
// `render().root` is literally `container.children[0]`, so two top-level siblings behind
// a Fragment would leave `root.queryAll` searching only inside the first one.
it('gives each field the keyboard it asked for, decimal-pad and whole-number apart', async () => {
  const t = await render(
    <View>
      <FormField label="Max depth" value="" onChange={() => {}} scheme="light" keyboardType="decimal-pad" />
      <FormField label="Count" value="" onChange={() => {}} scheme="light" keyboardType="number-pad" />
      <FormField label="Site" value="" onChange={() => {}} scheme="light" />
    </View>,
  );
  const [numeric, whole, text] = inputsOf(t);
  expect(numeric?.props.keyboardType).toBe('decimal-pad');
  // A field that counts whole things must not be handed the keypad with a separator on it
  // — `decimal-pad` types a comma on a Czech device, and a fractional cylinder count is
  // *contradictory* in derived.ts: it voids the dive's whole gas figure.
  expect(whole?.props.keyboardType).toBe('number-pad');
  expect(text?.props.keyboardType).not.toBe('decimal-pad');
  expect(text?.props.keyboardType).not.toBe('number-pad');
});

// #59: a community place's text has a server cap, and its field stops there. Side by side, as the
// keyboard test above, so a limit cannot pass for the input's own default.
it('stops at the length its caller asked for, and sets no limit otherwise', async () => {
  const t = await render(
    <View>
      <FormField label="Name" value="" onChange={() => {}} scheme="light" maxLength={7} />
      <FormField label="Notes" value="" onChange={() => {}} scheme="light" />
    </View>,
  );
  const [capped, free] = inputsOf(t);
  expect(capped?.props.maxLength).toBe(7);
  expect(free?.props.maxLength).toBeUndefined();
});

// DESIGN.md §0.5: "Czech runs 20-30% longer than English. Labels wrap to two lines
// rather than truncate." A long, real fixture label (matching the one `styles.ts`'s own
// `tripTitle` comment cites) with neither `numberOfLines` nor `ellipsizeMode` set is what
// lets RN's own default wrapping behaviour take over; either prop present would defeat it.
it('lets a long label wrap instead of truncating it', async () => {
  const t = await render(<FormField label="Šenkýřův lom" value="" onChange={() => {}} scheme="light" />);
  const label = textNodesOf(t).find((n) => String(n.children[0] ?? '') === 'Šenkýřův lom');
  expect(label?.props.numberOfLines).toBeUndefined();
  expect(label?.props.ellipsizeMode).toBeUndefined();
});

it('draws nothing outside its own label-and-input treatment (§0.4/§0.1)', async () => {
  const t = await render(<FormField label="Notes" value="" onChange={() => {}} scheme="light" multiline />);
  expect(unexpectedGraphics(t, 'light')).toHaveLength(0);
});

// Beyond the brief's own sample: the check above never renders a chip (`multiline`, no
// `carried`), so it cannot see whether the chip's own Views stay inside `makeStyles`
// (Task 5 brief's own explicit constraint) or reach for an inline style instead.
it('draws nothing outside its own treatment when a chip is showing either (§0.4/§0.1)', async () => {
  const t = await render(
    <FormField label="Weights" value="6" carried onChange={() => {}} scheme="light" />,
  );
  expect(unexpectedGraphics(t, 'light')).toHaveLength(0);
});

// --- #156: a carried value wears the return mark right before it, and nothing after it ---

/** That same test-renderer instance type, named so a helper can take one — `RenderResult['root']`
 * is nullable and every query here guards it before handing it on. */
type TestNode = NonNullable<RenderResult['root']>;

/** Every drawn mark under one node, matched on the host node a real `SymbolView` renders down to,
 * the same `SymbolModule` match `SearchCapsule.test.tsx` and `CarriedMark.test.tsx` use, so a drawn
 * approximation or a typed glyph standing in for it would not answer. */
function marksIn(node: TestNode | RenderResult | undefined) {
  const root = node === undefined ? undefined : 'root' in node ? (node.root ?? undefined) : node;
  return root ? root.queryAll((n) => typeof n.type === 'string' && n.type.includes('SymbolModule')) : [];
}

/** What lies over a carried value's input: the mark, and the value again, unseen. */
function carriedOver(t: RenderResult): TestNode[] {
  const styles = makeStyles('light');
  return t.root ? t.root.queryAll((n) => stylesOn(n).includes(styles.formFieldCarried)) : [];
}

it('draws the return mark on a carried row alone, and no control beside it', async () => {
  const carried = await render(<FormField label="Buddy" value="Petr N." carried onChange={() => {}} scheme="light" />);
  expect(marksIn(carried).map((n) => n.props.name)).toEqual(['return']);
  expect(buttonsOf(carried)).toHaveLength(0);

  const plain = await render(<FormField label="Buddy" value="Petr N." onChange={() => {}} scheme="light" />);
  expect(marksIn(plain)).toHaveLength(0);
  expect(carriedOver(plain)).toHaveLength(0);
});

// The input fills the row, so a mark put before it stands against the LABEL (M1h, on a device). What
// stands it by the value is the same text, unseen, in the same face, ending where the input's ends.
it.each([
  ['a name', { label: 'Buddy', value: 'Petr N.' }, ['Petr N.']],
  ['a figure and its unit', { label: 'Weights', value: '6', mono: true, unit: 'kg' }, ['6', 'kg']],
] as const)('stands the mark right before %s, by an unseen copy of it', async (_what, field, copied) => {
  const styles = makeStyles('light');
  const t = await render(<FormField {...field} carried onChange={() => {}} scheme="light" />);
  const [over, ...more] = carriedOver(t);
  if (!over || more.length > 0) throw new Error('expected one carried layer');

  // The mark first, then the value and whatever follows it on the row.
  expect(marksIn(over)).toHaveLength(1);
  const copies = over.queryAll((n) => n.type === 'Text');
  expect(copies.map((n) => n.children.at(-1))).toEqual(copied);
  const face = (n: { props?: { style?: unknown } } | undefined) => {
    const { fontFamily, fontSize, fontVariant } = StyleSheet.flatten(n?.props?.style as never) as Record<string, unknown>;
    return { fontFamily, fontSize, fontVariant };
  };
  expect(face(copies[0])).toEqual(face(inputsOf(t)[0]));
  for (const copy of copies) expect(StyleSheet.flatten(copy.props.style as never)).toMatchObject({ color: 'transparent' });

  // Laid over the slot the input and its unit stand in, and so level with them.
  expect(StyleSheet.flatten(over.props.style as never)).toMatchObject({ position: 'absolute', left: 0, right: 0, justifyContent: 'flex-end' });
  expect(stylesOn(over.parent ?? undefined)).toContain(styles.formFieldValue);
});

// An iPhone wraps a name longer than its row while the diver is not in it, and its first line then ends
// at the trailing edge with room before it: the mark opens that line (`CarriedValue`). In the field the
// name is one line again, scrolled to its caret, and fills the row; everywhere else it always is.
describe('a carried name longer than its row', () => {
  const long = 'Eva Nováková, Marko Kovač, Petr Svoboda';
  const field = (more: object = {}) => (
    <FormField label="Buddy" value={long} carried onChange={() => {}} scheme="light" {...more} />
  );
  const copyOf = (t: RenderResult) => {
    const copy = carriedOver(t)[0]?.queryAll((n) => n.type === 'Text' && n.children.includes(long))[0];
    if (!copy) throw new Error('no copy of the value');
    return copy;
  };
  const os = Platform.OS;
  afterEach(() => {
    Platform.OS = os;
  });

  it('has the mark open the first line of the wrapped copy on an iPhone', async () => {
    Platform.OS = 'ios';
    const copy = copyOf(await render(field()));
    expect(marksIn(copy)).toHaveLength(1);
    expect(copy.props.numberOfLines).toBeUndefined();
    expect(StyleSheet.flatten(copy.props.style as never)).toMatchObject({ color: 'transparent', textAlign: 'right' });
  });

  it.each([
    ['in the field', 'ios', true, {}],
    ['on Android', 'android', false, {}],
    ['in a browser', 'web', false, {}],
    ['for a figure, which never wraps', 'ios', false, { mono: true }],
  ] as const)('has it before a one-line copy %s', async (_where, platform, focused, more) => {
    Platform.OS = platform;
    const t = await render(field(more));
    if (focused) await fireEvent(inputsOf(t)[0]!, 'focus');
    const copy = copyOf(t);
    expect(copy.props.numberOfLines).toBe(1);
    expect(marksIn(copy)).toHaveLength(0);
    expect(marksIn(t)).toHaveLength(1);
  });
});

// Read twice, the copy would be a second *Petr N.*; pressed, it would keep the finger from the input.
it('keeps the copy from a finger and from a screen reader', async () => {
  const t = await render(<FormField label="Buddy" value="Petr N." carried onChange={() => {}} scheme="light" />);
  expect(carriedOver(t)[0]?.props).toMatchObject({
    pointerEvents: 'none',
    accessibilityElementsHidden: true,
    importantForAccessibility: 'no-hide-descendants',
    'aria-hidden': true,
  });
});

// A name longer than the row fills the input from its leading edge, where the mark stands.
it('keeps the mark’s place free in the input of a carried row, and takes it from no other', async () => {
  const styles = makeStyles('light');
  const carried = await render(<FormField label="Buddy" value="Petr N." carried onChange={() => {}} scheme="light" />);
  expect(stylesOn(inputsOf(carried)[0])).toContain(styles.formFieldInputCarried);
  const plain = await render(<FormField label="Buddy" value="Petr N." onChange={() => {}} scheme="light" />);
  expect(stylesOn(inputsOf(plain)[0])).not.toContain(styles.formFieldInputCarried);
});

// Nothing else on the row says where the value came from, so the input's own name does.
it('says carried to a screen reader, in the diver’s language', async () => {
  const t = await render(<FormField label="Buddy" value="Petr N." carried onChange={() => {}} scheme="light" />);
  expect(inputsOf(t)[0]?.props.accessibilityLabel).toBe('Buddy, carried');
  setActiveLanguage('cs');
  try {
    const czech = await render(<FormField label="Buddy" value="Petr N." carried onChange={() => {}} scheme="light" />);
    expect(inputsOf(czech)[0]?.props.accessibilityLabel).toBe('Buddy, převzato');
  } finally {
    await cleanup();
    setActiveLanguage('en');
  }
});

// The mark goes with the first letter typed, and the diver is in the input when it does: an input
// put somewhere else in the tree would be a new one, without the keyboard.
it('keeps the same input when the mark goes', async () => {
  const input = createRef<TextInputInstance>();
  const row = (carried: boolean) => (
    <FormField ref={input} label="Buddy" value="Petr N." carried={carried} onChange={() => {}} scheme="light" />
  );
  const t = await render(row(true));
  const was = input.current;
  expect(was).not.toBeNull();
  await t.rerender(row(false));
  expect(input.current).toBe(was);
});

// An emptied row has no value to mark: the caller drops `carried` with the first change, and a caller
// that has not yet must not leave the mark standing by *Not set*.
it('draws no mark over an empty row, whatever the caller says', async () => {
  const t = await render(<FormField label="Weights" value="" carried onChange={() => {}} scheme="light" mono unit="kg" />);
  expect(marksIn(t)).toHaveLength(0);
  expect(textIn(t)).toEqual(['Weights', 'Not set']);
  expect(inputsOf(t)[0]?.props.accessibilityLabel).toBe('Weights');
});

// A block's text fills the width under its label, so its mark stands on the label's line, where a
// group of chips wears its own. No block is carried today (§2.1 leaves notes behind).
it('marks a carried block on its label’s line', async () => {
  const styles = makeStyles('light');
  const t = await render(
    <FormField label="Notes" value="Vis dropped after 20 m" multiline carried onChange={() => {}} scheme="light" />,
  );
  const line = t.root?.queryAll((n) => stylesOn(n).includes(styles.formFieldRow))[0];
  expect(marksIn(line)).toHaveLength(1);
  expect(marksIn(t)).toHaveLength(1);
  expect(carriedOver(t)).toHaveLength(0);
});

// --- §0.6's design pass: a field is a row, its figures are mono, and focus draws the box ---

/** Every style entry one node actually wears, flattened the way RN composes them. */
function stylesOn(node: { props?: { style?: unknown } } | undefined): unknown[] {
  return [node?.props?.style].flat(5).filter(Boolean);
}

// DESIGN.md §0.6: "**Figures in mono, names in sans.** A depth, duration, pressure or
// temperature is a data figure and takes Plex Mono 15 with tabular figures (§0.2); a site,
// centre or buddy is a name and stays Archivo."
//
// Two fields side by side, checked against each other, for the reason the keyboardType test
// above already gives: one field alone would pass whether or not the prop is read at all,
// since one of the two faces is the default either way. The mono face is compared against
// the sheet's own `formFieldInputMono` rather than a font name spelled out here — this test
// is about which treatment a field is given, not about what that treatment is.
it('sets a figure in mono and a name in sans, from the field\'s own prop', async () => {
  const t = await render(
    <View>
      <FormField label="Max depth" value="18.4" onChange={() => {}} scheme="light" mono />
      <FormField label="Site" value="Silfra" onChange={() => {}} scheme="light" />
    </View>,
  );
  const styles = makeStyles('light');
  const [figure, name] = inputsOf(t);
  expect(stylesOn(figure)).toContain(styles.formFieldInputMono);
  expect(stylesOn(name)).not.toContain(styles.formFieldInputMono);
  // Both are still the one shared input treatment underneath, so the mono style is an
  // override on top rather than a second, independently-drifting definition.
  expect(stylesOn(figure)).toContain(styles.formFieldInput);
  expect(stylesOn(name)).toContain(styles.formFieldInput);
  // Tabular figures are half of what §0.2 asks for and are easy to lose while keeping the
  // family, so they are pinned rather than assumed.
  expect(styles.formFieldInputMono.fontVariant).toContain('tabular-nums');
});

// §0.6: the unit "follows the figure as a muted suffix, exactly as `12.2 m` reads on the
// detail, and an empty numeric field shows that unit as its placeholder so the row still
// says what belongs in it."
//
// Both halves in one test, because the rule is that they are the SAME word in the SAME slot:
// a component that drew both at once would read as "m m", and one that drew neither would
// leave the row saying nothing about what belongs in it.
//
// **The unit is a suffix in both states now** (2026-11-14, found on a phone). It used to be the
// empty field's placeholder, and a right-aligned empty input draws its caret at the trailing
// edge — exactly where a right-aligned placeholder ends — so focusing an empty `min` row put
// the caret through the `n`. A sibling `Text` keeps the caret before the unit in every state,
// and the row still says what belongs in it.
it('shows the unit as a suffix whether or not there is a figure yet, and never as a placeholder', async () => {
  const filled = await render(<FormField label="Max depth" value="18.4" onChange={() => {}} scheme="light" mono unit="m" />);
  // A real `Text` node reading exactly the unit, beside the value — never concatenated into
  // the value itself, which has to stay exactly what the diver typed.
  expect(textIn(filled)).toContain('m');
  expect(inputsOf(filled)[0]?.props.value).toBe('18.4');

  // Empty, the unit stands beside the caret once the diver is in the row — at rest the row reads
  // *Not set* instead (issue #5; see the tests at the end of this file).
  const empty = await render(<FormField label="Max depth" value="" onChange={() => {}} scheme="light" mono unit="m" />);
  await focusInput(empty);
  expect(textIn(empty)).toContain('m');
  // ...and NOT also as a placeholder: the same word in the same slot twice would read "m m".
  expect(inputsOf(empty)[0]?.props.placeholder).toBeUndefined();
});

// A field whose hint is not a unit — a conditions scale's `0-3`, a rating's `1-5` — keeps it
// as a placeholder and never grows a suffix. "3 0-3" is the reading this separation exists to
// prevent, and a single prop could not tell the two cases apart.
it('never turns a plain hint into a suffix beside the value', async () => {
  const t = await render(<FormField label="Waves" value="2" onChange={() => {}} scheme="light" mono placeholder="0-3" />);
  expect(textIn(t)).not.toContain('0-3');
  expect(inputsOf(t)[0]?.props.placeholder).toBe('0-3');
});

// §0.6: "**Focus is what draws the affordance.**" Since the 2026-11-14 design pass the
// affordance is the design canvas's card — `surface`, rounded, inset from the screen edge —
// rather than a full-bleed band, and the rule above the focused row goes, because a filled
// card with a hairline on its top edge reads as a seam (the canvas's own note 2). Driven
// through the input's real `onFocus`/`onBlur`, so a card wired to a state it could never reach
// fails here rather than passing.
it('draws the focused field as a card and drops the rule above it, and draws nothing at rest', async () => {
  const t = await render(<FormField label="Site" value="" onChange={() => {}} scheme="light" />);
  const styles = makeStyles('light');
  // `t.root` for the field itself: `queryAll` walks descendants only and never returns the
  // instance it is called on.
  const field = () => stylesOn(t.root ?? undefined);
  const wearing = (style: unknown) => (t.root ? t.root.queryAll((n) => stylesOn(n).includes(style)) : []);
  const input = inputsOf(t)[0];
  if (!input) throw new Error('no TextInput found');

  expect(field()).toContain(styles.formField);
  expect(field()).not.toContain(styles.formFieldFocused);
  expect(wearing(styles.formFieldCardFocused)).toHaveLength(0);
  await fireEvent(input, 'focus');
  expect(field()).toContain(styles.formFieldFocused);
  expect(wearing(styles.formFieldCardFocused)).toHaveLength(1);
  await fireEvent(input, 'blur');
  expect(field()).not.toContain(styles.formFieldFocused);
  expect(wearing(styles.formFieldCardFocused)).toHaveLength(0);

  // The card's GEOMETRY is worn at rest too, so focusing changes the fill and nothing else —
  // a field that grew or shifted on focus would move the row out from under the finger.
  expect(wearing(styles.formFieldCard)).toHaveLength(1);
  expect(styles.formFieldCardFocused).toEqual({ backgroundColor: themeFor('light').surface });
});

// **A grouped row draws neither the hairline nor the focus card** (issue #24) — the account
// screen holds its two rows in one `surface` card, so the card is the fill and a second card
// inside it, or a rule across its top, would be chrome on chrome. Focus still shows: the caret.
it('draws no hairline and no focus fill when grouped', async () => {
  const t = await render(<FormField label="Email" value="" onChange={() => {}} scheme="light" grouped />);
  const styles = makeStyles('light');
  const wearing = (style: unknown) => (t.root ? t.root.queryAll((n) => stylesOn(n).includes(style)) : []);
  const input = inputsOf(t)[0];
  if (!input) throw new Error('no TextInput found');

  expect(stylesOn(t.root ?? undefined)).toContain(styles.formFieldGrouped);
  expect(StyleSheet.flatten(styles.formFieldGrouped)).toMatchObject({ borderTopWidth: 0 });
  await fireEvent(input, 'focus');
  expect(wearing(styles.formFieldCardFocused)).toHaveLength(0);
});

// The blur that draws the fill must not swallow the blur the CALLER asked for:
// `field.onBlur` is what marks a field touched in react-hook-form, and a component that
// handled its own focus state by replacing the prop rather than calling it would break that
// silently — nothing on screen would change.
it('still reports the blur its caller asked for, now that it also tracks focus itself', async () => {
  const onBlur = jest.fn();
  const t = await render(<FormField label="Site" value="" onChange={() => {}} onBlur={onBlur} scheme="light" />);
  const input = inputsOf(t)[0];
  if (!input) throw new Error('no TextInput found');
  await fireEvent(input, 'focus');
  await fireEvent(input, 'blur');
  expect(onBlur).toHaveBeenCalledTimes(1);
});

// --- §2.3's autocomplete list, in the slot §0.6 fixes for it ---
//
// "Autocomplete's position is fixed here; its styling is not. The list belongs directly under
// the focused row." Both halves of that are what these check: WHERE the list is and WHEN it
// is drawn are this component's, and what it looks like is deliberately the least this can
// get away with until M2 reworks site search around the shared catalogue.

/** Two offers, one of each shape a `Suggestion` comes in — a site with a paired id (§6's
 * snapshot pair) and one without. The id half is what proves the whole object reaches the
 * caller rather than just the text. */
const OFFERS: Suggestion[] = [
  { value: 'Blue Hole', id: 'site-blue' },
  { value: 'Silfra', id: null },
];

/** One suggestion row, by the label this component gives it. Queried by
 * `accessibilityRole="button"` first, so a row of plain untappable text would fail here
 * rather than be found by its words alone. */
function findSuggestion(t: RenderResult, label: string) {
  return t.root
    ? t.root.queryAll((n) => n.props?.accessibilityRole === 'button').find((n) => String(n.props?.accessibilityLabel ?? '') === label)
    : undefined;
}

async function focusInput(t: RenderResult) {
  const input = inputsOf(t)[0];
  if (!input) throw new Error('no TextInput found');
  await fireEvent(input, 'focus');
  return input;
}

// §0.6 gives the list to the FOCUSED row, so a form with several autocompleting fields shows
// one list rather than a stack of them. Driven through the input's real focus/blur, exactly as the fill test
// above is, so a list wired to a condition it could never satisfy fails here.
it('draws the suggestion list only while its own row holds focus', async () => {
  const t = await render(
    <FormField label="Site" value="" onChange={() => {}} scheme="light" suggestions={OFFERS} onPickSuggestion={() => {}} />,
  );
  expect(textIn(t)).not.toContain('Blue Hole');

  const input = await focusInput(t);
  expect(textIn(t)).toContain('Blue Hole');
  expect(textIn(t)).toContain('Silfra');

  await fireEvent(input, 'blur');
  expect(textIn(t)).not.toContain('Blue Hole');
});

// An empty array is "nothing to offer", not "offer nothing visibly": no rows, and no empty
// container left behind under the row either — which is the state most of a session is in,
// since a field holding its carried value matches nothing but itself.
it('draws nothing at all when there is nothing to suggest', async () => {
  const t = await render(
    <FormField label="Site" value="Blue Hole" onChange={() => {}} scheme="light" suggestions={[]} onPickSuggestion={() => {}} />,
  );
  await focusInput(t);
  const styles = makeStyles('light');
  const containers = t.root ? t.root.queryAll((n) => stylesOn(n).includes(styles.formSuggestions)) : [];
  expect(containers).toHaveLength(0);
  expect(buttonsOf(t)).toHaveLength(0);
});

// The whole `Suggestion`, not its text: the id is half of §6's snapshot pair, and a component
// that handed back `suggestion.value` alone would leave the screen with a name and no way to
// know which site record it named. Both rows are pressed, because a handler wired to
// `suggestions[0]` would pass an assertion about the first one.
it('hands the caller the whole suggestion it pressed, id and all', async () => {
  const onPick = jest.fn();
  const t = await render(
    <FormField label="Site" value="" onChange={() => {}} scheme="light" suggestions={OFFERS} onPickSuggestion={onPick} />,
  );
  await focusInput(t);

  const silfra = findSuggestion(t, 'Fill Site with Silfra');
  if (!silfra) throw new Error('no Silfra suggestion found');
  await fireEvent.press(silfra);
  expect(onPick).toHaveBeenLastCalledWith({ value: 'Silfra', id: null });

  const blueHole = findSuggestion(t, 'Fill Site with Blue Hole');
  if (!blueHole) throw new Error('no Blue Hole suggestion found');
  await fireEvent.press(blueHole);
  expect(onPick).toHaveBeenLastCalledWith({ value: 'Blue Hole', id: 'site-blue' });
});

// Picking is NOT typing, and the difference is load-bearing one layer up: DiveFormScreen's
// `onChange` clears the paired `siteId` (a typed name no longer refers to the carried id), so
// a component that delivered a pick through `onChange` as well would set the id and clear it
// again in the same gesture — a defect no assertion about the field's text could see.
it('never routes a pick through the typing path', async () => {
  const onChange = jest.fn();
  const t = await render(
    <FormField label="Site" value="" onChange={onChange} scheme="light" suggestions={OFFERS} onPickSuggestion={() => {}} />,
  );
  await focusInput(t);
  const blueHole = findSuggestion(t, 'Fill Site with Blue Hole');
  if (!blueHole) throw new Error('no Blue Hole suggestion found');
  await fireEvent.press(blueHole);
  expect(onChange).not.toHaveBeenCalled();
});

// The label names the FIELD as well as the value, so a screen reader hears which field a
// suggestion fills — "Blue Hole, button" on its own says nothing about where it would land,
// and a form can have several autocompleting fields.
it('names both the field and the value, so a screen reader hears where a pick lands', async () => {
  const t = await render(
    <FormField label="Buddy" value="" onChange={() => {}} scheme="light" suggestions={[{ value: 'Petr', id: null }]} onPickSuggestion={() => {}} />,
  );
  await focusInput(t);
  // `findSuggestion` filters on the button role and matches the whole label, so finding the
  // row is already the assertion that it announces both halves.
  expect(findSuggestion(t, 'Fill Buddy with Petr')).toBeDefined();
  // What that query does NOT settle, and what the second half of "so a screen reader hears
  // where a pick lands" is for: the field name belongs in the ANNOUNCEMENT and not on screen.
  // The row draws the value alone — a visible "Fill Buddy with Petr" would be a sentence in a
  // column of names, and repeating the label under its own row is noise a diver reads past.
  expect(textIn(t)).toEqual(['Buddy', 'Petr']);
});

// DESIGN.md §0.5: "Tap targets never below 48 dp" — a suggestion row is a control like every
// other, and it is one a diver taps with wet hands on a rocking boat. Read off the style the
// row composes, exactly as the clear control's geometry above is: there is no Yoga here.
it('gives a suggestion row §0.5\'s 48 dp floor', async () => {
  const t = await render(
    <FormField label="Site" value="" onChange={() => {}} scheme="light" suggestions={OFFERS} onPickSuggestion={() => {}} />,
  );
  await focusInput(t);
  const styles = makeStyles('light');
  const row = findSuggestion(t, 'Fill Site with Silfra');
  expect(stylesOn(row)).toContain(styles.formSuggestion);
  expect(styles.formSuggestion.minHeight).toBe(48);
});

// §0.6 froze the list's styling until M2, which means it borrows treatments this sheet
// already has rather than inventing any — so the same §0.4/§0.1 guard the rest of this file
// runs must hold with a list on screen. Nothing here may reach for an inline style.
it('draws nothing outside its own treatment with a list showing either (§0.4/§0.1)', async () => {
  const t = await render(
    <FormField label="Site" value="" onChange={() => {}} scheme="light" suggestions={OFFERS} onPickSuggestion={() => {}} />,
  );
  await focusInput(t);
  expect(unexpectedGraphics(t, 'light')).toHaveLength(0);
});

// The two props are opt-in, and every other field on the form — plus every field on Settings,
// plus the cylinder-preset work landing beside this — passes neither. A focused field with no
// suggestions must render exactly what it rendered before they existed.
it('is unchanged by the new props when a caller passes neither', async () => {
  const bare = await render(<FormField label="Size" value="12" onChange={() => {}} scheme="light" mono unit="l" />);
  const bareAtRest = JSON.stringify(bare.toJSON());
  await focusInput(bare);
  const bareFocused = JSON.stringify(bare.toJSON());

  // Focusing draws the card and nothing else: no list, no control, no extra text (the clear
  // control a value being edited had from 2026-11-14 went with issue #29).
  expect(buttonsOf(bare)).toHaveLength(0);
  expect(textIn(bare)).toEqual(['Size', 'l']);

  // ...and the same field GIVEN both props, with nothing to offer, renders the identical
  // tree in both states — so a call site that passes them and one that does not cannot
  // diverge, and no empty container is left behind when the list is empty. Whole-tree
  // equality rather than a query, because "renders exactly as before" is a claim about
  // everything, including the props a query would not think to ask about.
  const offered = await render(
    <FormField label="Size" value="12" onChange={() => {}} scheme="light" mono unit="l" suggestions={[]} onPickSuggestion={() => {}} />,
  );
  expect(JSON.stringify(offered.toJSON())).toBe(bareAtRest);
  await focusInput(offered);
  expect(JSON.stringify(offered.toJSON())).toBe(bareFocused);
});

// ---------------------------------------------------------------------------------------
// The three credential props (M2e — the account screen's two rows)
// ---------------------------------------------------------------------------------------

// **A password rendering in the clear is the failure §0.6 collects**: "shipped once and only
// found by using the app". Nothing errors, no test fails, and the one secret this app handles
// is on screen in a café. Asserted on the input's own prop, because that is what React Native
// masks on.
it('masks the value when a caller asks it to, and never otherwise', async () => {
  const masked = await render(
    <FormField label="Password" value="hunter2" onChange={() => {}} scheme="light" secureTextEntry />,
  );
  expect(inputsOf(masked)[0]?.props.secureTextEntry).toBe(true);

  const plain = await render(<FormField label="Site" value="Blue Hole" onChange={() => {}} scheme="light" />);
  expect(inputsOf(plain)[0]?.props.secureTextEntry).toBeUndefined();
});

// The pair that stops a device rewriting a value that is not prose. Set EXPLICITLY at the two
// call sites that need `'none'` rather than inferred from `keyboardType` or `secureTextEntry`
// — the same rule `mono` follows, for the same reason: a site name, a buddy and a dive centre
// are names and must keep the device's help, and they reach this component through these very
// props.
it('passes the capitalise and correct answers through, and leaves the platform’s own where a caller gave none', async () => {
  const credential = await render(
    <FormField label="Email" value="" onChange={() => {}} scheme="light" keyboardType="email-address" autoCapitalize="none" autoCorrect={false} />,
  );
  const input = inputsOf(credential)[0];
  expect(input?.props.autoCapitalize).toBe('none');
  expect(input?.props.autoCorrect).toBe(false);
  expect(input?.props.keyboardType).toBe('email-address');

  const name = await render(<FormField label="Site" value="" onChange={() => {}} scheme="light" />);
  expect(inputsOf(name)[0]?.props.autoCapitalize).toBeUndefined();
  expect(inputsOf(name)[0]?.props.autoCorrect).toBeUndefined();
  expect(inputsOf(name)[0]?.props.keyboardType).toBe('default');
});

// The three are opt-in in exactly the sense the two suggestion props are: a field that passes
// none of them must render the tree it rendered before they existed. Whole-tree equality
// rather than a query, because "unchanged" is a claim about everything.
it('leaves every field written before these props existed rendering identically', async () => {
  const before = await render(<FormField label="Buddy" value="Jana" onChange={() => {}} scheme="light" />);
  const after = await render(
    <FormField
      label="Buddy"
      value="Jana"
      onChange={() => {}}
      scheme="light"
      secureTextEntry={undefined}
      autoCapitalize={undefined}
      autoCorrect={undefined}
    />,
  );
  expect(JSON.stringify(after.toJSON())).toBe(JSON.stringify(before.toJSON()));
});

// ---------------------------------------------------------------------------------------
// The 2026-11-14 design pass: a field behaves the way the design canvas draws it
// ---------------------------------------------------------------------------------------

/** A press on a node, delivered the way a finger delivers it: to the nearest ancestor that
 * handles it. Throws when nothing handles it, so a label nobody wired fails loudly. */
function labelOf(t: RenderResult, label: string) {
  const node = textNodesOf(t).find((n) => n.children.includes(label));
  if (!node) throw new Error(`no "${label}" label drawn`);
  return node;
}

// Found on a phone: the label was plain text, so the leading third of every row — wider in
// Czech, whose labels run 20–30 % longer — was dead to a tap, and only the value side focused
// the field. The canvas treats the whole row as the field.
it('focuses its input when the diver taps the label, not only the value', async () => {
  const ref = createRef<TextInputInstance>();
  const t = await render(<FormField ref={ref} label="Site" value="" onChange={() => {}} scheme="light" />);
  // The test double's `focus` is one spy shared by every instance, so count from here.
  const focus = ref.current?.focus as unknown as jest.Mock | undefined;
  if (!focus) throw new Error('the ref never reached the input');
  const before = focus.mock.calls.length;

  await fireEvent.press(labelOf(t, 'Site'));
  expect(focus.mock.calls.length).toBe(before + 1);
});

// ...and the row that takes that press is not a second control to a screen reader: the input
// already announces itself by the label, and a row announced as a button would be two stops
// for one field.
it('adds no control for a screen reader to land on twice', async () => {
  const t = await render(<FormField label="Site" value="" onChange={() => {}} scheme="light" />);
  expect(buttonsOf(t)).toHaveLength(0);
});

// The return key moved nowhere: it closed the keyboard, so a diver walking down the form
// re-opened it on every row. A caller that knows what comes next says so; this component hands
// the key's press back and keeps the keyboard up while the caller moves focus.
it('hands the return key to its caller as a step to the next field, keeping the keyboard up', async () => {
  const onSubmit = jest.fn();
  const t = await render(
    <FormField label="Site" value="Blue Hole" onChange={() => {}} scheme="light" returnKeyType="next" onSubmitEditing={onSubmit} />,
  );
  const input = inputsOf(t)[0];
  if (!input) throw new Error('no TextInput found');
  expect(input.props.returnKeyType).toBe('next');
  expect(input.props.submitBehavior).toBe('submit');
  await fireEvent(input, 'submitEditing');
  expect(onSubmit).toHaveBeenCalledTimes(1);
});

it('leaves the return key to the platform when its caller says nothing about it', async () => {
  const t = await render(<FormField label="Site" value="" onChange={() => {}} scheme="light" />);
  const input = inputsOf(t)[0];
  expect(input?.props.returnKeyType).toBeUndefined();
  expect(input?.props.submitBehavior).toBeUndefined();
});

// **No clear control while the diver edits a value of their own** (issue #29, owner's call). One
// was drawn inside the focused field from 2026-11-14, as the canvas draws it, and it pushed the
// right-aligned value 60 pt left on every focus — and back on every blur, so Next moved two
// rows at once. The form's values are short and holding backspace empties them; a password,
// which the diver cannot see, empties on one press (below).
it('draws no clear control while the diver edits a value of their own, so the value never moves', async () => {
  const t = await render(<FormField label="Site" value="Blue Hole" onChange={() => {}} scheme="light" />);
  await focusInput(t);
  expect(findSuggestion(t, 'Clear Site')).toBeUndefined();
  expect(buttonsOf(t)).toHaveLength(0);
});

// ...and none on a carried value either (#156): it is emptied as any typed value is.
it('draws no clear control on a carried row, focused or not', async () => {
  const t = await render(<FormField label="Buddy" value="Petr N." carried onChange={() => {}} scheme="light" />);
  expect(buttonsOf(t)).toHaveLength(0);
  await focusInput(t);
  expect(buttonsOf(t)).toHaveLength(0);
});

// The caret is the one mark the system draws inside a field, and iOS draws it in its own blue —
// the only hue anywhere in this app's chrome. §0.1 spends hue on depth; the canvas draws an
// ink caret.
it('draws its caret and selection in ink, not in the platform blue', async () => {
  const t = await render(<FormField label="Site" value="" onChange={() => {}} scheme="dark" />);
  expect(inputsOf(t)[0]?.props.selectionColor).toBe(themeFor('dark').fg);
});

// Found on a phone: the fourth suggestion for "K" sat behind the save button, which rides on
// the keyboard, and nothing scrolled the list into view. The field cannot scroll its form, so
// it tells the form which node to keep in view for as long as it holds focus.
it('asks its form to keep it in view while focused, and lets go when it blurs', async () => {
  const keep = jest.fn();
  const t = await render(
    <FormRevealContext.Provider value={keep}>
      <FormField label="Site" value="" onChange={() => {}} scheme="light" suggestions={OFFERS} onPickSuggestion={() => {}} />
    </FormRevealContext.Provider>,
  );
  const input = await focusInput(t);
  expect(keep).toHaveBeenCalled();
  const [held, holding] = keep.mock.lastCall ?? [];
  expect(held).toBeDefined();
  expect(held).not.toBeNull();
  expect(holding).toBe(true);

  // Letting go names the node it is letting go OF. Moving from one field to the next can
  // deliver the old field's blur after the new field's focus, and a bare "let go" would then
  // drop the field the diver just moved into.
  await fireEvent(input, 'blur');
  expect(keep).toHaveBeenLastCalledWith(held, false);
});

const DESCRIBED: OfferedSuggestion[] = [
  { value: 'Blue Hole', id: 'site-blue', meta: '4 dives · last 18 May 2026' },
  { value: 'Silfra', id: null, meta: null },
];

// The canvas's suggestion row: the name, and what the diver has done with it beneath — a list
// of names with history in them rather than a column of bare words.
it('draws what the diver has done with a suggestion beneath its name', async () => {
  const styles = makeStyles('light');
  const t = await render(
    <FormField label="Site" value="" onChange={() => {}} scheme="light" suggestions={DESCRIBED} suggestionsTitle="Your sites · 2" onPickSuggestion={() => {}} />,
  );
  expect(textIn(t)).not.toContain('Your sites · 2');
  await focusInput(t);

  expect(textIn(t)).toEqual(['Site', 'Your sites · 2', 'Blue Hole', '4 dives · last 18 May 2026', 'Silfra']);
  const drawn = (text: string) => textNodesOf(t).find((n) => n.children.includes(text));
  expect(stylesOn(drawn('Your sites · 2'))).toContain(styles.formSuggestionsTitle);
  expect(stylesOn(drawn('Blue Hole'))).toContain(styles.formSuggestionText);
  expect(stylesOn(drawn('4 dives · last 18 May 2026'))).toContain(styles.formSuggestionMeta);
  // Muted: what was done with a name is a fact ABOUT the name, never its rival.
  expect(styles.formSuggestionMeta.color).toBe(themeFor('light').fgMuted);
});

// The pick still hands back the suggestion the caller gave — its details ride along untouched,
// so nothing a caller pairs with a pick (§6's id) can be lost on the way through.
it('hands the caller the whole described suggestion it pressed', async () => {
  const onPick = jest.fn();
  const t = await render(
    <FormField label="Site" value="" onChange={() => {}} scheme="light" suggestions={DESCRIBED} onPickSuggestion={onPick} />,
  );
  await focusInput(t);
  await fireEvent.press(findSuggestion(t, 'Fill Site with Blue Hole')!);
  expect(onPick).toHaveBeenLastCalledWith(DESCRIBED[0]);
});

// The list sits UNDER the card on the screen's own ground, as the canvas draws it, so the card
// is the field and the rows below are the field's offers — not one white slab holding both.
it('draws the list under the card rather than inside it', async () => {
  const styles = makeStyles('light');
  const t = await render(
    <FormField label="Site" value="" onChange={() => {}} scheme="light" suggestions={DESCRIBED} onPickSuggestion={() => {}} />,
  );
  await focusInput(t);
  const card = t.root?.queryAll((n) => stylesOn(n).includes(styles.formFieldCard))[0];
  if (!card) throw new Error('no card drawn');
  expect(card.queryAll((n) => stylesOn(n).includes(styles.formSuggestions))).toHaveLength(0);
  expect(t.root?.queryAll((n) => stylesOn(n).includes(styles.formSuggestions))).toHaveLength(1);
});

it('draws nothing outside its own treatment with described rows showing (§0.4/§0.1)', async () => {
  const t = await render(
    <FormField label="Site" value="Blue" onChange={() => {}} scheme="dark" suggestions={DESCRIBED} suggestionsTitle="Your sites · 2" onPickSuggestion={() => {}} />,
  );
  await focusInput(t);
  expect(unexpectedGraphics(t, 'dark')).toHaveLength(0);
});

// The account screen's two rows (2026-11-14): the platform's AutoFill only offers a saved
// address, a saved password or a strong new one when the field says which it is. Passed
// through, and left to the platform wherever a caller says nothing.
it('tells the platform what a field holds, for AutoFill, only when its caller says', async () => {
  const told = await render(
    <FormField label="Password" value="" onChange={() => {}} scheme="light" secureTextEntry textContentType="newPassword" autoComplete="new-password" returnKeyType="go" onSubmitEditing={() => {}} />,
  );
  const input = inputsOf(told)[0];
  expect(input?.props.textContentType).toBe('newPassword');
  expect(input?.props.autoComplete).toBe('new-password');
  expect(input?.props.returnKeyType).toBe('go');

  const silent = await render(<FormField label="Site" value="" onChange={() => {}} scheme="light" />);
  expect(inputsOf(silent)[0]?.props.textContentType).toBeUndefined();
  expect(inputsOf(silent)[0]?.props.autoComplete).toBeUndefined();
});

// **A password behaves as each platform's own secure field does** (issue #29, owner's call).
// iOS's empties on the first backspace after the diver comes back to it and replaces it with the
// first letter they type; Android's takes one character per press. Ponor adds no rule on top:
// one it had read iOS's replacement (`hunter2` → `h`) as a backspace and dropped the letter, and
// its copy of iOS's rule elsewhere was not how Android's own field behaves. So the field hands on
// exactly what the platform sends, on either.
describe.each(['ios', 'android'] as const)('a password field on %s', (os) => {
  let replaced: jest.ReplaceProperty<typeof Platform.OS>;
  beforeEach(() => {
    replaced = jest.replaceProperty(Platform, 'OS', os);
  });
  afterEach(() => replaced.restore());

  it.each([
    ['a backspace', 'hunter2'],
    ['a letter typed over the whole value', 'h'],
    ['a password manager\'s fill', 'S3cret-from-the-keychain'],
  ])('hands on %s as the platform sends it, after the diver comes back', async (_, sent) => {
    const onChange = jest.fn();
    const t = await render(<FormField label="Password" value="hunter22" onChange={onChange} scheme="light" secureTextEntry />);
    const input = inputsOf(t)[0];
    if (!input) throw new Error('no TextInput found');
    await fireEvent(input, 'focus');
    await fireEvent.changeText(input, sent);
    expect(onChange).toHaveBeenLastCalledWith(sent);
  });
});

it('draws a caption beside a stacked row’s label', async () => {
  const styles = makeStyles('light');
  const captions = (t: RenderResult) =>
    (t.root ? t.root.queryAll((n) => n.type === 'Text' && [n.props.style].flat(3).includes(styles.formFieldCaption)) : []).flatMap(
      (n) => n.children,
    );
  const stacked = await render(
    <FormField label="Notes" value="" onChange={() => {}} scheme="light" multiline caption="from this dive" />,
  );
  expect(captions(stacked)).toEqual(['from this dive']);
});

it('offers the phone keypad', async () => {
  const t = await render(<FormField label="Phone" value="" onChange={() => {}} scheme="light" keyboardType="phone-pad" />);
  expect(inputsOf(t)[0]?.props.keyboardType).toBe('phone-pad');
});

// ---------------------------------------------------------------------------------------
// Issue #5: an empty value reads *Not set* — a muted word in the value's place, gone the
// moment the row takes focus, and never the input's placeholder (§10's 2026-11-14 defect: a
// right-aligned hint the caret ran through)
// ---------------------------------------------------------------------------------------

/** The drawn word, by the style it wears rather than by its text alone, so a placeholder, a label
 * or a caption that happened to read the same would not answer to it. */
function emptyWordsIn(t: RenderResult) {
  const styles = makeStyles('light');
  return textNodesOf(t).filter((n) => stylesOn(n).includes(styles.formFieldNotSet));
}

/** A field that holds what is typed into it, the way every caller's state does, so a test can
 * walk it from empty to a figure and back. */
function Typed({ fieldRef, ...props }: Omit<FormFieldProps, 'value' | 'onChange'> & { fieldRef?: Ref<TextInputInstance> }) {
  const [value, setValue] = useState('');
  return <FormField ref={fieldRef} {...props} value={value} onChange={setValue} />;
}

it('reads Not set while an empty number row is unfocused, without its unit', async () => {
  const styles = makeStyles('light');
  const t = await render(<FormField label="Max depth" value="" onChange={() => {}} scheme="light" mono unit="m" />);
  // The word alone in the value's place: `m Not set` or `Not set m` would be two claims.
  expect(textIn(t)).toEqual(['Max depth', 'Not set']);
  expect(emptyWordsIn(t)).toHaveLength(1);
  const slot = t.root?.queryAll((n) => stylesOn(n).includes(styles.formFieldValue))[0];
  if (!slot) throw new Error('no value slot found');
  expect(slot.queryAll((n) => n.type === 'Text').flatMap((n) => n.children)).toEqual(['Not set']);
  // Archivo 15 in muted ink, trailing like every value in the column — the input's own face.
  expect(StyleSheet.flatten(styles.formFieldNotSet)).toMatchObject({
    fontFamily: styles.formFieldInput.fontFamily,
    fontSize: 15,
    color: themeFor('light').fgMuted,
    textAlign: 'right',
  });
});

it('drops Not set on focus and shows the caret’s unit', async () => {
  const ref = createRef<TextInputInstance>();
  const t = await render(<Typed fieldRef={ref} label="Max depth" scheme="light" mono unit="m" />);
  const mounted = ref.current;
  expect(textIn(t)).toContain('Not set');

  const input = await focusInput(t);
  expect(textIn(t)).not.toContain('Not set');
  expect(textIn(t)).toEqual(['Max depth', 'm']);

  await fireEvent.changeText(input, '2');
  expect(inputsOf(t)[0]?.props.value).toBe('2');
  expect(textIn(t)).toEqual(['Max depth', 'm']);

  // Emptied while still focused: the caret is in the row, so the word stays away.
  await fireEvent.changeText(input, '');
  expect(textIn(t)).toEqual(['Max depth', 'm']);

  await fireEvent(input, 'blur');
  expect(textIn(t)).toEqual(['Max depth', 'Not set']);
  // One input the whole way through: the word comes and goes beside it, never instead of it.
  expect(ref.current).toBe(mounted);
});

it('never makes Not set the input’s placeholder', async () => {
  const figure = await render(<FormField label="Max depth" value="" onChange={() => {}} scheme="light" mono unit="m" />);
  expect(textIn(figure)).toContain('Not set');
  expect(inputsOf(figure)[0]?.props.placeholder).toBeUndefined();

  const name = await render(<FormField label="Buddy" value="" onChange={() => {}} scheme="light" />);
  expect(textIn(name)).toContain('Not set');
  expect(inputsOf(name)[0]?.props.placeholder).toBeUndefined();

  const block = await render(<FormField label="Notes" value="" onChange={() => {}} scheme="light" multiline />);
  expect(textIn(block)).toContain('Not set');
  expect(inputsOf(block)[0]?.props.placeholder).toBeUndefined();
});

it('reads Not set in an empty text row and an empty multi-line block', async () => {
  const styles = makeStyles('light');
  const row = await render(<FormField label="Buddy" value="" onChange={() => {}} scheme="light" />);
  expect(textIn(row)).toEqual(['Buddy', 'Not set']);
  expect(stylesOn(emptyWordsIn(row)[0])).not.toContain(styles.formFieldNotSetStacked);

  const ref = createRef<TextInputInstance>();
  const block = await render(
    <FormField ref={ref} label="Notes" value="" onChange={() => {}} scheme="light" multiline caption="from this dive" />,
  );
  expect(textIn(block)).toEqual(['Notes', 'from this dive', 'Not set']);
  // On the box's first line rather than in the label's row, where the caption keeps its slot...
  const labelRow = block.root?.queryAll((n) => stylesOn(n).includes(styles.formFieldRow))[0];
  if (!labelRow) throw new Error('no label row found');
  expect(labelRow.queryAll((n) => n.type === 'Text').flatMap((n) => n.children)).not.toContain('Not set');
  // ...leading, as a block's text does, and on its line.
  const word = emptyWordsIn(block)[0];
  expect(stylesOn(word)).toContain(styles.formFieldNotSetStacked);
  expect(StyleSheet.flatten(word?.props.style)).toMatchObject({
    textAlign: 'left',
    lineHeight: styles.formFieldInputMultiline.lineHeight,
    color: themeFor('light').fgMuted,
  });

  // Focus takes it away and leaves the same box in place.
  const mounted = ref.current;
  const input = await focusInput(block);
  expect(textIn(block)).toEqual(['Notes', 'from this dive']);
  await fireEvent(input, 'blur');
  expect(textIn(block)).toEqual(['Notes', 'from this dive', 'Not set']);
  expect(ref.current).toBe(mounted);
});

it('lets an explicit placeholder win, and emptyWord={null} stay blank', async () => {
  // Settings' *Dives before Ponor*: `0` is a number, not a missing one.
  const counted = await render(
    <FormField label="Dives before Ponor" value="" onChange={() => {}} scheme="light" mono placeholder="0" />,
  );
  expect(inputsOf(counted)[0]?.props.placeholder).toBe('0');
  expect(textIn(counted)).toEqual(['Dives before Ponor']);
  expect(inputsOf(counted)[0]?.props.accessibilityValue).toBeUndefined();

  // The sign-in page's rows: a credentials form reads like every other one.
  const credential = await render(<FormField label="Email" value="" onChange={() => {}} scheme="light" emptyWord={null} />);
  expect(textIn(credential)).toEqual(['Email']);
  expect(inputsOf(credential)[0]?.props.accessibilityValue).toBeUndefined();

  // ...and the same row given neither reads the word, so the two above are blank by choice.
  const plain = await render(<FormField label="Email" value="" onChange={() => {}} scheme="light" />);
  expect(textIn(plain)).toEqual(['Email', 'Not set']);
});

// A unit outranks a hint: a figure's row never shows its placeholder, so a hint passed beside a unit
// must not cost the row its word too — that left the bare unit at rest, the pre-#5 reading.
it('reads Not set on a row given both a unit and a placeholder', async () => {
  const t = await render(
    <FormField label="Waves" value="" onChange={() => {}} scheme="light" mono unit="m" placeholder="0-3" />,
  );
  expect(textIn(t)).toEqual(['Waves', 'Not set']);
  expect(inputsOf(t)[0]?.props.placeholder).toBeUndefined();
  expect(inputsOf(t)[0]?.props.accessibilityValue).toEqual({ text: 'Not set' });
});

it('announces Not set as the value', async () => {
  const t = await render(<FormField label="Max depth" value="" onChange={() => {}} scheme="light" mono unit="m" />);
  const input = inputsOf(t)[0];
  expect(input?.props.accessibilityLabel).toBe('Max depth');
  expect(input?.props.accessibilityValue).toEqual({ text: 'Not set' });
  // The drawn word is the input's value to a screen reader, not a second stop beside it.
  const word = emptyWordsIn(t)[0];
  expect(word?.props.accessibilityElementsHidden).toBe(true);
  expect(word?.props.importantForAccessibility).toBe('no-hide-descendants');

  // Focused, the word is gone, and so is the claim.
  await focusInput(t);
  expect(inputsOf(t)[0]?.props.accessibilityValue).toBeUndefined();

  // A figure announces itself, as the platform's own field does.
  const filled = await render(<FormField label="Max depth" value="18" onChange={() => {}} scheme="light" mono unit="m" />);
  expect(inputsOf(filled)[0]?.props.accessibilityValue).toBeUndefined();
});

it('reads Nevyplněno in Czech', async () => {
  setActiveLanguage('cs');
  try {
    const t = await render(<FormField label="Max. hloubka" value="" onChange={() => {}} scheme="light" mono unit="m" />);
    expect(textIn(t)).toEqual(['Max. hloubka', 'Nevyplněno']);
    expect(inputsOf(t)[0]?.props.accessibilityValue).toEqual({ text: 'Nevyplněno' });
  } finally {
    await cleanup();
    setActiveLanguage('en');
  }
});

// The word stands where a finger lands to start typing, so it must not be what the press finds:
// the card under it focuses the input, on a row and on a block alike.
it('lets a press on Not set reach the field, so it still focuses the input', async () => {
  for (const multiline of [false, true]) {
    const ref = createRef<TextInputInstance>();
    const t = await render(<FormField ref={ref} label="Notes" value="" onChange={() => {}} scheme="light" multiline={multiline} />);
    const focus = ref.current?.focus as unknown as jest.Mock | undefined;
    if (!focus) throw new Error('the ref never reached the input');
    const before = focus.mock.calls.length;

    const word = emptyWordsIn(t)[0];
    if (!word) throw new Error('no Not set drawn');
    expect(word.props.pointerEvents).toBe('none');
    await fireEvent.press(word);
    expect(focus.mock.calls.length).toBe(before + 1);
  }
});

it('draws nothing outside its own treatment while it reads Not set (§0.4/§0.1)', async () => {
  for (const multiline of [false, true]) {
    const t = await render(<FormField label="Notes" value="" onChange={() => {}} scheme="dark" multiline={multiline} />);
    expect(textIn(t)).toContain('Not set');
    expect(unexpectedGraphics(t, 'dark')).toHaveLength(0);
  }
});

// Issue #136: a block hands the form the place of its caret as well, so a long note is kept by the
// line being typed. The copy of the text that tells it exists only while the diver is in the field.
describe('the caret of a block of text', () => {
  const END = '\u200b';
  const caretAt = (input: Parameters<typeof fireEvent>[0], start: number, end = start) =>
    fireEvent(input, 'selectionChange', { nativeEvent: { selection: { start, end } } });
  /** The unseen copy, and the platform's answer for where its lines are: one for each of `texts`. */
  const copyOf = (t: RenderResult) => t.container.queryAll((n) => n.type === 'Text' && n.children.join('').endsWith(END))[0];
  async function layOut(t: RenderResult) {
    const copy = copyOf(t);
    if (!copy) throw new Error('no copy of the text to lay out');
    const lines = copy.children.join('').split(/(?<=\n)/).map((text, i) => ({ text, x: 0, y: i * 22, width: 300, height: 22 }));
    await fireEvent(copy, 'textLayout', { nativeEvent: { lines } });
  }
  const blockOf = (t: RenderResult) => {
    const input = t.container.queryAll((n) => n.type === 'TextInput')[0];
    if (!input) throw new Error('no TextInput found');
    return input;
  };
  /** Where the box the form is handed stands: the last call's caret, or `null` / `undefined`. */
  const handed = (keep: jest.Mock) => {
    const caret = keep.mock.calls.at(-1)?.[2] as { props: { style: unknown } } | null | undefined;
    return caret == null ? caret : (StyleSheet.flatten(caret.props.style as never) as { top?: number }).top;
  };

  it('is handed to the form as the line it stands on, for a block only', async () => {
    const keep = jest.fn();
    const note = 'first line\nsecond line';
    const t = await render(
      <FormRevealContext.Provider value={keep}>
        <View>
          <FormField label="Notes" value={note} onChange={() => {}} scheme="light" multiline />
          <FormField label="Title" value="Wall" onChange={() => {}} scheme="light" />
        </View>
      </FormRevealContext.Provider>,
    );
    const block = blockOf(t);
    expect(copyOf(t)).toBeUndefined();

    // Focused, and the caret's place not told yet: `null`, not "this field has no caret".
    await fireEvent(block, 'focus');
    expect(keep.mock.calls.at(-1)?.[1]).toBe(true);
    expect(handed(keep)).toBeNull();

    await caretAt(block, note.length);
    expect(handed(keep)).toBeNull();
    await layOut(t);
    expect(handed(keep)).toBe(22);
    await caretAt(block, 3);
    expect(handed(keep)).toBe(0);

    // A selection being dragged is not followed: its far end may be off the screen on purpose.
    const before = keep.mock.calls.length;
    await caretAt(block, 0, note.length);
    expect(keep.mock.calls).toHaveLength(before);

    await fireEvent(block, 'blur');
    expect(copyOf(t)).toBeUndefined();

    // A word picked by a long press as the field is entered says where the diver is all the same.
    await fireEvent(block, 'focus');
    await caretAt(block, 14, 18);
    await layOut(t);
    expect(handed(keep)).toBe(22);
    await fireEvent(block, 'blur');

    const title = t.container.queryAll((n) => n.type === 'TextInput')[1];
    if (!title) throw new Error('no Title');
    await fireEvent(title, 'focus');
    expect(handed(keep)).toBeUndefined();
  });

  it('is asked about again as the text grows, and not by the old text’s lines', async () => {
    const keep = jest.fn();
    function Note() {
      const [value, setValue] = useState('one');
      return <FormField label="Notes" value={value} onChange={setValue} scheme="light" multiline />;
    }
    const t = await render(
      <FormRevealContext.Provider value={keep}>
        <Note />
      </FormRevealContext.Provider>,
    );
    await fireEvent(blockOf(t), 'focus');
    await caretAt(blockOf(t), 3);
    await layOut(t);
    expect(handed(keep)).toBe(0);
    const asked = keep.mock.calls.length;
    await fireEvent.changeText(blockOf(t), 'one\n');
    await caretAt(blockOf(t), 4);
    expect(keep.mock.calls).toHaveLength(asked);
    await layOut(t);
    expect(handed(keep)).toBe(22);
  });

  // iOS reports the caret when it MOVES, so pressing the very place it was left at says nothing at all,
  // and the line stayed under the keyboard (found on the simulator). A field never edited has its caret
  // at the end of its text.
  it('is where it was left when the platform reports nothing after the focus', async () => {
    jest.useFakeTimers();
    try {
      const keep = jest.fn();
      const t = await render(
        <FormRevealContext.Provider value={keep}>
          <FormField label="Notes" value={'one\ntwo\nthree'} onChange={() => {}} scheme="light" multiline />
        </FormRevealContext.Provider>,
      );
      const block = blockOf(t);
      const wait = () => act(async () => jest.advanceTimersByTime(CARET_REPORT_MS));

      await fireEvent(block, 'focus');
      expect(copyOf(t)).toBeUndefined();
      await wait();
      await layOut(t);
      expect(handed(keep)).toBe(44);

      await caretAt(block, 5);
      await fireEvent(block, 'blur');
      await fireEvent(block, 'focus');
      expect(handed(keep)).toBeNull();
      await wait();
      await layOut(t);
      expect(handed(keep)).toBe(22);
    } finally {
      jest.useRealTimers();
    }
  });

  // A browser scrolls a block inside itself and tells no lines, so the copy would only be a second text
  // for a screen reader to find.
  it('draws no copy of the text in a browser', async () => {
    const os = Platform.OS;
    Platform.OS = 'web';
    const t = await render(<FormField label="Notes" value="one" onChange={() => {}} scheme="light" multiline />);
    await fireEvent(blockOf(t), 'focus');
    await caretAt(blockOf(t), 3);
    expect(copyOf(t)).toBeUndefined();
    Platform.OS = os;
  });
});

// #154: a press in the empty part of a right-aligned row lands before the value, and the platform says
// so right after the focus. Typing then put the digits in front of the old ones.
describe('the caret of a one-line field', () => {
  const at = (start: number, end = start) => ({ nativeEvent: { selection: { start, end } } });
  const moved = async (props: Partial<FormFieldProps>, reports: ReturnType<typeof at>[]) => {
    const ref = createRef<TextInputInstance>();
    const t = await render(<FormField ref={ref} label="Max depth" value="24.5" onChange={() => {}} scheme="light" {...props} />);
    const input = inputsOf(t)[0];
    if (!input || ref.current === null) throw new Error('no TextInput found');
    const place = jest.fn();
    ref.current.setSelection = place;
    await fireEvent(input, 'focus');
    for (const report of reports) await fireEvent(input, 'selectionChange', report);
    const calls = place.mock.calls;
    await cleanup();
    return calls;
  };

  it('goes after the value when the press landed before it', async () => {
    expect(await moved({}, [at(0)])).toEqual([[4, 4]]);
    expect(await moved({ value: 'Petr N.' }, [at(0)])).toEqual([[7, 7]]);
  });

  it('stays where the diver pressed inside the value', async () => {
    expect(await moved({ value: 'Petr N.' }, [at(4)])).toEqual([]);
  });

  // Only the report that comes with the focus: a later press at the start is meant.
  it('is the diver’s own from the second report on', async () => {
    expect(await moved({ value: 'Petr N.' }, [at(4), at(0)])).toEqual([]);
    expect(await moved({ value: 'Petr N.' }, [at(0), at(7), at(0)])).toEqual([[7, 7]]);
  });

  // A press on the label focuses without a report, so the next one may come seconds later.
  it('is the diver’s own once the focus is over, even as the first report', async () => {
    const clock = jest.spyOn(Date, 'now').mockReturnValueOnce(1_000).mockReturnValue(1_000 + CARET_WITH_FOCUS_MS + 1);
    expect(await moved({ value: 'Petr N.' }, [at(0)])).toEqual([]);
    clock.mockRestore();
  });

  it('is left alone in a block of text, in an empty field and over a selection', async () => {
    expect(await moved({ multiline: true }, [at(0)])).toEqual([]);
    expect(await moved({ value: '' }, [at(0)])).toEqual([]);
    expect(await moved({}, [at(0, 4)])).toEqual([]);
  });
});

// #154: iOS 26 draws a floating *Next* over a number pad whose field asks for one. The bar over the keys
// has the arrow, so the pads stop asking; Android's number pad keeps the key it has no bar for.
it('asks for no Next on a number pad on the iPhone', async () => {
  const keyOf = async (props: Partial<FormFieldProps>) => {
    const t = await render(<FormField label="Max depth" value="" onChange={() => {}} scheme="light" returnKeyType="next" {...props} />);
    const key = inputsOf(t)[0]?.props.returnKeyType;
    await cleanup();
    return key;
  };
  for (const keyboardType of ['decimal-pad', 'number-pad', 'phone-pad'] as const) {
    expect(await keyOf({ keyboardType })).toBeUndefined();
  }
  expect(await keyOf({})).toBe('next');
  const os = Platform.OS;
  Platform.OS = 'android';
  expect(await keyOf({ keyboardType: 'decimal-pad' })).toBe('next');
  Platform.OS = os;
});

/**
 * #155, found on the simulator: iPadOS 27 draws a number pad as a card by the field and says nothing of
 * it, so no bar stood over it and it covered the field the form had scrolled to.
 */
describe('a figure on an iPad', () => {
  // React Native's types know `isPad` on the iPhone's `Platform` alone.
  const ios = Platform as unknown as { isPad: boolean };
  const onPad = (isPad: boolean) => jest.spyOn(ios, 'isPad', 'get').mockReturnValue(isPad);
  beforeEach(() => onPad(true));
  afterEach(() => jest.restoreAllMocks());
  const figure = async (props: Partial<FormFieldProps>) => {
    const onChange = jest.fn();
    const t = await render(<FormField label="Max depth" value="" onChange={onChange} scheme="light" returnKeyType="next" {...props} />);
    const input = inputsOf(t)[0];
    if (!input) throw new Error('no field');
    const typed = async (text: string) => {
      await fireEvent.changeText(input, text);
      return onChange.mock.lastCall?.[0] as string;
    };
    return { input, typed };
  };

  it('is typed on its keyboard’s digits, whose return key steps on', async () => {
    for (const keyboardType of ['decimal-pad', 'number-pad', 'phone-pad'] as const) {
      const { input } = await figure({ keyboardType });
      expect(input.props).toMatchObject({ keyboardType: 'numbers-and-punctuation', returnKeyType: 'next', autoCorrect: false });
      await cleanup();
    }
    expect((await figure({})).input.props.keyboardType).toBe('default');
    await cleanup();
    expect((await figure({ keyboardType: 'email-address' })).input.props.keyboardType).toBe('email-address');
  });

  // A letter in a figure makes it no figure at all when the dive is saved, and the field came back empty.
  it('keeps to what the pad would have typed', async () => {
    expect(await (await figure({ keyboardType: 'decimal-pad' })).typed('18,4m')).toBe('18,4');
    await cleanup();
    expect(await (await figure({ keyboardType: 'number-pad' })).typed('1.9 6x')).toBe('196');
    await cleanup();
    expect(await (await figure({ keyboardType: 'phone-pad' })).typed('+385 21 1')).toBe('+385 21 1');
    await cleanup();
    expect(await (await figure({})).typed('Petr K.')).toBe('Petr K.');
  });

  // Found in review (PR #207): a temperature can be below zero, and correcting -3 to -3,5 left +3,5.
  it('keeps the minus of a figure that can be below zero, and only there', async () => {
    const { typed } = await figure({ keyboardType: 'decimal-pad', signed: true });
    expect(await typed('-3,5')).toBe('-3,5');
    expect(await typed('-')).toBe('-');
    expect(await typed('3-5')).toBe('35');
    await cleanup();
    expect(await (await figure({ keyboardType: 'decimal-pad' })).typed('-18')).toBe('18');
  });

  it('keeps its pad on an iPhone', async () => {
    onPad(false);
    const { input, typed } = await figure({ keyboardType: 'decimal-pad' });
    expect(input.props.keyboardType).toBe('decimal-pad');
    expect(await typed('18,4')).toBe('18,4');
  });
});

// #154, found on the simulator: a drag that begins and ends inside a note closed the keyboard, and React
// Native then read it as a press on the note and opened it again. The note may hand its touch over.
it.each([false, true])('lets the page take over a drag that begins in the field (multiline %p)', async (multiline) => {
  const t = await render(<FormField label="Notes" value="" onChange={() => {}} scheme="light" multiline={multiline} />);
  expect(inputsOf(t)[0]?.props.rejectResponderTermination).toBe(false);
});
