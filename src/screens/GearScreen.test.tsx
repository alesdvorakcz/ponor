// The package's own official Jest mock, imported first and named `mock...` for the
// babel-plugin-jest-hoist reason SettingsScreen.test.tsx records: this page asks the device for its
// insets, and has no SafeAreaProvider when rendered bare here.
import mockSafeAreaContext from 'react-native-safe-area-context/jest/mock';

import { act, cleanup, fireEvent, render, type RenderResult } from '@testing-library/react-native';
import { router } from 'expo-router';

import { useGearItems, useGearUse } from '../db/useGearItems';
import { type GearUse } from '../domain/gear';
import { type GearItem } from '../domain/types';
import { setActiveLanguage, t as t0 } from '../i18n';
import { paint, paintOf } from '../testing/svgPaint';
import { themeFor } from '../theme/resolve';
import { makeStyles } from '../theme/styles';
import GearScreen from './GearScreen';

jest.mock('react-native-safe-area-context', () => mockSafeAreaContext);
// The gear list and its counts (#58): two live reads, stubbed per case by `stubGear`.
jest.mock('../db/useGearItems', () => ({ useGearItems: jest.fn(), useGearUse: jest.fn() }));
// A gear row pushes `/gear/<id>` and *+ Add an item* `/gear/new`; nothing else here navigates.
jest.mock('expo-router', () => ({
  router: { back: jest.fn(), canGoBack: jest.fn(() => true), replace: jest.fn(), push: jest.fn() },
}));

const mockUseGearItems = useGearItems as jest.Mock;
const mockUseGearUse = useGearUse as jest.Mock;
const mockPush = router.push as jest.Mock;

afterEach(() => {
  cleanup();
  mockUseGearItems.mockReset();
  mockUseGearUse.mockReset();
  mockPush.mockReset();
});

/** The two reads, stubbed with a fresh list per call for the reason `stubDives` records: the real hook builds a new array on each emission. */
function stubGear({
  gear = [],
  gearUse = {},
  gearError,
  gearResolved = true,
  gearUseError,
}: {
  gear?: GearItem[];
  gearUse?: Record<string, GearUse>;
  gearError?: Error;
  gearResolved?: boolean;
  gearUseError?: Error;
} = {}) {
  mockUseGearItems.mockImplementation(() => ({ items: [...gear], error: gearError, resolved: gearResolved }));
  mockUseGearUse.mockImplementation(() => ({
    use: new Map(Object.entries(gearUse)),
    error: gearUseError,
    resolved: true,
  }));
}

function textIn(t: RenderResult): string[] {
  return (t.root ? t.root.queryAll((n) => n.type === 'Text') : [])
    .flatMap((n) => n.children)
    .filter((c): c is string => typeof c === 'string');
}

type Queryable = { queryAll: (p: (n: any) => boolean) => any[] };
const marksIn = (node: Queryable, testID: string) => node.queryAll((n) => n.props?.testID === testID);
function flat(style: unknown): Record<string, any> {
  return Object.assign({}, ...[style].flat(5).filter(Boolean));
}

let gearSeq = 0;
const gearItem = (over: Partial<GearItem> = {}): GearItem => ({
  id: `gear-${String(gearSeq++).padStart(4, '0')}`,
  name: 'Big torch',
  type: 'torch',
  retiredAt: null,
  createdAt: '2026-08-16T00:00:00.000Z',
  updatedAt: '2026-08-16T00:00:00.000Z',
  dirty: false,
  deletedAt: null,
  ...over,
});

function gearButton(t: RenderResult, label: string) {
  const [node] = t.root ? t.root.queryAll((n) => n.props?.accessibilityLabel === label) : [];
  if (!node) throw new Error(`GearScreen rendered no control labelled "${label}"`);
  return node;
}

// My gear (#58), on a page of its own since #163.
describe('My gear', () => {
  // The page's title already says it; the section heading Settings used to draw above the rows
  // would repeat the words.
  it('is titled My gear and draws no heading of the same word', async () => {
    stubGear({ gear: [gearItem()] });
    const t = await render(<GearScreen />);
    expect(textIn(t).filter((line) => line === 'My gear')).toHaveLength(1);
  });

  it('lists the diver\'s gear in the item order, each with its type and how many dives it has been on', async () => {
    const torch = gearItem({ name: 'Big torch', type: 'torch' });
    const mask = gearItem({ name: 'My mask', type: 'mask' });
    const reg = gearItem({ name: null, type: 'regulator' });
    stubGear({ gear: [reg, mask, torch], gearUse: { [torch.id]: { dives: 27 }, [mask.id]: { dives: 1 } } });
    const t = await render(<GearScreen />);
    const lines = textIn(t);

    expect(lines).toContain('My gear');
    expect(lines).toContain('Torch · 27 dives');
    expect(lines).toContain('Mask · 1 dive');
    expect(lines).toContain('Regulator · 0 dives');
    const [section = -1, regulator = -1, maskLine = -1, torchLine = -1] = ['My gear', 'Regulator · 0 dives', 'Mask · 1 dive', 'Torch · 27 dives'].map((n) => lines.indexOf(n));
    expect(regulator).toBeGreaterThan(section);
    expect(maskLine).toBeGreaterThan(regulator);
    expect(torchLine).toBeGreaterThan(maskLine);
  });

  it('says no count rather than a made-up zero when the dives could not be counted', async () => {
    stubGear({ gear: [gearItem()], gearUseError: new Error('no db') });
    const t = await render(<GearScreen />);
    expect(textIn(t)).toContain('Torch');
    expect(textIn(t).join(' ')).not.toContain('Torch ·');
  });

  it('opens the item page from a row, and a new one from Add an item', async () => {
    const torch = gearItem();
    stubGear({ gear: [torch] });
    const t = await render(<GearScreen />);

    await act(async () => {
      fireEvent.press(gearButton(t, 'Edit Big torch'));
    });
    expect(mockPush).toHaveBeenCalledWith(`/gear/${torch.id}`);

    await act(async () => {
      fireEvent.press(gearButton(t, 'Add an item'));
    });
    expect(mockPush).toHaveBeenCalledWith('/gear/new');
  });

  it('lists retired items behind Retired · N, and only when there are some', async () => {
    const old = gearItem({ name: 'Old mask', type: 'mask', retiredAt: '2026-01-01T00:00:00.000Z' });
    const older = gearItem({ name: 'Older fins', type: 'fins', retiredAt: '2025-01-01T00:00:00.000Z' });
    stubGear({ gear: [gearItem(), old, older] });
    const t = await render(<GearScreen />);

    expect(textIn(t)).toContain('Retired · 2');
    expect(textIn(t)).not.toContain('Old mask');

    await act(async () => {
      fireEvent.press(gearButton(t, 'Retired · 2'));
    });
    expect(textIn(t)).toContain('Old mask');
    expect(textIn(t)).toContain('Older fins');
    await act(async () => {
      fireEvent.press(gearButton(t, 'Edit Old mask'));
    });
    expect(mockPush).toHaveBeenCalledWith(`/gear/${old.id}`);

    stubGear({ gear: [gearItem()] });
    expect(textIn(await render(<GearScreen />)).join(' ')).not.toContain('Retired ·');
  });

  // The spec's Settings bullet: "*Retired · n* with a chevron. It folds on tap … Open, it lists the
  // retired items in muted ink." The fold discloses rows in place, which is what §0.6 spends the
  // drawn chevron on (FormGroup's mark, down when closed and up when open); its label is muted so it
  // does not read as *Add an item*'s full-ink action one row up.
  it('marks the Retired fold with the disclosure chevron, which turns when it opens, under a muted label', async () => {
    stubGear({ gear: [gearItem({ name: 'Old mask', type: 'mask', retiredAt: '2026-01-01T00:00:00.000Z' })] });
    const t = await render(<GearScreen />);
    const styles = makeStyles('light');
    const fold = () => gearButton(t, 'Retired · 1');
    const chevronsIn = () => fold().queryAll((n) => [n.props?.style].flat(5).includes(styles.disclosureChevron));

    expect(chevronsIn()).toHaveLength(1);
    expect(chevronsIn()[0]?.type).toBe('View');
    expect([chevronsIn()[0]?.props?.style].flat(5)).not.toContain(styles.disclosureChevronExpanded);
    const [label] = fold().queryAll((n) => n.type === 'Text' && n.children.includes('Retired · 1'));
    expect(label?.props.style).toBe(styles.settingsGearRetiredLabel);
    expect(styles.settingsGearRetiredLabel.color).toBe(themeFor('light').fgMuted);

    await act(async () => {
      fireEvent.press(fold());
    });
    expect(fold().props.accessibilityState).toEqual({ expanded: true });
    expect([chevronsIn()[0]?.props?.style].flat(5)).toContain(styles.disclosureChevronExpanded);

    await act(async () => {
      fireEvent.press(fold());
    });
    expect(fold().props.accessibilityState).toEqual({ expanded: false });
    expect([chevronsIn()[0]?.props?.style].flat(5)).not.toContain(styles.disclosureChevronExpanded);
  });

  // "Open, it lists the retired items in muted ink": the name drops to the muted ink the drawing
  // and the second line already wear, where a live item's name is in full ink. Asserted against a
  // live row on the same screen, because the difference is the claim.
  it('draws a retired item’s name and drawing in muted ink, and a live item’s name in full ink', async () => {
    stubGear({
      gear: [
        gearItem({ name: 'New fins', type: 'fins' }),
        gearItem({ name: 'Old mask', type: 'mask', retiredAt: '2026-01-01T00:00:00.000Z' }),
      ],
    });
    const t = await render(<GearScreen />);
    const styles = makeStyles('light');
    const theme = themeFor('light');
    await act(async () => {
      fireEvent.press(gearButton(t, 'Retired · 1'));
    });

    const nameOf = (label: string) => {
      const [text] = gearButton(t, `Edit ${label}`).queryAll((n) => n.type === 'Text' && n.children.includes(label));
      if (!text) throw new Error(`no name text in the ${label} row`);
      return text.props.style;
    };
    const strokesOf = (label: string) =>
      gearButton(t, `Edit ${label}`)
        .queryAll((n) => n.type === 'RNSVGPath' && paintOf(n, 'stroke') !== undefined)
        .map((n) => paintOf(n, 'stroke'));

    expect(nameOf('Old mask')).toBe(styles.settingsGearNameRetired);
    expect(styles.settingsGearNameRetired.color).toBe(theme.fgMuted);
    expect(nameOf('New fins')).toBe(styles.settingsGearName);
    expect(styles.settingsGearName.color).toBe(theme.fg);

    expect(strokesOf('Old mask').length).toBeGreaterThan(0);
    for (const stroke of strokesOf('Old mask')) expect(stroke).toEqual(paint(theme.fgMuted));
    // A live item's drawing is in the name's own ink, not the muted one.
    expect(strokesOf('New fins').length).toBeGreaterThan(0);
    for (const stroke of strokesOf('New fins')) expect(stroke).toEqual(paint(theme.fg));
    // The meta line is unchanged: the same muted mono on both rows.
    const metaOf = (label: string, meta: string) =>
      gearButton(t, `Edit ${label}`).queryAll((n) => n.type === 'Text' && n.children.includes(meta))[0]?.props.style;
    expect(metaOf('Old mask', 'Mask · 0 dives')).toBe(styles.settingsGearMeta);
    expect(metaOf('New fins', 'Fins · 0 dives')).toBe(styles.settingsGearMeta);
  });

  it('says the gear could not be read, and nothing before there is an answer', async () => {
    stubGear({ gearError: new Error('no database') });
    expect(textIn(await render(<GearScreen />))).toContain("Couldn't load your gear. Try again.");

    stubGear({ gearError: new Error('x'), gearResolved: false });
    expect(textIn(await render(<GearScreen />))).not.toContain("Couldn't load your gear. Try again.");
  });

  it('offers no Add an item while the gear list could not be read', async () => {
    stubGear({ gearError: new Error('no database') });
    const unread = await render(<GearScreen />);
    expect(unread.queryByLabelText('Add an item')).toBeNull();
  });

  it('offers Add an item once the gear list has been read', async () => {
    stubGear();
    expect((await render(<GearScreen />)).queryByLabelText('Add an item')).not.toBeNull();
  });

  it('draws the add control as a pill, with the plus in its words and not in its announcement', async () => {
    stubGear({ gear: [gearItem()] });
    const t = await render(<GearScreen />);
    const styles = makeStyles('light');
    const button = gearButton(t, 'Add an item');
    const shape = button.queryAll((n: any) => [n.props?.style].flat(5).includes(styles.outlinePillShape));
    expect(shape).toHaveLength(1);
    expect(flat(shape[0]!.props.style).borderWidth).toBe(1);
    expect(flat(button.props.style).minHeight).toBe(48);
    expect(marksIn(button, 'row-mark-page').length + marksIn(button, 'row-mark-out').length).toBe(0);
    expect(t.getByRole('button', { name: 'Add an item' })).toBeTruthy();
    expect(textIn(t)).toContain('+ Add an item');
  });

  it('ends each gear item (live and retired) in ›', async () => {
    const live = gearItem({ name: 'My mask', type: 'mask' });
    const old = gearItem({ name: 'Old mask', type: 'mask', retiredAt: '2026-01-01T00:00:00.000Z' });
    stubGear({ gear: [live, old] });
    const t = await render(<GearScreen />);
    await act(async () => {
      fireEvent.press(gearButton(t, 'Retired · 1'));
    });
    for (const label of ['Edit My mask', 'Edit Old mask']) {
      expect(`${label}: ${String(marksIn(gearButton(t, label), 'row-mark-page').length)}`).toBe(`${label}: 1`);
      expect(`${label}: ${String(marksIn(gearButton(t, label), 'row-mark-out').length)}`).toBe(`${label}: 0`);
    }
  });

  it('centres the › on the row, as its last child', async () => {
    const live = gearItem({ name: 'My mask', type: 'mask' });
    stubGear({ gear: [live] });
    const t = await render(<GearScreen />);
    const styles = makeStyles('light');
    for (const label of ['Edit My mask']) {
      const [mark] = marksIn(gearButton(t, label), 'row-mark-page');
      // A row whose own gap spaces its children (the gear row) holds the mark in the wrapper that
      // takes that gap back, so it stands 10 after the words (#5); the wrapper is the last child.
      const last = [mark.parent.props.style].flat(5).includes(styles.rowMarkAfterGap) ? mark.parent : mark;
      const row = last.parent;
      expect(`${label}: ${String(flat(row.props.style).alignItems)}`).toBe(`${label}: center`);
      expect(`${label}: ${String(flat(row.props.style).flexDirection)}`).toBe(`${label}: row`);
      expect(`${label}: ${String(row.children[row.children.length - 1] === last)}`).toBe(`${label}: true`);
      // Not the detail row's box, which assumes that row's 12 pt padding.
      expect([mark.props.style].flat(5)).not.toContain(styles.detailRowMark);
    }
  });

  // Review Focus 5: the four Czech forms, through the real catalogue.
  it('counts dives in Czech with the right form', () => {
    setActiveLanguage('cs');
    try {
      const word = (count: number) => t0('settings.gearDives', { type: 'Svítilna', count }).replace('Svítilna · ', '');
      expect([0, 1, 2, 5].map(word)).toEqual(['0 ponorů', '1 ponor', '2 ponory', '5 ponorů']);
    } finally {
      setActiveLanguage('en');
    }
  });
});
