import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router, useRootNavigationState } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { AccessibilityInfo, StyleSheet, useWindowDimensions } from 'react-native';
import { getAnimatedStyle } from 'react-native-reanimated';

import { useHasDives } from '../db/useHasDives';
import { RailFoldContext } from '../hooks/railFoldContext';
import { setActiveLanguage } from '../i18n';
import { doubleTap } from '../testing/doubleTap';
import { makeStyles } from '../theme/styles';
import { tokens } from '../theme/tokens';
import { AppRail } from './AppRail';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), navigate: jest.fn(), dismissTo: jest.fn() },
  useRootNavigationState: jest.fn(),
}));
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ __esModule: true, default: jest.fn() }));
jest.mock('../db/useHasDives', () => ({ useHasDives: jest.fn() }));
jest.mock('expo-symbols', () => ({ SymbolView: jest.fn(() => null) }));
const mockToggle = jest.fn();
const mockCover = jest.fn();
const mockInsets = jest.fn();
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: (options: unknown) => mockInsets(options) }));

/** The root stack holding these pages over the tabs, with `open` the open one. */
function at(open: 'index' | 'map' | 'stats' | 'settings', ...pages: string[]) {
  const names = ['index', 'map', 'stats', 'settings'];
  const tabs = { name: '(tabs)', state: { index: names.indexOf(open), routes: names.map((name) => ({ name })) } };
  (useRootNavigationState as jest.Mock).mockReturnValue({
    routes: [{ name: '__root', state: { routes: [tabs, ...pages.map((name) => ({ name }))] } }],
  });
}
const high = (height: number) => (useWindowDimensions as jest.Mock).mockReturnValue({ width: 844, height, scale: 2, fontScale: 1 });
const hasDives = (answer: boolean | undefined) => (useHasDives as jest.Mock).mockReturnValue(answer);
const railed = (width: 'narrow' | 'full' = 'full', foldable = true) => (
  <RailFoldContext.Provider value={{ folded: width === 'narrow' && foldable, toggle: mockToggle }}>
    <AppRail scheme="dark" rail={width} foldable={foldable} onCover={mockCover} />
  </RailFoldContext.Provider>
);
const rail = (width?: 'narrow' | 'full', foldable?: boolean) => render(railed(width, foldable));
const styleOf = (node: { props: Record<string, unknown> }) => StyleSheet.flatten(node.props.style as never) as Record<string, unknown>;

/** How wide the rail is drawn. Reanimated's own answer (its web types have the function take and give nothing). */
const width = () => (getAnimatedStyle as unknown as (node: unknown) => { width: number })(screen.getByTestId('app-rail')).width;

beforeEach(() => {
  jest.clearAllMocks();
  mockInsets.mockReturnValue({ top: 0, bottom: 0, left: 0, right: 0 });
  high(834);
  at('index');
  hasDives(true);
});
afterEach(() => setActiveLanguage('en'));

describe('the four tabs (#143)', () => {
  it('stand in the bar’s own order, the open one marked', async () => {
    at('stats');
    await rail();
    const rows = screen.getAllByRole('tab');
    expect(rows.map((row) => row.props.accessibilityLabel)).toEqual(['Dives', 'Map', 'Stats', 'Settings']);
    expect(rows.map((row) => row.props.accessibilityState.selected)).toEqual([false, false, true, false]);
  });

  // §0.1: a step off the ground and the brighter ink, never a hue.
  it('mark the open one with the surface and the ink', async () => {
    await rail();
    const [dives, map] = screen.getAllByRole('tab');
    expect(styleOf(dives!).backgroundColor).toBe(tokens.dark.surface);
    expect(styleOf(map!).backgroundColor).toBeUndefined();
    expect(styleOf(screen.getByText('Dives')).color).toBe(tokens.dark.fg);
    expect(styleOf(screen.getByText('Map')).color).toBe(tokens.dark.fgMuted);
  });

  it('keep the tab a page was opened from', async () => {
    at('map', 'site/[id]');
    await rail();
    expect(screen.getByRole('tab', { name: 'Map' }).props.accessibilityState.selected).toBe(true);
  });

  it('switch, and drop the page that is over them', async () => {
    await rail();
    await fireEvent.press(screen.getByRole('tab', { name: 'Stats' }));
    expect(router.navigate).toHaveBeenCalledWith('/stats');
    at('map', 'site/[id]');
    await rail();
    await fireEvent.press(screen.getAllByRole('tab', { name: 'Settings' })[0]!);
    expect(router.dismissTo).toHaveBeenCalledWith('/settings');
  });

  // react-native-web draws no `accessibilityState`, so a browser's screen reader hears which tab is
  // open only from `aria-selected`, which a device folds into the state the tests above read. The
  // prop is gone by the time there is a host node to ask, so the source is asked.
  it('say which one is open in a browser too', () => {
    const source = readFileSync(join(__dirname, 'AppRail.tsx'), 'utf8');
    expect(source).toMatch(/accessibilityRole="tab"[\s\S]*?aria-selected=\{selected\}/);
    expect(source).not.toMatch(/accessibilityState=/);
  });

  // §0.5: a word that grows wraps inside the rail instead of running past its edge.
  it('keep a long word inside the rail', async () => {
    await rail();
    expect(styleOf(screen.getByText('Dives')).flexShrink).toBe(1);
    expect(styleOf(screen.getByText('Map')).flexShrink).toBe(1);
  });

  it('speak Czech', async () => {
    setActiveLanguage('cs');
    await rail();
    expect(screen.getAllByRole('tab').map((row) => row.props.accessibilityLabel)).toEqual(['Ponory', 'Mapa', 'Statistiky', 'Nastavení']);
    expect(screen.getByRole('button', { name: 'Nový ponor' })).toBeTruthy();
  });

  // Large text (§0.5): a word that grows takes its row with it instead of being cut.
  it('the rows have a floor, not a height', async () => {
    await rail();
    for (const row of [...screen.getAllByRole('tab'), screen.getByRole('button', { name: 'New dive' })]) {
      expect(styleOf(row).minHeight).toBe(48);
      expect(styleOf(row).height).toBeUndefined();
    }
  });
});

describe('narrow', () => {
  it('draws glyphs alone and still says every name', async () => {
    await rail('narrow');
    for (const word of ['Dives', 'Map', 'Stats', 'Settings', 'New dive', 'Ponor', 'P']) expect(screen.queryByText(word)).toBeNull();
    expect(screen.getAllByRole('tab').map((row) => row.props.accessibilityLabel)).toEqual(['Dives', 'Map', 'Stats', 'Settings']);
    expect(screen.getByRole('button', { name: 'New dive' })).toBeTruthy();
    // The plus has a Material name too, or the browser's button would be an empty square.
    expect((SymbolView as unknown as jest.Mock).mock.calls.map(([props]) => props.name)).toContainEqual({ ios: 'plus', android: 'add', web: 'add' });
  });

  it('is 72 wide, and 220 with its words', async () => {
    const styles = makeStyles('dark');
    expect(StyleSheet.flatten(styles.railNarrow)).toMatchObject({ width: 72 });
    expect(StyleSheet.flatten(styles.rail)).toMatchObject({ width: 220 });
  });
});

describe('New dive', () => {
  const button = () => screen.queryByRole('button', { name: 'New dive' });

  it('opens the form', async () => {
    await rail();
    await fireEvent.press(button()!);
    expect(router.push).toHaveBeenCalledWith('/dive/new');
  });

  it('two presses open one form', async () => {
    await rail();
    await doubleTap(button()!);
    expect(router.push).toHaveBeenCalledTimes(1);
  });

  it('can be pressed again once the form has come and gone', async () => {
    const t = await rail();
    await fireEvent.press(button()!);
    at('index');
    await act(async () => t.rerender(railed()));
    await fireEvent.press(button()!);
    expect(router.push).toHaveBeenCalledTimes(2);
  });

  // The browser's Back hands the router its saved state object, so the pages are the very array they
  // were before the press (found in review): the button must not take that for the same press.
  it('can be pressed again after the browser’s Back, which brings the very same pages', async () => {
    const before = (useRootNavigationState as jest.Mock)();
    const t = await rail();
    await fireEvent.press(button()!);
    at('index', 'dive/new');
    await act(async () => t.rerender(railed()));
    (useRootNavigationState as jest.Mock).mockReturnValue(before);
    await act(async () => t.rerender(railed()));
    await fireEvent.press(button()!);
    expect(router.push).toHaveBeenCalledTimes(2);
  });

  // §0.6's one inverted button a screen; *Log your first dive* is the empty logbook's.
  it.each([
    ['a page with its own button', () => at('index', 'dive/new')],
    ['a logbook with nothing in it', () => hasDives(false)],
    ['a logbook not read yet', () => hasDives(undefined)],
  ])('steps aside for %s', async (_name, given) => {
    given();
    await rail();
    expect(button()).toBeNull();
    expect(screen.getAllByRole('tab')).toHaveLength(4);
  });
});

// The owner's call (#143): a diver who knows the glyphs gives the words' room to the page.
describe('the fold', () => {
  const control = (name: string) => screen.queryByRole('button', { name });

  it('is offered in the rail’s head, and says which way it goes', async () => {
    await rail('full');
    expect(control('Expand the menu')).toBeNull();
    await fireEvent.press(control('Collapse the menu')!);
    expect(mockToggle).toHaveBeenCalledTimes(1);
  });

  it('offers the way back from the glyphs', async () => {
    await rail('narrow');
    expect(control('Collapse the menu')).toBeNull();
    await fireEvent.press(control('Expand the menu')!);
    expect(mockToggle).toHaveBeenCalledTimes(1);
  });

  it('stands before the tabs and is a 48 square', async () => {
    await rail('full');
    const box = styleOf(control('Collapse the menu')!);
    expect([box.width, box.minHeight]).toEqual([48, 48]);
  });

  it('speaks Czech', async () => {
    setActiveLanguage('cs');
    await rail('full');
    expect(control('Sbalit menu')).toBeTruthy();
  });
});

// The owner's call (#143): between 600 and 1,099, where an iPad held upright is, the whole rail has no
// room beside a page. It opens over it, and folds itself again once it has been used.
describe('the drawer', () => {
  beforeEach(() => jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true));
  afterEach(() => jest.restoreAllMocks());
  const control = (name: string) => screen.queryByRole('button', { name });
  /** The page's half of the window. Beside a modal view, so the library asks to be told it is meant. */
  const beside = () => screen.queryByRole('button', { name: 'Close', includeHiddenElements: true });
  const place = () => screen.queryByTestId('app-rail-place', { includeHiddenElements: true });
  const opened = () => screen.queryByText('Dives') !== null;
  const open = async () => {
    const t = await rail('narrow', false);
    await act(async () => {});
    expect(opened()).toBe(false);
    expect(beside()).toBeNull();
    await fireEvent.press(control('Expand the menu')!);
    expect(opened()).toBe(true);
    return t;
  };

  it('lies over the page, which keeps the place it had', async () => {
    await open();
    expect(styleOf(screen.getByTestId('app-rail'))).toMatchObject({ position: 'absolute', left: 0, top: 0, bottom: 0 });
    await waitFor(() => expect(width()).toBe(220));
    expect(styleOf(place()!).width).toBe(72);
    // The page under it is out of a screen reader's way, as under a sheet.
    expect(screen.getByTestId('app-rail').props.accessibilityViewIsModal).toBe(true);
    // This is not the fold of a wider window, which the device remembers.
    expect(mockToggle).not.toHaveBeenCalled();
  });

  it('folds once a tab is pressed, the open one too', async () => {
    await open();
    await fireEvent.press(screen.getByRole('tab', { name: 'Stats' }));
    expect(router.navigate).toHaveBeenCalledWith('/stats');
    expect(opened()).toBe(false);
    await fireEvent.press(control('Expand the menu')!);
    await fireEvent.press(screen.getByRole('tab', { name: 'Dives' }));
    expect(opened()).toBe(false);
  });

  // The page is the window's to take out of reach (`AppWindow`).
  it('says while it lies over the page, and no longer', async () => {
    const t = await open();
    expect(mockCover).toHaveBeenLastCalledWith(true);
    await fireEvent.press(control('Collapse the menu')!);
    expect(mockCover).toHaveBeenLastCalledWith(false);
    await fireEvent.press(control('Expand the menu')!);
    expect(mockCover).toHaveBeenLastCalledWith(true);
    // A browser's Back can bring the admin area, where this rail is not drawn and nothing could fold it.
    at('settings', 'admin');
    await act(async () => t.rerender(railed('narrow', false)));
    expect(mockCover).toHaveBeenLastCalledWith(false);
  });

  it('and not when it is gone with the window’s width', async () => {
    const t = await open();
    await t.unmount();
    expect(mockCover).toHaveBeenLastCalledWith(false);
  });

  it('folds once New dive is pressed', async () => {
    await open();
    await fireEvent.press(control('New dive')!);
    expect(router.push).toHaveBeenCalledWith('/dive/new');
    expect(opened()).toBe(false);
  });

  it.each([
    ['a press beside it', async () => fireEvent.press(beside()!)],
    ['its own control', async () => fireEvent.press(control('Collapse the menu')!)],
    ['a screen reader’s escape', async () => fireEvent(screen.getByTestId('app-rail'), 'accessibilityEscape')],
  ])('folds on %s, and goes nowhere', async (_name, leave) => {
    await open();
    await leave();
    expect(opened()).toBe(false);
    expect(beside()).toBeNull();
    expect(router.navigate).not.toHaveBeenCalled();
  });

  it('is gone when the window turns, and stays gone when it turns back', async () => {
    const t = await open();
    await act(async () => t.rerender(railed('full')));
    expect(styleOf(screen.getByTestId('app-rail')).position).toBeUndefined();
    expect(place()).toBeNull();
    await act(async () => t.rerender(railed('narrow', false)));
    expect(opened()).toBe(false);
  });

  it('is never over the page of a window with room for both', async () => {
    await rail('full');
    expect(beside()).toBeNull();
    await fireEvent.press(screen.getByRole('tab', { name: 'Stats' }));
    expect(opened()).toBe(true);
  });
});

// The owner's call (#143): the press slides the rail, and the page with it. Only the press does.
describe('the fold moves', () => {
  beforeEach(() => {
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });
  const after = (ms: number) => act(async () => jest.advanceTimersByTime(ms));

  it('from the words to the glyphs, the words going with it', async () => {
    const t = await rail('full');
    expect(width()).toBe(220);
    await act(async () => t.rerender(railed('narrow')));
    await after(60);
    // On its way, and every word still there to go.
    expect(width()).toBeLessThan(220);
    expect(width()).toBeGreaterThan(72);
    for (const word of ['Ponor', 'Dives', 'New dive']) expect(screen.getByText(word)).toBeTruthy();
    await after(400);
    expect(width()).toBe(72);
    for (const word of ['Ponor', 'Dives', 'New dive']) expect(screen.queryByText(word)).toBeNull();
  });

  it('and back, the words there before the room is', async () => {
    const t = await rail('narrow');
    await act(async () => t.rerender(railed('full')));
    await after(30);
    expect(width()).toBeGreaterThan(72);
    expect(width()).toBeLessThan(220);
    // One line while there is no room for it, or a row would grow and shrink again on the way.
    for (const word of ['Ponor', 'Dives', 'New dive']) expect(screen.getByText(word).props.numberOfLines).toBe(1);
    await after(400);
    expect(width()).toBe(220);
    // §0.5: and as many as it needs once it stands.
    for (const word of ['Ponor', 'Dives', 'New dive']) expect(screen.getByText(word).props.numberOfLines).toBeUndefined();
  });

  it('turns back when it is pressed on the way', async () => {
    const t = await rail('full');
    await act(async () => t.rerender(railed('narrow')));
    await after(60);
    const turned = width();
    await act(async () => t.rerender(railed('full')));
    await after(30);
    // From where it was, not from the far end.
    expect(width()).toBeGreaterThan(turned);
    await after(400);
    expect(width()).toBe(220);
    expect(screen.getByText('Dives')).toBeTruthy();
  });

  // An iPad's turn has the system's own animation, and a dragged window is under the hand.
  it('not when it is the window that changed', async () => {
    const t = await rail('full');
    await act(async () => t.rerender(railed('narrow', false)));
    await after(20);
    expect(width()).toBe(72);
    expect(screen.queryByText('Dives')).toBeNull();
  });

  it('not under Reduce motion', async () => {
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
    const t = await rail('full');
    await act(async () => {});
    await act(async () => t.rerender(railed('narrow')));
    await after(20);
    expect(width()).toBe(72);
    expect(screen.queryByText('Dives')).toBeNull();
  });
});

// A laptop's browser at half its height: everything is still reachable.
it('the rows scroll above the button', async () => {
  await rail();
  const within = (name: string, role: 'tab' | 'button') => {
    let node = screen.getByRole(role, { name }).parent;
    while (node !== null && node.type !== 'RCTScrollView') node = node.parent;
    return node !== null;
  };
  expect(within('Settings', 'tab')).toBe(true);
  expect(within('New dive', 'button')).toBe(false);
});

// A phone on its side in a browser (the owner's question on PR #172): 340 high or less, and the fourth tab
// lay under *New dive* with nothing to say that the rows scroll.
describe('a low window', () => {
  /** The height everything takes: the edges, the fold, four rows with their gaps, and the button. */
  const needs = () => {
    const box = styleOf(screen.getByTestId('app-rail')) as { paddingTop: number; paddingBottom: number };
    const head = styleOf(screen.getByTestId('app-rail').children[0] as never) as { minHeight: number; marginBottom: number };
    return box.paddingTop + head.minHeight + head.marginBottom + 4 * 48 + 3 * 4 + 48 + box.paddingBottom;
  };

  it.each([320, 340, 375])('%i high holds all four tabs and the button', async (height) => {
    high(height);
    await rail('narrow', false);
    expect(needs()).toBeLessThanOrEqual(height);
  });

  it('a higher one has the room, and the rail the page’s own clearances', async () => {
    high(400);
    await rail('narrow', false);
    expect(styleOf(screen.getByTestId('app-rail'))).toMatchObject({ paddingTop: 48, paddingBottom: 24 });
    expect(needs()).toBeLessThanOrEqual(400);
  });

  // In a browser the window's height is what the on-screen keyboard leaves of it, and the rail stays as
  // high as it was: typing on an iPad in Safari made it jump (review of PR #172).
  it('is the rail’s own height, not what a keyboard leaves of the window', async () => {
    high(834);
    const t = await rail('full');
    const laidOut = (height: number) =>
      act(async () => fireEvent(screen.getByTestId('app-rail'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 220, height } } }));
    await laidOut(834);
    high(360);
    await act(async () => t.rerender(railed('full')));
    expect(styleOf(screen.getByTestId('app-rail'))).toMatchObject({ paddingTop: 48, paddingBottom: 24 });
    // And a window that really is low makes the rail low.
    await laidOut(340);
    expect(styleOf(screen.getByTestId('app-rail'))).toMatchObject({ paddingTop: 8, paddingBottom: 8 });
  });

  it('never goes under what the device keeps for itself', async () => {
    high(340);
    mockInsets.mockReturnValue({ top: 30, bottom: 21, left: 0, right: 0 });
    await rail('narrow', false);
    expect(styleOf(screen.getByTestId('app-rail'))).toMatchObject({ paddingTop: 30, paddingBottom: 21 });
  });
});

// Found on an iPad: with the keyboard up under a search field, the first press on a tab only put the
// keyboard away, because a scroll view spends it on that unless told not to.
it('takes a press while the keyboard is up', async () => {
  await rail();
  let node = screen.getByRole('tab', { name: 'Map' }).parent;
  while (node !== null && node.type !== 'RCTScrollView') node = node.parent;
  expect(node?.props.keyboardShouldPersistTaps).toBe('handled');
});

// Ponor as one of several windows on an iPad: the window's own buttons stand in the rail's corner.
it('clears the window’s buttons on an iPad', async () => {
  mockInsets.mockImplementation((options?: { cornerAdaptation?: string }) =>
    options?.cornerAdaptation === 'vertical' ? { top: 60, bottom: 20, left: 0, right: 0 } : { top: 24, bottom: 20, left: 0, right: 0 },
  );
  await rail();
  expect(styleOf(screen.getByTestId('app-rail')).paddingTop).toBe(60);
});

it('is not drawn over the admin area, which has its own', async () => {
  at('settings', 'admin');
  await rail();
  expect(screen.queryByTestId('app-rail')).toBeNull();
});
