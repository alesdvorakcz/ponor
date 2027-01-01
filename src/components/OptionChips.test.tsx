import { fireEvent, render, type RenderResult } from '@testing-library/react-native';
import { Text } from 'react-native';

import { heldStyleOf } from '../testing/pressableStyleOf';
import { setTextSize } from '../testing/textSize';
import { themeFor } from '../theme/resolve';
import { makeStyles } from '../theme/styles';
import { OptionChips } from './OptionChips';

// Same adaptation the other component tests in this repo note: `render` wraps its own
// `act()` and is async, and `root.queryAll(predicate)` searches host elements.
function findChip(t: RenderResult, label: string) {
  const [node] = t.root ? t.root.queryAll((n) => n.props?.accessibilityLabel === `Water: ${label}`) : [];
  if (!node) throw new Error(`OptionChips did not render a "${label}" chip`);
  return node;
}

const OPTIONS = ['salt', 'fresh'] as const;
const capitalize = (option: string) => option.charAt(0).toUpperCase() + option.slice(1);

function renderChips(props: Partial<Parameters<typeof OptionChips<'salt' | 'fresh'>>[0]> = {}) {
  return render(
    <OptionChips
      label="Water"
      value={null}
      options={OPTIONS}
      displayLabel={capitalize}
      onChange={() => {}}
      scheme="dark"
      {...props}
    />,
  );
}

it('reports the pressed option', async () => {
  const onChange = jest.fn();
  const t = await renderChips({ onChange });
  await fireEvent.press(findChip(t, 'Fresh'));
  expect(onChange).toHaveBeenCalledWith('fresh');
});

/**
 * **Pressing the chip that is already selected reports `''`.** This is the one contract the
 * component's two callers read differently and therefore the one worth pinning here rather
 * than in either screen: the dive form treats it as clearing the field (`optionalPicked`
 * treats `''` identically to never having picked anything), and Settings absorbs it, because
 * a unit system has no cleared state. Both readings depend on this being `''` and not, say,
 * the option again or nothing at all.
 */
it("reports '' when the already-selected option is pressed, so a caller can clear or ignore", async () => {
  const onChange = jest.fn();
  const t = await renderChips({ value: 'salt', onChange });
  await fireEvent.press(findChip(t, 'Salt'));
  expect(onChange).toHaveBeenCalledWith('');
});

// §0.6: "`surface` behind an unselected chip, `action` ink behind the selected one — the
// same invert the save control uses, so 'the chosen thing is the inverted thing' is one rule
// across the app." Both the fill and the ink, since a chip that inverted its ground and left
// its label in `fg` would be unreadable and would still pass a fill-only assertion.
it('inverts the chosen chip, ground and ink together', async () => {
  const styles = makeStyles('dark');
  const t = await renderChips({ value: 'salt' });
  const chipStyle = (label: string) =>
    [findChip(t, label).props.style].flat(5).filter(Boolean) as Record<string, unknown>[];
  expect(chipStyle('Salt')).toContain(styles.formChipSelected);
  expect(chipStyle('Fresh')).not.toContain(styles.formChipSelected);

  const inkOf = (label: string) => {
    const [text] = findChip(t, label).queryAll((n) => n.type === 'Text');
    return [text?.props.style].flat(5).filter(Boolean) as Record<string, unknown>[];
  };
  expect(inkOf('Salt')).toContain(styles.formChipTextSelected);
  expect(inkOf('Fresh')).not.toContain(styles.formChipTextSelected);
});

// #5: every option answers the finger by what it is drawn on. A chip or a tile is `surface` itself,
// so it fills `border` as a card does — a `surface` fill would not show; the chosen one is inverted
// and dims; the assumed chip, unfilled on the screen's ground, fills `surface` as a row does.
it('fills a held option by its own ground, and dims the chosen one', async () => {
  const theme = themeFor('dark');
  const chips = await renderChips({ value: 'salt' });
  expect(heldStyleOf(findChip(chips, 'Fresh')).backgroundColor).toBe(theme.border);
  expect(heldStyleOf(findChip(chips, 'Salt'))).toMatchObject({ opacity: 0.7, backgroundColor: theme.action });
  const assumed = await renderChips({ assumed: 'fresh' });
  expect(heldStyleOf(findChip(assumed, 'Fresh')).backgroundColor).toBe(theme.surface);
  const tiles = await renderChips({ layout: 'tiles', value: 'salt' });
  expect(heldStyleOf(findChip(tiles, 'Fresh')).backgroundColor).toBe(theme.border);
  expect(heldStyleOf(findChip(tiles, 'Salt')).opacity).toBe(0.7);
});

// #44: the size the app assumed stands in the row as a dashed, unfilled chip, and only while it
// is not the chosen one — a chosen chip is inverted, whatever was assumed. Pressing it chooses it.
it('outlines the assumed option, and drops the outline once something is chosen', async () => {
  const styles = makeStyles('dark');
  const onChange = jest.fn();
  const styleOf = (t: RenderResult, label: string) => [findChip(t, label).props.style].flat(5);
  const assumed = await renderChips({ assumed: 'fresh', onChange });
  expect(styleOf(assumed, 'Fresh')).toContain(styles.formChipAssumed);
  expect(styleOf(assumed, 'Salt')).not.toContain(styles.formChipAssumed);
  expect(findChip(assumed, 'Fresh').props.accessibilityState).toEqual({ selected: false });
  await fireEvent.press(findChip(assumed, 'Fresh'));
  expect(onChange).toHaveBeenCalledWith('fresh');

  const chosen = await renderChips({ assumed: 'fresh', value: 'fresh' });
  expect(styleOf(chosen, 'Fresh')).not.toContain(styles.formChipAssumed);
  expect(styleOf(chosen, 'Fresh')).toContain(styles.formChipSelected);
});

// A screen reader hears the field AND the value, so a diver moving through a form of chip
// rows can tell one row's "Salt" from another's — and the selection state is announced as
// state rather than baked into the words.
it('announces each chip as its field and its value, with its selection as state', async () => {
  const t = await renderChips({ value: 'fresh' });
  expect(findChip(t, 'Fresh').props.accessibilityRole).toBe('button');
  expect(findChip(t, 'Fresh').props.accessibilityState).toEqual({ selected: true });
  expect(findChip(t, 'Salt').props.accessibilityState).toEqual({ selected: false });
});

// --- §0.6, M1h: one carried mark and one clear for the whole group ---

/** Every text child in the tree, so a test can read what the label row says. */
function textIn(t: RenderResult): string[] {
  return (t.root ? t.root.queryAll((n) => n.type === 'Text') : [])
    .flatMap((n) => n.children)
    .filter((c): c is string => typeof c === 'string');
}

/** Every control in the tree, including this component's own root — `queryAll` walks
 * descendants only, and the root is a `View` here rather than a control, but the sweep is
 * written this way so it cannot go half-blind if that ever changes. */
function buttonsOf(t: RenderResult) {
  if (!t.root) return [];
  return [t.root, ...t.root.queryAll(() => true)].filter((n) => n.props?.accessibilityRole === 'button');
}

function clearOf(t: RenderResult) {
  return buttonsOf(t).find((n) => String(n.props?.accessibilityLabel ?? '') === 'Clear carried Water');
}

/** Every drawn mark, by the host node a real `SymbolView` resolves to — see
 * `CarriedMark.test.tsx` for why that name and not "something icon-shaped". */
function marksIn(t: RenderResult) {
  return t.root ? t.root.queryAll((n) => typeof n.type === 'string' && n.type.includes('SymbolModule')) : [];
}

// The three states, on one control, in one test — because the rule is a distinction and each
// state alone is satisfiable by an implementation that has lost it: a component that drew the
// mark unconditionally passes "carried shows one", and one that drew nothing passes "a fresh
// row shows none".
it('reads three different ways for never-carried, carried and cleared', async () => {
  const fresh = await renderChips();
  expect(clearOf(fresh)).toBeUndefined();
  expect(textIn(fresh)).not.toContain('Not set · cleared');
  expect(marksIn(fresh)).toHaveLength(0);

  const carried = await renderChips({ value: 'salt', carried: true, onClear: () => {} });
  expect(clearOf(carried)).toBeDefined();
  expect(textIn(carried)).not.toContain('Not set · cleared');

  const cleared = await renderChips({ value: '', cleared: true });
  expect(textIn(cleared)).toContain('Not set · cleared');
  // Nothing left to clear: the value is already gone.
  expect(clearOf(cleared)).toBeUndefined();
});

// **The marks, counted on the carried row and not only on the fresh one.** Deleting the return
// mark from this component left the whole 1646-test suite green: the count above asked the
// fresh row for zero and never asked the carried row for anything, which is precisely the
// asymmetry this file's own comment three lines up warns about — "one that drew nothing passes
// 'a fresh row shows none'". Six carried rows on the dive form could lose the sheet's mark with
// nothing to say so. `FormField.test.tsx` had the strong version of this from the start; this
// is it, mirrored.
//
// Two on a carried row, and the identity of each is asserted rather than the count alone: the
// count is satisfied by two rings.
it('draws the return mark and the ring on the carried row, and neither anywhere else', async () => {
  const carried = await renderChips({ value: 'salt', carried: true, onClear: () => {} });
  expect(marksIn(carried).map((n) => n.props.name)).toEqual(['return', 'xmark.circle']);

  const cleared = await renderChips({ value: '', cleared: true });
  expect(marksIn(cleared)).toHaveLength(0);

  const fresh = await renderChips({ value: 'salt' });
  expect(marksIn(fresh)).toHaveLength(0);
});

// The tag's dot is typography, and a screen reader unaided reads it out. Defended
// on `FormField` from the start and not here, so a diver on a cleared CHIP row heard exactly
// the thing `clearedAnnouncement` exists to prevent — the same guarantee written once and not
// mirrored.
it('announces the tag as a word, not as punctuation', async () => {
  const t = await renderChips({ value: '', cleared: true });
  const tag = (t.root ? t.root.queryAll((n) => n.type === 'Text') : []).find(
    (n) => String(n.children[0] ?? '') === 'Not set · cleared',
  );
  expect(tag?.props?.accessibilityLabel).toBe('cleared');
});

// #5: a chip group the diver threw away reads the form's one empty word with the tag after it — and
// still says only *cleared* out loud.
it('reads Not set · cleared on a cleared chip group', async () => {
  const t = await renderChips({ value: '', cleared: true });
  expect(textIn(t)).toContain('Not set · cleared');
  const tag = (t.root ? t.root.queryAll((n) => n.type === 'Text') : []).find(
    (n) => String(n.children[0] ?? '') === 'Not set · cleared',
  );
  expect(tag?.props?.accessibilityLabel).toBe('cleared');
});

// §0.6/the sheet: the clear belongs to the FIELD, on its label row, and there is one of it —
// not one per chip. A control attached to a chip would be a second thing that chip's own press
// already does, and a mark on the selected chip would read as a fact about that option rather
// than about the field.
it('offers exactly one clear for the whole group, and it is not a chip', async () => {
  const t = await renderChips({ value: 'salt', carried: true, onClear: () => {} });
  const clears = buttonsOf(t).filter((n) => String(n.props?.accessibilityLabel ?? '').startsWith('Clear '));
  expect(clears).toHaveLength(1);
  // The chips are still exactly the vocabulary, with no extra control among them: a clear
  // that had been added per chip would show up here as four buttons for two options.
  expect(buttonsOf(t)).toHaveLength(OPTIONS.length + 1);
  // And it announces no selection, which is what tells it apart from a chip for a screen
  // reader as well as for the form's own "every option control" sweep, which is keyed on
  // exactly this. (`selected`, not the whole `accessibilityState`: RN's `Pressable` always
  // hands the host node an object with every state key present and undefined.)
  expect(clearOf(t)?.props.accessibilityState?.selected).toBeUndefined();
});

// The two gestures that empty this control are different gestures, and the caller has to be
// able to tell them apart — the whole cleared state hangs on it. Pressing the selected chip is
// the diver *choosing* (a deselection), and reports `''` through `onChange` exactly as it
// always has; pressing the ring is the diver saying the value was never theirs.
it('tells deselecting a chip apart from clearing the field', async () => {
  const onChange = jest.fn();
  const onClear = jest.fn();
  const t = await renderChips({ value: 'salt', carried: true, onChange, onClear });

  await fireEvent.press(findChip(t, 'Salt'));
  expect(onChange).toHaveBeenCalledWith('');
  expect(onClear).not.toHaveBeenCalled();

  const clear = clearOf(t);
  if (!clear) throw new Error('no clear control found');
  await fireEvent.press(clear);
  expect(onClear).toHaveBeenCalledTimes(1);
  // ...and clearing is not routed through the typing path, which would leave the caller unable
  // to tell it from the press above.
  expect(onChange).toHaveBeenCalledTimes(1);
});

// `cleared` is a claim about a gesture and `Not set · cleared` is a claim about what the row holds, so
// a row with a chosen chip must never say it is empty. Here the contradiction would be visible twice over — an inverted chip beside a
// tag saying nothing is set.
it('never says cleared over a chip the diver has since chosen', async () => {
  const t = await renderChips({ value: 'salt', cleared: true });
  expect(textIn(t)).not.toContain('Not set · cleared');
});

// The row a fresh field draws must be exactly the row it drew before any of this existed —
// which is most of this form's chip rows (§2.1 marks six of the twelve fresh). Whole-tree
// equality rather than a query, because "unchanged" is a claim about everything, including the
// props a query would not think to ask about.
it('is unchanged for a field that carried nothing', async () => {
  const bare = await renderChips({ value: 'salt' });
  const given = await renderChips({ value: 'salt', carried: false, cleared: false, onClear: () => {} });
  expect(JSON.stringify(given.toJSON())).toBe(JSON.stringify(bare.toJSON()));
});

// §0.6: the icon "supplements the label rather than replacing it — never an icon alone", and
// its tint is handed OUT so a symbol beside the label inverts with it instead of staying
// `fg` on an `action` ground where it would vanish. Both halves: the label survives, and the
// selected chip's icon is given the selected ink.
it('draws an icon beside the label, tinted to match whichever ink that chip wears', async () => {
  const styles = makeStyles('dark');
  const seen: { option: string; tint: unknown }[] = [];
  const t = await renderChips({
    value: 'salt',
    icon: (option, tintColor) => {
      seen.push({ option, tint: tintColor });
      return <Text>{`icon-${option}`}</Text>;
    },
  });
  expect(seen).toEqual([
    { option: 'salt', tint: styles.formChipTextSelected.color },
    { option: 'fresh', tint: styles.formChipText.color },
  ]);
  // The label is still there beside it.
  const labels = findChip(t, 'Salt')
    .queryAll((n) => n.type === 'Text')
    .flatMap((n) => n.children);
  expect(labels).toContain('Salt');
  expect(labels).toContain('icon-salt');
});

// Issue #19's *New dive site* page says *from this dive* over a chip row it prefilled. The word sits
// at the label row's trailing edge in the caption's muted mono — and never beside `Not set · cleared`, which
// says the row holds nothing.
it('draws a caption at the label row’s trailing edge, and not over a cleared row', async () => {
  const styles = makeStyles('dark');
  const captioned = (t: RenderResult) =>
    (t.root?.queryAll((n) => n.type === 'Text' && [n.props.style].flat().includes(styles.formFieldCaption)) ?? []).map(
      (n) => n.children.join(''),
    );
  expect(captioned(await renderChips({ value: 'salt', caption: 'from this dive' }))).toEqual(['from this dive']);
  expect(captioned(await renderChips({ value: null, cleared: true, caption: 'from this dive' }))).toEqual([]);
  expect(captioned(await renderChips({ value: 'salt' }))).toEqual([]);
});

// --- §0.6, issue #6: the same choice, laid out as tiles with Ponor's drawn icon over the word ---

function tilesOf(t: RenderResult) {
  return t.root
    ? t.root.queryAll((n) => typeof n.props?.accessibilityLabel === 'string' && n.props.accessibilityLabel.startsWith('Water: '))
    : [];
}
const flat = (style: unknown) => Object.assign({}, ...([style].flat(5).filter(Boolean) as object[])) as Record<string, unknown>;

it('lays the options out as tiles, three to a row, with the icon above the word', async () => {
  const styles = makeStyles('dark');
  const t = await renderChips({ layout: 'tiles', icon: (option) => <Text>{`icon-${option}`}</Text> });
  // One row of three slots for two options: the empty slot keeps both tiles a third wide.
  const rows = t.root!.queryAll((n) => [n.props?.style].flat().includes(styles.formTileRow));
  expect(rows).toHaveLength(1);
  expect(rows[0]!.children).toHaveLength(3);
  for (const tile of tilesOf(t)) {
    expect([tile.props.style].flat(5)).toContain(styles.formTile);
    const words = tile.queryAll((n) => n.type === 'Text').map((n) => n.children.join(''));
    // The icon first, then the word: §0.6's icon supplements the label, never replaces it.
    expect(words).toHaveLength(2);
    expect(words[0]).toMatch(/^icon-/);
  }
});

it('hands the icon the ink AND the ground the chosen tile wears', async () => {
  const styles = makeStyles('light');
  const seen: Record<string, [unknown, unknown]> = {};
  await renderChips({
    scheme: 'light',
    layout: 'tiles',
    value: 'salt',
    icon: (option, ink, ground) => {
      seen[option] = [ink, ground];
      return null;
    },
  });
  // A knock in the drawing is filled with the ground, so the chosen tile's icon must get the
  // inverted ground, or its knocks would leave pale patches on the dark tile.
  expect(seen.salt).toEqual([styles.formTileTextSelected.color, styles.formTileSelected.backgroundColor]);
  expect(seen.fresh).toEqual([styles.formTileText.color, styles.formTile.backgroundColor]);
});

// §0.5: labels wrap rather than truncate. A two-line cap held at the default size and ellipsized
// *Jedna láhev* at the largest accessibility sizes (final review), so the label wraps as far as
// it needs and the tile, which only has a `minHeight`, grows with it.
it('lets a long label wrap as far as it needs instead of clipping it', async () => {
  const t = await renderChips({ layout: 'tiles' });
  const [word] = tilesOf(t)[0]!.queryAll((n) => n.type === 'Text');
  expect(word!.props.numberOfLines).toBeUndefined();
  expect(flat(word!.props.style).textAlign).toBe('center');
});

// Found on the simulator: a tile's padding and border count toward its width under `flex: 1`, so
// the empty slot that pads a short row has to carry the same, or the short row's tiles come out
// wider than a full row's (*Semidry* and *Dry* under *None · Shorty · Wet*).
it('keeps a short row’s tiles the width of a full row’s', async () => {
  const styles = makeStyles('dark');
  const t = await renderChips({ layout: 'tiles' });
  const [spacer] = t.root!.queryAll((n) => n.type === 'View' && [n.props.style].flat(3).includes(styles.formTileSpacer));
  const slot = flat(spacer!.props.style);
  const tile = flat(tilesOf(t)[0]!.props.style);
  expect([slot.flex, slot.paddingHorizontal, slot.borderWidth]).toEqual([tile.flex, tile.paddingHorizontal, tile.borderWidth]);
});

it('grows with the text instead of clipping it', async () => {
  const three = flat(tilesOf(await renderChips({ layout: 'tiles' }))[0]!.props.style);
  expect(three.minHeight).toBe(88);
  expect(three.height).toBeUndefined();
  const four = flat(tilesOf(await renderChips({ layout: 'tiles', columns: 4 }))[0]!.props.style);
  expect(four.minHeight).toBe(80);
  expect(four.height).toBeUndefined();
});

it('selects, deselects, announces and carries exactly as chips do', async () => {
  const onChange = jest.fn();
  const onClear = jest.fn();
  const t = await renderChips({ layout: 'tiles', value: 'salt', carried: true, onChange, onClear });
  await fireEvent.press(findChip(t, 'Fresh'));
  expect(onChange).toHaveBeenLastCalledWith('fresh');
  await fireEvent.press(findChip(t, 'Salt'));
  expect(onChange).toHaveBeenLastCalledWith('');
  expect(findChip(t, 'Salt').props.accessibilityRole).toBe('button');
  expect(findChip(t, 'Salt').props.accessibilityState).toEqual({ selected: true });
  expect(findChip(t, 'Fresh').props.accessibilityState).toEqual({ selected: false });
  expect(marksIn(t).map((n) => n.props.name)).toEqual(['return', 'xmark.circle']);
  await fireEvent.press(clearOf(t)!);
  expect(onClear).toHaveBeenCalledTimes(1);
});

describe('quietOptions (#57)', () => {
  it('draws a listed option at the quiet opacity, shuts it and says so to a screen reader', async () => {
    const onChange = jest.fn();
    const t = await renderChips({ onChange, quietOptions: ['fresh'] });
    const quiet = findChip(t, 'Fresh');
    expect(quiet.props.accessibilityState).toMatchObject({ disabled: true });
    const style = [quiet.props.style].flat(5).reduce((all, one) => ({ ...all, ...one }), {});
    expect(style.opacity).toBe(makeStyles('dark').optionChipQuiet.opacity);
    expect(makeStyles('dark').optionChipQuiet.opacity).toBe(0.35);
    await fireEvent.press(quiet);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('leaves the other options as they were', async () => {
    const onChange = jest.fn();
    const t = await renderChips({ onChange, quietOptions: ['fresh'] });
    const open = findChip(t, 'Salt');
    expect(open.props.accessibilityState?.disabled).not.toBe(true);
    await fireEvent.press(open);
    expect(onChange).toHaveBeenCalledWith('salt');
  });
});

// #200: at a large text size a row's value goes under its label. A carried group has no value there, only
// its mark and its ring, and they stay at the end of the label's line.
it('keeps a carried group’s mark and ring on the label’s line at a large text size', async () => {
  setTextSize(3.571);
  const large = makeStyles('dark', 3.571);
  const headOf = async (props: Parameters<typeof renderChips>[0]) => {
    const t = await renderChips(props);
    return t.root!.queryAll((n) => [n.props?.style].flat().some((style) => style === large.formFieldLine || style === large.formFieldRow))[0]?.props.style;
  };
  expect(await headOf({ value: 'salt', carried: true, onClear: () => {} })).toBe(large.formFieldLine);
  expect(await headOf({ value: 'salt' })).toBe(large.formFieldRow);
});
