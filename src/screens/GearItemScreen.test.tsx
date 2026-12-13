// The package's own official Jest mock for the safe-area hook this screen's root reads; imported first
// and named `mock...` for the babel-plugin-jest-hoist reason CertificationScreen.test.tsx records.
import mockSafeAreaContext from 'react-native-safe-area-context/jest/mock';

import { act, cleanup, fireEvent, render, type RenderResult } from '@testing-library/react-native';
import { router } from 'expo-router';
import { StyleSheet } from 'react-native';

import { createGearItem, softDeleteGearItem, updateGearItem } from '../db/gearItems';
import { useGearItems, useGearUse } from '../db/useGearItems';
import { type GearUse } from '../domain/gear';
import { type GearItem } from '../domain/types';
import { useDiscardGuard, type DiscardGuard } from '../hooks/useDiscardGuard';
import { openNewGearItem } from '../navigation/gearPick';
import { confirmDestructive, type DestructiveConfirmation } from '../platform/confirmDestructive';
import { unexpectedGraphics } from '../testing/unexpectedGraphics';
import { themeFor } from '../theme/resolve';
import { makeStyles } from '../theme/styles';
import GearItemScreen from './GearItemScreen';

jest.mock('react-native-safe-area-context', () => mockSafeAreaContext);
// The question before something half-written is left, at its own seam: `useDiscardGuard.test.tsx` runs it
// against the real router. What is this screen's is what counts as written, and when it may go freely.
const mockLeaveFreely = jest.fn();
jest.mock('../hooks/useDiscardGuard', () => ({ useDiscardGuard: jest.fn(() => mockLeaveFreely) }));
jest.mock('../db/useGearItems', () => ({ useGearItems: jest.fn(), useGearUse: jest.fn() }));
jest.mock('../db/gearItems', () => ({
  ...jest.requireActual('../db/gearItems'),
  createGearItem: jest.fn(),
  updateGearItem: jest.fn(),
  softDeleteGearItem: jest.fn(),
}));
// The owner of destructive chrome, mocked as the owner (CertificationScreen.test.tsx's reason).
jest.mock('../platform/confirmDestructive', () => ({ confirmDestructive: jest.fn() }));
jest.mock('expo-router', () => ({
  router: { back: jest.fn(), canGoBack: jest.fn(() => true), replace: jest.fn(), push: jest.fn() },
  useLocalSearchParams: jest.fn(() => ({})),
}));

/** What the screen last told the guard. */
const guard = () => (useDiscardGuard as jest.Mock).mock.lastCall![0] as DiscardGuard;
const mockUseGearItems = useGearItems as jest.Mock;
const mockUseGearUse = useGearUse as jest.Mock;
const mockCreate = createGearItem as jest.Mock;
const mockUpdate = updateGearItem as jest.Mock;
const mockSoftDelete = softDeleteGearItem as jest.Mock;
const mockConfirm = confirmDestructive as jest.Mock;
const mockBack = router.back as jest.Mock;
const mockPush = router.push as jest.Mock;

let seq = 0;
const item = (over: Partial<GearItem> = {}): GearItem => ({
  id: `gear-${String(seq++).padStart(4, '0')}`,
  name: 'Big torch',
  type: 'torch',
  retiredAt: null,
  createdAt: '2026-08-16T00:00:00.000Z',
  updatedAt: '2026-08-16T00:00:00.000Z',
  dirty: false,
  deletedAt: null,
  ...over,
});

function stub(
  items: GearItem[],
  use: Record<string, GearUse> = {},
  { useError, useResolved = true, error, resolved = true }: {
    useError?: Error;
    useResolved?: boolean;
    error?: Error;
    resolved?: boolean;
  } = {},
) {
  mockUseGearItems.mockImplementation(() => ({ items: [...items], resolved, error }));
  mockUseGearUse.mockImplementation(() => ({ use: new Map(Object.entries(use)), resolved: useResolved, error: useError }));
}

beforeEach(() => {
  jest.clearAllMocks();
  stub([]);
  mockConfirm.mockImplementation(() => {});
  (router.canGoBack as jest.Mock).mockReturnValue(true);
  mockCreate.mockImplementation((_db, input) => Promise.resolve(item({ id: 'new-id', ...input })));
  mockUpdate.mockImplementation(() => Promise.resolve());
  mockSoftDelete.mockImplementation(() => Promise.resolve());
});

afterEach(cleanup);

function textIn(t: RenderResult): string[] {
  return (t.root ? t.root.queryAll((n) => n.type === 'Text') : [])
    .flatMap((n) => n.children)
    .filter((c): c is string => typeof c === 'string');
}
function buttonLabels(t: RenderResult): string[] {
  return (t.root ? t.root.queryAll((n) => n.props?.accessibilityRole === 'button') : []).map((n) =>
    String(n.props?.accessibilityLabel ?? ''),
  );
}
function control(t: RenderResult, label: string) {
  const node = t.root?.queryAll((n) => n.props?.accessibilityRole === 'button' && n.props?.accessibilityLabel === label)[0];
  if (!node) throw new Error(`no control labelled "${label}"`);
  return node;
}
async function press(t: RenderResult, label: string) {
  await act(async () => {
    fireEvent.press(control(t, label));
  });
}
function nameField(t: RenderResult) {
  return t.root?.queryAll((n) => n.type === 'TextInput' && n.props?.accessibilityLabel === 'Name')[0];
}
async function typeName(t: RenderResult, value: string) {
  const field = nameField(t);
  if (!field) throw new Error('no name field');
  await act(async () => {
    fireEvent.changeText(field, value);
  });
}
async function openEdit(target: GearItem, use: Record<string, GearUse> = {}, extra: Parameters<typeof stub>[2] = {}) {
  stub([target], use, extra);
  return render(<GearItemScreen mode="edit" gearId={target.id} />);
}

describe('a new item', () => {
  it('opens with nothing chosen, and refuses a save with neither a name nor a type', async () => {
    const t = await render(<GearItemScreen mode="create" />);
    expect(textIn(t)).toContain('New item');
    expect(nameField(t)?.props?.value).toBe('');
    expect(buttonLabels(t).filter((l) => l.startsWith('Type: ') && control(t, l).props.accessibilityState?.selected)).toEqual([]);
    expect(buttonLabels(t)).not.toContain('Delete item');

    await press(t, 'Add item');

    expect(textIn(t)).toContain('Give it a name or a type.');
    expect(mockCreate).not.toHaveBeenCalled();
    expect(mockBack).not.toHaveBeenCalled();
  });

  // An empty *Name* reads the word every empty row does (#5), announced as its value.
  it('reads Not set in an empty name', async () => {
    const t = await render(<GearItemScreen mode="create" />);
    expect(nameField(t)?.props?.accessibilityValue).toEqual({ text: 'Not set' });
    expect(nameField(t)?.props?.placeholder).toBeUndefined();
    expect(textIn(t)).toContain('Not set');
  });

  it('saves a name alone with the type null, and leaves', async () => {
    const t = await render(<GearItemScreen mode="create" />);
    await typeName(t, '  My mask ');
    await press(t, 'Add item');

    expect(mockCreate).toHaveBeenCalledTimes(1);
    expect(mockCreate.mock.calls[0][1]).toEqual({ name: 'My mask', type: null });
    expect(mockBack).toHaveBeenCalledTimes(1);
  });

  it('saves a type alone with the name null', async () => {
    const t = await render(<GearItemScreen mode="create" />);
    await press(t, 'Type: Torch');
    await press(t, 'Add item');

    expect(mockCreate.mock.calls[0][1]).toEqual({ name: null, type: 'torch' });
  });

  it('draws all twelve types', async () => {
    const t = await render(<GearItemScreen mode="create" />);
    expect(buttonLabels(t).filter((l) => l.startsWith('Type: '))).toHaveLength(12);
    expect(unexpectedGraphics(t, 'light')).toEqual([]);
  });

  it('with a token, completes it with the new id (the form gets it, the page closes once)', async () => {
    const onAdded = jest.fn();
    openNewGearItem(onAdded);
    const token = mockPush.mock.calls[0][0].params.token as string;
    const t = await render(<GearItemScreen mode="create" token={token} />);
    await typeName(t, 'Spare regulator');
    await press(t, 'Add item');

    expect(onAdded).toHaveBeenCalledWith('new-id');
    expect(mockBack).toHaveBeenCalledTimes(1);
  });

  // The page is still drawn while it slides away, and a press on it then is not a second item.
  it('adds one item and leaves once, however often it is pressed', async () => {
    const t = await render(<GearItemScreen mode="create" />);
    await typeName(t, 'Spare regulator');
    await press(t, 'Add item');
    await press(t, 'Add item');
    await press(t, 'Leave without saving');

    expect(mockCreate).toHaveBeenCalledTimes(1);
    expect(mockBack).toHaveBeenCalledTimes(1);
  });

  // The page has been left already, so a second way out would take the page under it.
  it('a save that lands after the page has gone leaves nothing', async () => {
    let written: (value: GearItem) => void = () => {};
    mockCreate.mockReturnValueOnce(new Promise<GearItem>((resolve) => (written = resolve)));
    const t = await render(<GearItemScreen mode="create" />);
    await typeName(t, 'Spare regulator');
    await press(t, 'Add item');
    await t.unmount();
    await act(async () => written(item({ id: 'new-id' })));
    expect(mockBack).not.toHaveBeenCalled();
  });

  // #177, found in review: closing the page forgets its token, and a browser's Forward opens the page
  // again with that very one. It stood there after the save, and a second press added a second item.
  it('opened again by Forward, adds one item and goes back to the form', async () => {
    const onAdded = jest.fn();
    openNewGearItem(onAdded);
    const token = mockPush.mock.lastCall![0].params.token as string;
    const closed = await render(<GearItemScreen mode="create" token={token} />);
    await closed.unmount();
    const t = await render(<GearItemScreen mode="create" token={token} />);
    await typeName(t, 'Spare regulator');
    await press(t, 'Add item');
    await press(t, 'Add item');

    expect(mockCreate).toHaveBeenCalledTimes(1);
    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(onAdded).not.toHaveBeenCalled();
  });

  it('with a token a browser’s reload has lost, leaves for Settings', async () => {
    (router.canGoBack as jest.Mock).mockReturnValueOnce(false);
    const t = await render(<GearItemScreen mode="create" token="lost-to-a-browser-reload" />);
    await typeName(t, 'Spare regulator');
    await press(t, 'Add item');

    expect(mockCreate).toHaveBeenCalledTimes(1);
    expect(router.replace).toHaveBeenCalledWith('/settings');
    expect(mockBack).not.toHaveBeenCalled();
  });

  it('says so and stays when the write fails', async () => {
    mockCreate.mockImplementation(() => Promise.reject(new Error('disk')));
    const t = await render(<GearItemScreen mode="create" />);
    await typeName(t, 'Fins');
    await press(t, 'Add item');

    expect(textIn(t)).toContain("Couldn't save that item. Try again.");
    expect(mockBack).not.toHaveBeenCalled();
  });
});

describe('an item in use', () => {
  it('shows the count and Retire, and Retire writes retiredAt with a typed rename, then leaves', async () => {
    const torch = item();
    const t = await openEdit(torch, { [torch.id]: { dives: 27 } });

    expect(textIn(t)).toContain('Used on 27 dives');
    expect(textIn(t)).toContain('It leaves the dive form, and stays on the 27 dives it went on.');
    expect(buttonLabels(t)).not.toContain('Delete item');

    await typeName(t, 'Small torch');
    await press(t, 'Retire item');

    expect(mockUpdate).toHaveBeenCalledTimes(1);
    const [, id, patch] = mockUpdate.mock.calls[0];
    expect(id).toBe(torch.id);
    expect(Object.keys(patch).sort()).toEqual(['name', 'retiredAt']);
    expect(patch.name).toBe('Small torch');
    expect(typeof patch.retiredAt).toBe('string');
    expect(mockBack).toHaveBeenCalledTimes(1);
  });

  it('a plain Save sends only what changed, never retiredAt (the server returns it as +00:00)', async () => {
    const torch = item({ retiredAt: '2026-11-20T10:00:00+00:00' });
    const t = await openEdit(torch, { [torch.id]: { dives: 3 } });
    await typeName(t, 'Torch 2');
    await press(t, 'Save item');

    expect(mockUpdate.mock.calls[0][2]).toEqual({ name: 'Torch 2' });
  });

  it('a plain Save with a changed type sends only the type', async () => {
    const torch = item();
    const t = await openEdit(torch, { [torch.id]: { dives: 3 } });
    await press(t, 'Type: Camera');
    await press(t, 'Save item');

    expect(mockUpdate.mock.calls[0][2]).toEqual({ type: 'camera' });
  });

  // Ruling R7, settled by the owner: a type a newer build wrote is flagged the way the dive form
  // flags an option it does not know — kept on save, replaced by picking a tile.
  describe('with a type this build does not know', () => {
    const NEWER = 'This value came from a newer version of Ponor. It is saved as it is — pick one of the options to replace it.';
    const selectedTypes = (t: RenderResult) =>
      buttonLabels(t).filter((l) => l.startsWith('Type: ') && control(t, l).props.accessibilityState?.selected);

    it('chooses no tile and says the value came from a newer version', async () => {
      const cave = item({ type: 'cavern' });
      const t = await openEdit(cave, { [cave.id]: { dives: 3 } });

      expect(selectedTypes(t)).toEqual([]);
      expect(textIn(t)).toContain(NEWER);
    });

    it('keeps it on a plain Save: a rename does not send the type', async () => {
      const cave = item({ type: 'cavern' });
      const t = await openEdit(cave, { [cave.id]: { dives: 3 } });
      await typeName(t, 'Cave reel');
      await press(t, 'Save item');

      expect(mockUpdate.mock.calls[0][2]).toEqual({ name: 'Cave reel' });
    });

    it('is replaced by a picked tile, which drops the note and is what Save sends', async () => {
      const cave = item({ type: 'cavern' });
      const t = await openEdit(cave, { [cave.id]: { dives: 3 } });
      await press(t, 'Type: Torch');

      expect(selectedTypes(t)).toEqual(['Type: Torch']);
      expect(textIn(t)).not.toContain(NEWER);

      await press(t, 'Save item');
      expect(mockUpdate.mock.calls[0][2]).toEqual({ type: 'torch' });
    });

    it('says nothing for a type not recorded (null is not foreign)', async () => {
      const plain = item({ type: null });
      const t = await openEdit(plain, { [plain.id]: { dives: 3 } });
      expect(textIn(t)).not.toContain(NEWER);
    });
  });

  it('refuses to rename the item away to nothing', async () => {
    const torch = item({ type: null });
    const t = await openEdit(torch, { [torch.id]: { dives: 3 } });
    await typeName(t, '   ');
    await press(t, 'Save item');

    expect(textIn(t)).toContain('Give it a name or a type.');
    expect(mockUpdate).not.toHaveBeenCalled();
  });
});

describe('an item that arrived with neither a name nor a type', () => {
  it('can be retired with nothing refused', async () => {
    const bare = item({ name: null, type: null });
    const t = await openEdit(bare, { [bare.id]: { dives: 3 } });
    await press(t, 'Retire item');
    expect(textIn(t)).not.toContain('Give it a name or a type.');
    expect(mockUpdate).toHaveBeenCalledTimes(1);
    expect(Object.keys(mockUpdate.mock.calls[0][2])).toEqual(['retiredAt']);
  });

  it('can be put back in use with nothing refused', async () => {
    const gone = item({ name: null, type: null, retiredAt: '2026-11-20T12:00:00.000Z' });
    const u = await openEdit(gone, { [gone.id]: { dives: 3 } });
    await press(u, 'Put back in use');
    expect(textIn(u)).not.toContain('Give it a name or a type.');
    expect(mockUpdate).toHaveBeenCalledTimes(1);
    expect(mockUpdate.mock.calls[0][2]).toEqual({ retiredAt: null });
  });
});

describe('a retired item', () => {
  const retired = () => item({ retiredAt: '2026-11-20T12:00:00.000Z' });

  it('says when, offers Put back in use, and that clears retiredAt', async () => {
    const torch = retired();
    const t = await openEdit(torch, { [torch.id]: { dives: 4 } });

    expect(textIn(t).some((l) => /^Retired 20 Nov 2026 · on 4 dives — the dive form no longer offers it\.$/.test(l))).toBe(true);
    expect(buttonLabels(t)).not.toContain('Retire item');
    expect(buttonLabels(t)).not.toContain('Delete item');

    await press(t, 'Put back in use');

    expect(mockUpdate).toHaveBeenCalledWith(expect.anything(), torch.id, { retiredAt: null });
    expect(mockBack).toHaveBeenCalledTimes(1);
  });

  // A retired item on dives is not deletable, and the line says how many it went on — the
  // count a dive written before diving is part of (#40), with no second figure beside it.
  it('says how many dives hold it, before the dash, the way an unretired item does', async () => {
    const torch = retired();
    const one = await openEdit(torch, { [torch.id]: { dives: 1 } });
    expect(textIn(one)).toContain('Retired 20 Nov 2026 · on 1 dive — the dive form no longer offers it.');
    expect(buttonLabels(one)).not.toContain('Delete item');

    const both = await openEdit(torch, { [torch.id]: { dives: 4 } });
    expect(textIn(both)).toContain('Retired 20 Nov 2026 · on 4 dives — the dive form no longer offers it.');
  });

  it('an unused retired item shows both Put back and Delete', async () => {
    const torch = retired();
    const t = await openEdit(torch);
    expect(buttonLabels(t)).toEqual(expect.arrayContaining(['Put back in use', 'Delete item']));
  });
});

describe('deleting', () => {
  it('is offered with no dive holding the item, and soft-deletes once confirmed', async () => {
    const torch = item();
    const t = await openEdit(torch);

    expect(textIn(t)).toContain('No dive has it, so it can go entirely.');
    expect(buttonLabels(t)).not.toContain('Retire item');
    await press(t, 'Delete item');
    expect(mockSoftDelete).not.toHaveBeenCalled();

    const asked = mockConfirm.mock.calls[0][0] as DestructiveConfirmation;
    expect(asked.title).toBe('Delete this item?');
    await act(async () => {
      asked.onConfirm();
    });

    expect(mockSoftDelete).toHaveBeenCalledWith(expect.anything(), torch.id);
    expect(mockBack).toHaveBeenCalledTimes(1);
  });

  it('is not offered while a single dive holds it, which also says so', async () => {
    const torch = item();
    const t = await openEdit(torch, { [torch.id]: { dives: 1 } });

    expect(textIn(t)).toContain('Used on 1 dive');
    expect(textIn(t).join(' ')).not.toContain('planned');
    expect(buttonLabels(t)).toContain('Retire item');
    expect(buttonLabels(t)).not.toContain('Delete item');
  });

  // Ruling R5: "could not count" is not "never used".
  it('is never offered when the count failed, and Retire stands in', async () => {
    const t = await openEdit(item(), {}, { useError: new Error('no db') });
    expect(buttonLabels(t)).not.toContain('Delete item');
    expect(buttonLabels(t)).toContain('Retire item');
  });

  it('is never offered before the count has answered', async () => {
    const t = await openEdit(item(), {}, { useResolved: false });
    expect(buttonLabels(t)).not.toContain('Delete item');
  });

  it('says so when the write rejects', async () => {
    mockSoftDelete.mockImplementation(() => Promise.reject(new Error('disk')));
    const t = await openEdit(item());
    await press(t, 'Delete item');
    await act(async () => {
      (mockConfirm.mock.calls[0][0] as DestructiveConfirmation).onConfirm();
    });
    expect(textIn(t)).toContain("Couldn't delete that item. Try again.");
    expect(mockBack).not.toHaveBeenCalled();
  });
});

// #5: Retire, Put back and Delete are bordered pills (the *My gear* board's rows were superseded),
// each with what it does as a muted caption under it.
describe('the actions, as pills with captions', () => {
  const theme = themeFor('light');
  const flat = (style: unknown) => StyleSheet.flatten(style as never) ?? {};

  it.each([
    ['Retire item', { dives: 27 }, null, 'It leaves the dive form, and stays on the 27 dives it went on.'],
    ['Put back in use', { dives: 4 }, '2026-11-20T12:00:00.000Z', null],
    ['Delete item', { dives: 0 }, null, 'No dive has it, so it can go entirely.'],
  ] as const)('draws %s as a pill, its note a caption under it', async (label, figures, retiredAt, note) => {
    const target = item({ retiredAt });
    const t = await openEdit(target, { [target.id]: figures });

    const [text] = control(t, label).queryAll((n) => n.type === 'Text' && n.children.includes(label));
    const words = flat(text?.props.style);
    expect(words.color).toBe(label === 'Delete item' ? theme.fgMuted : theme.fg);
    const shape = flat(text?.parent?.props.style);
    expect(shape).toMatchObject({ borderWidth: 1, borderColor: theme.border, borderRadius: 18 });
    if (note !== null) {
      const [said] = t.root!.queryAll((n) => n.type === 'Text' && n.children.includes(note));
      expect(said).toBeDefined();
      expect(flat(said?.props.style)).toMatchObject({
        fontSize: 11.5,
        lineHeight: 16,
        color: theme.fgMuted,
        paddingBottom: 14,
        paddingHorizontal: 16,
      });
    }
  });

  it('keeps the figures line above the actions in muted mono, on the column', async () => {
    const torch = item();
    const t = await openEdit(torch, { [torch.id]: { dives: 27 } });
    const [line] = t.root?.queryAll((n) => n.type === 'Text' && n.children.includes('Used on 27 dives')) ?? [];
    expect(flat(line?.props.style)).toMatchObject({
      fontSize: 12,
      color: theme.fgMuted,
      paddingTop: 4,
      paddingBottom: 14,
      paddingHorizontal: 16,
    });
  });
});

describe('an unknown id', () => {
  it('says the item is not found, once the list has answered', async () => {
    stub([item()]);
    const t = await render(<GearItemScreen mode="edit" gearId="nope" />);
    expect(textIn(t)).toContain("Couldn't find that item — it may have been deleted.");
    expect(buttonLabels(t)).toContain('Leave without saving');
  });

  it('says the list could not be read when it could not', async () => {
    stub([], {}, { error: new Error('x') });
    expect(textIn(await render(<GearItemScreen mode="edit" gearId="nope" />))).toContain("Couldn't load your gear. Try again.");
  });

  it('says nothing before the list has answered', async () => {
    stub([], {}, { resolved: false });
    expect(textIn(await render(<GearItemScreen mode="edit" gearId="nope" />))).toEqual(['‹ Cancel']);
  });
});

describe('the page’s acts (#5)', () => {
  const labelStyle = (t: RenderResult, label: string) =>
    control(t, label).queryAll((n: any) => n.type === 'Text')[0]!.props.style;
  const held = async (t: RenderResult, label: string) => {
    await fireEvent(control(t, label), 'responderGrant', { persist: () => {}, nativeEvent: {}, touchHistory: { touchBank: [] } });
    return StyleSheet.flatten(control(t, label).props.style as never) as Record<string, unknown>;
  };

  it('draws Retire item, Put back in use and Delete item as pills, Delete muted', async () => {
    const styles = makeStyles('light');
    const used = item();
    const retire = await openEdit(used, { [used.id]: { dives: 3 } });
    expect(labelStyle(retire, 'Retire item')).toBe(styles.outlinePillLabelBoxed);

    const back = await openEdit(item({ retiredAt: '2026-11-20T12:00:00.000Z' }));
    expect(labelStyle(back, 'Put back in use')).toBe(styles.outlinePillLabelBoxed);
    expect(labelStyle(back, 'Delete item')).toBe(styles.outlinePillLabelQuiet);

    const spare = await openEdit(item());
    expect(labelStyle(spare, 'Delete item')).toBe(styles.outlinePillLabelQuiet);
    expect(styles.outlinePillLabelQuiet.color).toBe(themeFor('light').fgMuted);
  });

  it('keeps each act’s note under it', async () => {
    const used = item();
    const t = await openEdit(used, { [used.id]: { dives: 3 } });
    const note = t.root!.queryAll(
      (n: any) => n.type === 'Text' && n.children.includes('It leaves the dive form, and stays on the 3 dives it went on.'),
    )[0]!;
    const holder = note.parent!;
    const has = (c: any) => c.queryAll?.((n: any) => n.props?.accessibilityLabel === 'Retire item').length > 0;
    const kids = holder.children as any[];
    expect(kids.findIndex(has)).toBeGreaterThanOrEqual(0);
    expect(kids.indexOf(note)).toBeGreaterThan(kids.findIndex(has));

    const spare = await openEdit(item());
    expect(textIn(spare)).toContain('No dive has it, so it can go entirely.');
  });

  it('holds a pill on surface and dims the save button and the way out', async () => {
    const t = await openEdit(item());
    await held(t, 'Delete item');
    const [words] = control(t, 'Delete item').queryAll((n) => n.type === 'Text');
    expect(StyleSheet.flatten(words!.parent!.props.style as never).backgroundColor).toBe(themeFor('light').surface);
    expect((await held(t, 'Save item')).opacity).toBe(0.7);
    expect((await held(t, 'Leave without saving')).opacity).toBe(0.7);
  });
});

// #143: the rail is on this page, so it is one press from any tab.
describe('leaving it half-written', () => {
  it('has something to lose once a name or a type is in, and not before', async () => {
    const t = await render(<GearItemScreen mode="create" />);
    expect(guard()).toMatchObject({ dirty: false, subject: 'gear', editing: false });
    await typeName(t, 'Torch');
    expect(guard().dirty).toBe(true);
    await typeName(t, '');
    expect(guard().dirty).toBe(false);
    await press(t, 'Type: Torch');
    expect(guard().dirty).toBe(true);
  });

  it('measures an item being edited against the item', async () => {
    const t = await openEdit(item({ name: 'Big torch', type: 'torch' }));
    expect(guard()).toMatchObject({ dirty: false, editing: true });
    await typeName(t, 'Bigger torch');
    expect(guard().dirty).toBe(true);
    await typeName(t, 'Big torch');
    expect(guard().dirty).toBe(false);
  });

  // A sync that brings a newer row under the open page has written nothing here (review of PR #172).
  it('has nothing to lose because the item changed elsewhere', async () => {
    const target = item({ id: 'g1', name: 'Big torch' });
    const t = await openEdit(target);
    stub([{ ...target, name: 'Big red torch' }]);
    await t.rerender(<GearItemScreen mode="edit" gearId="g1" />);
    expect(guard().dirty).toBe(false);
  });

  it('measures an item that was read late against what was read', async () => {
    stub([], {}, { resolved: false });
    const t = await render(<GearItemScreen mode="edit" gearId="g1" />);
    expect(guard().dirty).toBe(false);
    stub([item({ id: 'g1', name: 'Big torch' })]);
    await t.rerender(<GearItemScreen mode="edit" gearId="g1" />);
    expect(nameField(t)?.props?.value).toBe('Big torch');
    expect(guard().dirty).toBe(false);
  });

  it('goes freely once it is written, and only then', async () => {
    const t = await render(<GearItemScreen mode="create" />);
    await typeName(t, 'Torch');
    mockCreate.mockRejectedValueOnce(new Error('disk'));
    await press(t, 'Add item');
    expect(mockLeaveFreely).not.toHaveBeenCalled();
    mockLeaveFreely.mockImplementationOnce(() => expect(mockBack).not.toHaveBeenCalled());
    await press(t, 'Add item');
    expect(mockLeaveFreely).toHaveBeenCalledTimes(1);
    expect(mockBack).toHaveBeenCalledTimes(1);
  });

  it('goes freely when it is retired or deleted', async () => {
    const t = await openEdit(item({ id: 'g1' }), { g1: { dives: 3 } as GearUse });
    await press(t, 'Retire item');
    expect(mockLeaveFreely).toHaveBeenCalledTimes(1);
    const u = await openEdit(item({ id: 'g2' }));
    await press(u, 'Delete item');
    await act(async () => (mockConfirm.mock.lastCall![0] as DestructiveConfirmation).onConfirm());
    expect(mockLeaveFreely).toHaveBeenCalledTimes(2);
  });

  // *‹ Cancel* asks now, and *Keep editing* has to leave a page that still hands its item over.
  it('still answers the dive form after a Cancel that was taken back', async () => {
    const onAdded = jest.fn();
    openNewGearItem(onAdded);
    const token = mockPush.mock.lastCall![0].params.token as string;
    const t = await render(<GearItemScreen mode="create" token={token} />);
    await typeName(t, 'Spare regulator');
    await press(t, 'Leave without saving');
    await press(t, 'Add item');
    expect(onAdded).toHaveBeenCalledWith('new-id');
  });

  it('and a save that lands after the page has gone hands over nothing', async () => {
    const onAdded = jest.fn();
    openNewGearItem(onAdded);
    const token = mockPush.mock.lastCall![0].params.token as string;
    let written: (value: GearItem) => void = () => {};
    mockCreate.mockReturnValue(new Promise<GearItem>((resolve) => (written = resolve)));
    const t = await render(<GearItemScreen mode="create" token={token} />);
    await typeName(t, 'Spare regulator');
    await press(t, 'Add item');
    await t.unmount();
    await act(async () => written(item({ id: 'new-id' })));
    expect(onAdded).not.toHaveBeenCalled();
    expect(mockBack).not.toHaveBeenCalled();
  });
});
