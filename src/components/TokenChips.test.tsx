import { fireEvent, render, type RenderResult } from '@testing-library/react-native';
import { Text } from 'react-native';

import { themeFor } from '../theme/resolve';
import { makeStyles } from '../theme/styles';
import { heldStyleOf } from '../testing/pressableStyleOf';
import { paint, paintOf } from '../testing/svgPaint';
import { unexpectedGraphics } from '../testing/unexpectedGraphics';
import { TokenChips, TokenGrid } from './TokenChips';

type Kind = 'wreck' | 'reef' | 'wall';
const OPTIONS: readonly Kind[] = ['wreck', 'reef', 'wall'];
const capitalize = (option: string) => option.charAt(0).toUpperCase() + option.slice(1);

function renderChips(props: Partial<Parameters<typeof TokenChips<Kind>>[0]> = {}) {
  return render(
    <TokenChips
      label="Type"
      values={[]}
      options={OPTIONS}
      displayLabel={capitalize}
      onChange={() => {}}
      scheme="dark"
      {...props}
    />,
  );
}

function findChip(t: RenderResult, label: string) {
  const [node] = t.root ? t.root.queryAll((n) => n.props?.accessibilityLabel === `Type: ${label}`) : [];
  if (!node) throw new Error(`TokenChips did not render a "${label}" chip`);
  return node;
}

it('keeps the vocabulary’s order whatever order the chips are pressed in', async () => {
  const onChange = jest.fn();
  const t = await renderChips({ values: ['wall'], onChange });
  await fireEvent.press(findChip(t, 'Wreck'));
  expect(onChange).toHaveBeenCalledWith(['wreck', 'wall']);
});

it('takes a chip off when it is pressed again', async () => {
  const onChange = jest.fn();
  const t = await renderChips({ values: ['wreck', 'wall'], onChange });
  await fireEvent.press(findChip(t, 'Wreck'));
  expect(onChange).toHaveBeenCalledWith(['wall']);
});

it('keeps a token this build does not know, after the ones it offers', async () => {
  const onChange = jest.fn();
  const t = await renderChips({ values: ['wall', 'cavern' as Kind], onChange });
  await fireEvent.press(findChip(t, 'Reef'));
  expect(onChange).toHaveBeenCalledWith(['reef', 'wall', 'cavern']);
});

it('announces each chip as a checkbox with its state', async () => {
  const t = await renderChips({ values: ['reef'] });
  const reef = findChip(t, 'Reef');
  expect(reef.props.accessibilityRole).toBe('checkbox');
  expect(reef.props.accessibilityState).toMatchObject({ checked: true });
  expect(findChip(t, 'Wall').props.accessibilityState).toMatchObject({ checked: false });
});

it('inverts a chosen chip, ground and ink together', async () => {
  const styles = makeStyles('dark');
  const t = await renderChips({ values: ['reef'] });
  expect([findChip(t, 'Reef').props.style].flat(5)).toContain(styles.formChipSelected);
  expect([findChip(t, 'Wall').props.style].flat(5)).not.toContain(styles.formChipSelected);
});

it('shuts every chip while disabled', async () => {
  const onChange = jest.fn();
  const t = await renderChips({ disabled: true, onChange });
  for (const label of ['Wreck', 'Reef', 'Wall']) {
    expect(findChip(t, label).props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(findChip(t, label));
  }
  expect(onChange).not.toHaveBeenCalled();
});

it('draws its caption in the label row', async () => {
  const styles = makeStyles('dark');
  const captioned = (t: RenderResult) =>
    (t.root ? t.root.queryAll((n) => n.type === 'Text' && [n.props.style].flat(3).includes(styles.formFieldCaption)) : []).flatMap(
      (n) => n.children,
    );
  expect(captioned(await renderChips({ caption: 'from this dive' }))).toEqual(['from this dive']);
  expect(captioned(await renderChips())).toEqual([]);
});

it('paints nothing of its own', async () => {
  const t = await renderChips({ values: ['reef'], caption: 'x' });
  expect(unexpectedGraphics(t, 'dark')).toHaveLength(0);
});

// --- issue #6: the same set, as tiles ---

it('keeps a token this build does not offer when a tile is toggled', async () => {
  const onChange = jest.fn();
  const t = await renderChips({ layout: 'tiles', values: ['wreck', 'cavern' as Kind], onChange });
  await fireEvent.press(findChip(t, 'Reef'));
  expect(onChange).toHaveBeenCalledWith(['wreck', 'reef', 'cavern']);
});

it('draws a tile per option with the icon over the word, checked tiles inverted with their icon', async () => {
  const styles = makeStyles('dark');
  const seen: Record<string, [unknown, unknown]> = {};
  const t = await renderChips({
    layout: 'tiles',
    values: ['reef'],
    icon: (option, ink, ground) => {
      seen[option] = [ink, ground];
      return null;
    },
  });
  expect([findChip(t, 'Reef').props.style].flat(5)).toContain(styles.formTileSelected);
  expect([findChip(t, 'Wreck').props.style].flat(5)).not.toContain(styles.formTileSelected);
  expect(findChip(t, 'Reef').props.accessibilityRole).toBe('checkbox');
  expect(seen.reef).toEqual([styles.formTileTextSelected.color, styles.formTileSelected.backgroundColor]);
  expect(seen.wreck).toEqual([styles.formTileText.color, styles.formTile.backgroundColor]);
});

// --- #63: a carried member wears the return mark in its tile's corner ---

/** The SF Symbols drawn inside one tile — the return mark is the only one a tile can hold (its
 * icon, when it has one, is Ponor's own drawing, never a symbol). */
function symbolsInside(node: ReturnType<typeof findChip>) {
  return node.queryAll((n) => typeof n.type === 'string' && n.type.includes('SymbolModule'));
}

it('draws the return mark in the corner of a checked tile it is told was carried, and on no other', async () => {
  const styles = makeStyles('dark');
  const t = await renderChips({ layout: 'tiles', values: ['reef', 'wall'], marked: new Set<Kind>(['reef', 'wreck']) });
  const [mark] = symbolsInside(findChip(t, 'Reef'));
  expect(mark?.props.name).toBe('return');
  // The canvas's corner mark: smaller than a row's, in the chosen tile's own ink.
  expect(mark?.props.size).toBe(12);
  expect(mark?.props.tintColor).toBe(styles.carriedMarkChosenInk.color);
  expect(styles.carriedMarkChosenInk.color).toBe(styles.formTileTextSelected.color);
  const corner = findChip(t, 'Reef').queryAll((n) => [n.props.style].flat(3).includes(styles.formTileCarriedMark));
  expect(corner).toHaveLength(1);
  // Checked but not carried, and carried but not checked: neither wears it.
  expect(symbolsInside(findChip(t, 'Wall'))).toHaveLength(0);
  expect(symbolsInside(findChip(t, 'Wreck'))).toHaveLength(0);
});

it('says a carried tile is carried in the words a carried row’s clear control says it', async () => {
  const t = await renderChips({ layout: 'tiles', values: ['reef', 'wall'], marked: new Set<Kind>(['reef']) });
  expect(findChip(t, 'Reef').props.accessibilityHint).toBe('Clear carried Reef');
  // The label is untouched, so the tile is still found and heard by what it is.
  expect(findChip(t, 'Reef').props.accessibilityLabel).toBe('Type: Reef');
  expect(findChip(t, 'Wall').props.accessibilityHint).toBeUndefined();
});

it('marks nothing when nothing was carried, the tree it drew before', async () => {
  const t = await renderChips({ layout: 'tiles', values: ['reef'] });
  expect(symbolsInside(findChip(t, 'Reef'))).toHaveLength(0);
  expect(findChip(t, 'Reef').props.accessibilityHint).toBeUndefined();
});

it('paints nothing of its own with a carried tile', async () => {
  const t = await renderChips({ layout: 'tiles', values: ['reef'], marked: new Set<Kind>(['reef']) });
  expect(unexpectedGraphics(t, 'dark')).toHaveLength(0);
});

it('draws what it is given under its options, inside the same field', async () => {
  const styles = makeStyles('dark');
  const t = await renderChips({ children: <Text>under the set</Text> });
  // The field is the component's own root, which `queryAll` never returns, so it is looked at too.
  const field = (t.root ? [t.root, ...t.root.queryAll(() => true)] : []).find((n) => [n.props.style].flat(3).includes(styles.formField));
  expect(field?.queryAll((n) => n.type === 'Text').flatMap((n) => n.children)).toContain('under the set');
});

// The grid alone, for a second set of the same field's options under the first (#63's *Other
// features*): the same press, the same kept tokens, no label row of its own.
it('toggles a member from a second grid of the same field, keeping the members the first one shows', async () => {
  const onChange = jest.fn();
  const t = await render(
    <TokenGrid label="Type" values={['wall', 'cavern' as Kind]} options={['reef'] as const} displayLabel={capitalize} onChange={onChange} scheme="dark" />,
  );
  expect(textOf(t)).not.toContain('Type');
  await fireEvent.press(findChip(t, 'Reef'));
  expect(onChange).toHaveBeenCalledWith(['reef', 'wall', 'cavern']);
});

function textOf(t: RenderResult): string[] {
  return (t.root ? t.root.queryAll((n) => n.type === 'Text') : []).flatMap((n) => n.children).filter((c): c is string => typeof c === 'string');
}

// --- #58: a note under a tile's word, and a tile that adds to the options ---

it('draws a note under a tile’s word in the tile’s own ink, and says it after the word', async () => {
  const styles = makeStyles('dark');
  const t = await renderChips({
    layout: 'tiles',
    values: ['reef'],
    noteFor: (option) => (option === 'wall' ? undefined : 'retired'),
  });
  const noteIn = (label: string) =>
    findChip(t, label).queryAll((n) => n.type === 'Text' && [n.props.style].flat(3).includes(styles.formTileNote));
  const [checked] = noteIn('Reef, retired');
  const [unchecked] = noteIn('Wreck, retired');
  expect(checked?.children).toEqual(['retired']);
  // A chosen tile inverts, so its note takes the chosen ink with the word over it.
  expect([checked?.props.style].flat(3)).toContain(styles.formTileTextSelected);
  expect([unchecked?.props.style].flat(3)).not.toContain(styles.formTileTextSelected);
  // No note, no caption — and the label is the plain one.
  expect(findChip(t, 'Wall').queryAll((n) => n.type === 'Text')).toHaveLength(1);
});

it('draws the extra tile last, dashed and unfilled, as a button that is never a member', async () => {
  const styles = makeStyles('dark');
  const onChange = jest.fn();
  const onPress = jest.fn();
  const t = await renderChips({
    layout: 'tiles',
    values: ['reef'],
    onChange,
    extraTile: { label: 'Add item', accessibilityLabel: 'Type: Add item', onPress },
  });
  const add = findChip(t, 'Add item');
  expect(add.props.accessibilityRole).toBe('button');
  expect(add.props.accessibilityState?.checked).toBeUndefined();
  expect(add.props.accessibilityState?.selected).toBeUndefined();
  expect([add.props.style].flat(5)).toEqual(expect.arrayContaining([styles.formTile, styles.formTileAdd]));
  expect([add.props.style].flat(5)).not.toContain(styles.formTileSelected);
  expect(styles.formTileAdd).toMatchObject({
    borderStyle: 'dashed',
    borderColor: styles.formTile.borderColor,
    backgroundColor: 'transparent',
  });
  // The word in muted ink, under the drawn +.
  const word = add.queryAll((n) => n.type === 'Text')[0];
  expect(word?.children).toEqual(['Add item']);
  expect([word?.props.style].flat(3)).toContain(styles.formTileAddText);
  // The + is Ponor's own drawing, stroked in that muted ink and nothing else.
  const strokes = add.queryAll((n) => n.type === 'RNSVGPath').map((p) => paintOf(p, 'stroke'));
  expect(strokes.length).toBeGreaterThan(0);
  expect(new Set(strokes)).toEqual(new Set([paint(styles.formTileAddText.color as string)]));

  await fireEvent.press(add);
  expect(onPress).toHaveBeenCalledTimes(1);
  expect(onChange).not.toHaveBeenCalled();

  // The last cell of the grid: three options and the extra make two rows, the second padded.
  const wearing = (style: object) => (n: { type: unknown; props: { style?: unknown } }) =>
    n.type === 'View' && [n.props.style].flat(3).includes(style);
  const rows = t.root ? t.root.queryAll(wearing(styles.formTileRow)) : [];
  expect(rows).toHaveLength(2);
  expect(rows[1]?.queryAll((n) => n.props?.accessibilityLabel === 'Type: Add item')).toHaveLength(1);
  expect(rows[1]?.queryAll(wearing(styles.formTileSpacer))).toHaveLength(2);
});

// #5: unfilled on the screen's ground, the extra tile fills `surface` while held, as a row does.
it('fills the held extra tile with surface', async () => {
  const t = await renderChips({
    layout: 'tiles',
    extraTile: { label: 'Add item', accessibilityLabel: 'Type: Add item', onPress: () => {} },
  });
  expect(heldStyleOf(findChip(t, 'Add item')).backgroundColor).toBe(themeFor('dark').surface);
});

it('paints nothing of its own with a note and the extra tile', async () => {
  const t = await renderChips({
    layout: 'tiles',
    values: ['reef'],
    noteFor: () => 'retired',
    extraTile: { label: 'Add item', accessibilityLabel: 'Add item', onPress: () => {} },
  });
  expect(unexpectedGraphics(t, 'dark')).toHaveLength(0);
});
