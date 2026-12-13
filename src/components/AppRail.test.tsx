import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { router, useRootNavigationState } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { StyleSheet } from 'react-native';

import { useHasDives } from '../db/useHasDives';
import { setActiveLanguage } from '../i18n';
import { doubleTap } from '../testing/doubleTap';
import { makeStyles } from '../theme/styles';
import { tokens } from '../theme/tokens';
import { AppRail } from './AppRail';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), navigate: jest.fn(), dismissTo: jest.fn() },
  useRootNavigationState: jest.fn(),
}));
jest.mock('../db/useHasDives', () => ({ useHasDives: jest.fn() }));
jest.mock('expo-symbols', () => ({ SymbolView: jest.fn(() => null) }));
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
const hasDives = (answer: boolean | undefined) => (useHasDives as jest.Mock).mockReturnValue(answer);
const rail = (width: 'narrow' | 'full' = 'full') => render(<AppRail scheme="dark" rail={width} />);
const styleOf = (node: { props: Record<string, unknown> }) => StyleSheet.flatten(node.props.style as never) as Record<string, unknown>;

beforeEach(() => {
  jest.clearAllMocks();
  mockInsets.mockReturnValue({ top: 0, bottom: 0, left: 0, right: 0 });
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
    for (const word of ['Dives', 'Map', 'Stats', 'Settings', 'New dive', 'Ponor']) expect(screen.queryByText(word)).toBeNull();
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
    await act(async () => t.rerender(<AppRail scheme="dark" rail="full" />));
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
