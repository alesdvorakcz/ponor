import { fireEvent, render, type RenderResult } from '@testing-library/react-native';
import { Text } from 'react-native';

import { makeStyles } from '../theme/styles';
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
