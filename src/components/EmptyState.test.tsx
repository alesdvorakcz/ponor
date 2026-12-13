// `EmptyState` reads `useSafeAreaInsets()` — the clearance under its action is the device's,
// never a constant (§10, M1h) — and the real hook throws without a Provider ancestor. The
// package's own Jest mock reports zero insets, which is what every test here wants: what the
// screen composes out of a real device inset is DivesScreen.test.tsx's assertion, since that is
// where the two live together. Imported first and named `mock…` for the babel-plugin-jest-hoist
// reason the screen tests record.
import mockSafeAreaContext from 'react-native-safe-area-context/jest/mock';

import { act, cleanup, fireEvent, render, type RenderResult } from '@testing-library/react-native';

import { Dimensions, StyleSheet } from 'react-native';

import { UNIT_SYSTEMS } from '../format/units';
import { useWideLayout } from '../hooks/useWideLayout';
import { setActiveLanguage } from '../i18n';
import { unexpectedGraphics } from '../testing/unexpectedGraphics';
import { themeFor } from '../theme/resolve';
import { makeStyles } from '../theme/styles';
import { depthScale } from '../theme/tokens';
import { EmptyState } from './EmptyState';

jest.mock('react-native-safe-area-context', () => mockSafeAreaContext);
jest.mock('../hooks/useWideLayout', () => ({ ...jest.requireActual('../hooks/useWideLayout'), useWideLayout: jest.fn(() => false) }));

function nodesIn(t: RenderResult) {
  return t.root ? [t.root, ...t.root.queryAll(() => true)] : [];
}

/** Everything the screen says, joined without separators — the reason lines interleave text
 * and interpolated figures, and a join on spaces would put a space inside "6 m". */
function textIn(t: RenderResult): string {
  return nodesIn(t)
    .filter((n) => n.type === 'Text')
    .flatMap((n) => n.children)
    .filter((c): c is string => typeof c === 'string')
    .join('');
}

function markIn(t: RenderResult) {
  const [node] = nodesIn(t).filter((n) => n.type === 'Image');
  if (!node) throw new Error('EmptyState drew no mark');
  return node;
}

function actionIn(t: RenderResult) {
  const [node] = nodesIn(t).filter((n) => n.props?.accessibilityRole === 'button');
  if (!node) throw new Error('EmptyState drew no primary action');
  return node;
}

// ---------------------------------------------------------------------------------------
// **The first-run screen** (DESIGN.md §0.6, M1h, the owner's design). It held one sentence
// over a button until this milestone; what it says now is the one thing no other screen in
// Ponor can say — §0.1, the rule the whole palette rests on, which was explained nowhere.
// ---------------------------------------------------------------------------------------

it('says what the app promises and why the scale is the sequence it is', async () => {
  const t = await render(<EmptyState scheme="dark" system="metric" onPress={() => {}} />);
  const text = textIn(t);
  // §0.6's cluster-label treatment, and the state of the logbook in the diver's own words.
  expect(text).toContain('NOTHING LOGGED YET');
  // §1's "Works at sea", said to a diver rather than to a planner.
  // True for a guest and for a diver with an account alike (issue #24): it used to say *No
  // account, no upload*, which the offer under the button would contradict.
  expect(text).toContain('Ponor keeps every dive on this phone and works with the boat out of signal.');
  expect(text).not.toContain('No account');
  // The rule, and then the physics that makes it a rule rather than a palette.
  expect(text).toContain('colour is depth');
  expect(text).toContain('nothing else in Ponor is coloured');
  expect(text).toContain('the scale follows the light');
  expect(text).toContain('Log your first dive');
});

// **The mark, and the reason it is not the icon.** §0.3 strokes this shape in the depth
// gradient ON THE APP ICON. Inside the interface that same gradient is colour used as *brand*,
// and §0.1 says colour encodes depth and nothing else — so the screen whose entire job is
// teaching that rule would be breaking it in its own largest element. Matched on the asset,
// because a `require` of `icon.png` is the exact edit this is written against and it would look
// completely right on a dark ground.
it('draws the monochrome mark, not the gradient the icon is built from', async () => {
  const t = await render(<EmptyState scheme="dark" system="metric" onPress={() => {}} />);
  expect(JSON.stringify(markIn(t).props.source)).toContain('mark-mono.png');
});

// ...and the paint is the sheet's, entirely. `emptyStateMark` is the one place the mark's ink
// and its half strength are decided, which is what makes the rule above enforceable in a single
// edit rather than at every call site; an inline tint here would be §0.1 relocated to a
// component where no guard is looking. Asserted as "wears this style and nothing else", in both
// schemes, because the ink has to change with the ground and the rule must not.
it('takes its ink and its strength from the sheet, in both themes', async () => {
  for (const scheme of ['dark', 'light'] as const) {
    const t = await render(<EmptyState scheme={scheme} system="metric" onPress={() => {}} />);
    const style = [markIn(t).props.style].flat(5).filter(Boolean) as unknown[];
    expect(style).toEqual([makeStyles(scheme).emptyStateMark]);
    // The ink is the theme's, and it is monochrome: not one of the six colours §0.1 reserves
    // for depth. This is the assertion a "restored" gradient — or a mark tinted in band 1's
    // orange because it looked warmer — fails.
    const mark = makeStyles(scheme).emptyStateMark as Record<string, unknown>;
    expect(mark.tintColor).toBe(themeFor(scheme).fg);
    expect((depthScale[scheme] as readonly string[]).includes(String(mark.tintColor))).toBe(false);
  }
});

// The §0.4/§0.1 guard over the whole composition, in the scheme that actually rendered. It
// passes only because every hue on this screen is either a token from `makeStyles` or a band
// colour from `theme/depth.ts` — which, on this screen, is the claim being taught.
it('paints nothing outside the sheet and the depth scale, in either theme', async () => {
  for (const scheme of ['dark', 'light'] as const) {
    const t = await render(<EmptyState scheme={scheme} system="metric" onPress={() => {}} />);
    expect(unexpectedGraphics(t, scheme)).toEqual([]);
  }
});

// **The caption cannot contradict the bars above it**, and in imperial that is not a detail:
// the boundaries a first-run diver reads off the legend are 0–20, 20–39, … 131+ ft, so a
// sentence explaining them in metres would be one screen teaching in two unit systems at once.
// The two depths come from `theme/depth.ts` and are formatted by the same module the labels
// are, which is the only reason this can be asked at all.
it('explains the scale in the units the legend is labelled in', async () => {
  const metric = await render(<EmptyState scheme="dark" system="metric" onPress={() => {}} />);
  expect(textIn(metric)).toContain('red fades out by 6 m, blue carries past 40 m');

  const imperial = await render(<EmptyState scheme="dark" system="imperial" onPress={() => {}} />);
  const text = textIn(imperial);
  expect(text).toContain('red fades out by 20 ft, blue carries past 131 ft');
  // And the metric figures are gone rather than merely joined by imperial ones — a caption
  // holding both would read as two different scales.
  expect(text).not.toContain('6 m');
  expect(text).not.toContain('40 m');
});

// The legend itself is `DepthLegend.test.tsx`'s subject; what this pins is that the empty state
// actually shows it, in the diver's system. Without it the screen states a rule and then does
// not demonstrate it, which is the one thing it exists for.
it('shows the scale it is explaining, in the diver own system', async () => {
  for (const system of UNIT_SYSTEMS) {
    const t = await render(<EmptyState scheme="dark" system={system} onPress={() => {}} />);
    const bar = makeStyles('dark').depthLegendBar as unknown;
    const bars = nodesIn(t).filter((n) => n.type === 'View' && [n.props?.style].flat(5).includes(bar));
    expect(bars).toHaveLength(depthScale.dark.length);
  }
});

// **The action is a sibling of the scroll, not a child of it** (§0.5, and M1h's own fix). Five
// elements now sit above a button whose distance from the bottom edge is the device's to
// decide; on a short screen the overflow has to go somewhere, and the one place it may not go
// is the button. Inside the scroll, "Log your first dive" would scroll — off a screen where
// §0.6 deliberately leaves no capsule, so it is a first-run diver's only way into the form.
// Asserted by walking the tree upward, because the two arrangements render identically on a
// tall phone and differ only where nobody would think to look.
it('keeps the primary action out of the scroll, so it cannot scroll away', async () => {
  const t = await render(<EmptyState scheme="dark" system="metric" onPress={() => {}} />);
  const scrolls = nodesIn(t).filter((n) => typeof n.type === 'string' && n.type.includes('ScrollView'));
  expect(scrolls.length).toBeGreaterThan(0);

  let node = actionIn(t).parent;
  const ancestors = [];
  while (node) {
    ancestors.push(node);
    node = node.parent;
  }
  expect(ancestors.some((a) => scrolls.includes(a))).toBe(false);
  // ...and the mark IS inside it, so this is not passing because nothing scrolls at all.
  let markNode = markIn(t).parent;
  const markAncestors = [];
  while (markNode) {
    markAncestors.push(markNode);
    markNode = markNode.parent;
  }
  expect(markAncestors.some((a) => scrolls.includes(a))).toBe(true);
});

it('opens the form when that action is pressed', async () => {
  const onPress = jest.fn();
  const t = await render(<EmptyState scheme="dark" system="metric" onPress={onPress} />);
  await fireEvent.press(actionIn(t));
  expect(onPress).toHaveBeenCalledTimes(1);
});

// ---------------------------------------------------------------------------------------
// The account offer (issue #24) — drawn only when the screen is given somewhere to send it
// ---------------------------------------------------------------------------------------

/** Each `Text` as one line — whole lines, because `or` is also inside *Ponor*. */
function linesIn(t: RenderResult): string[] {
  return nodesIn(t)
    .filter((n) => n.type === 'Text')
    .map((n) => n.children.filter((c): c is string => typeof c === 'string').join(''));
}

function indexOfText(t: RenderResult, line: string): number {
  const i = linesIn(t).indexOf(line);
  if (i < 0) throw new Error(`EmptyState has no line “${line}”`);
  return i;
}

function buttonNamed(t: RenderResult, name: string) {
  const [node] = nodesIn(t).filter((n) => n.props?.accessibilityRole === 'button' && n.props?.accessibilityLabel === name);
  if (!node) throw new Error(`EmptyState drew no “${name}” button`);
  return node;
}

function insideScroll(t: RenderResult, node: ReturnType<typeof markIn>): boolean {
  const scrolls = nodesIn(t).filter((n) => typeof n.type === 'string' && n.type.includes('ScrollView'));
  for (let a = node.parent; a; a = a.parent) if (scrolls.includes(a)) return true;
  return false;
}

it('shows no offer when it is given nowhere to send one', async () => {
  const t = await render(<EmptyState scheme="dark" system="metric" onPress={() => {}} />);
  const lines = linesIn(t);
  expect(lines).not.toContain('Better with an account');
  expect(lines).not.toContain('Sign in or create an account');
  expect(lines).not.toContain('or');
});

it('puts the primary first, then the rule, then the card', async () => {
  const t = await render(<EmptyState scheme="dark" system="metric" onPress={() => {}} onAccount={() => {}} />);
  const primary = indexOfText(t, 'Log your first dive');
  const rule = indexOfText(t, 'or');
  const card = indexOfText(t, 'Better with an account');
  expect(primary).toBeLessThan(rule);
  expect(rule).toBeLessThan(card);
});

/**
 * **With the offer, the button, the rule and the card scroll with the teaching block** (review of
 * PR #52). Pinned outside the scroll, the three are ~260 pt in Czech and grow with the diver's text
 * size, and nothing bounded them: on a 4.7" phone at a large size the block outgrew the screen, the
 * scroll above it collapsed to nothing, and the card's button went under the tab bar where no
 * gesture could reach it. In the scroll, everything is reachable at any size — and the block is
 * pinned to the bottom of the content (`marginTop: 'auto'`), so on a phone where it fits the screen
 * is exactly the one the owner signed off. Without the offer the primary stays pinned, as M1h set.
 */
it('scrolls the offer with the teaching block, so nothing can be pushed out of reach', async () => {
  const t = await render(<EmptyState scheme="dark" system="metric" onPress={() => {}} onAccount={() => {}} />);
  expect(insideScroll(t, actionIn(t))).toBe(true);
  expect(insideScroll(t, buttonNamed(t, 'Sign in or create an account'))).toBe(true);
  expect(insideScroll(t, markIn(t))).toBe(true);
  // ...and the block still stands at the bottom whenever it fits.
  const footer = actionIn(t).parent;
  if (!footer) throw new Error('the primary has no parent');
  expect(StyleSheet.flatten(footer.props.style)).toMatchObject({ marginTop: 'auto' });
});

it('keeps the first action the inverted primary, with the card’s button under it', async () => {
  const t = await render(<EmptyState scheme="light" system="metric" onPress={() => {}} onAccount={() => {}} />);
  const styles = makeStyles('light');
  // The first button on the screen is still *Log your first dive*, filled; the card's is drawn.
  expect(StyleSheet.flatten(actionIn(t).props.style)).toMatchObject(StyleSheet.flatten(styles.action)!);
  expect(StyleSheet.flatten(buttonNamed(t, 'Sign in or create an account').props.style).backgroundColor).not.toBe(
    StyleSheet.flatten(styles.action)!.backgroundColor,
  );
});

it('sends the diver to the account screen from the card, and logs from the primary', async () => {
  const onPress = jest.fn();
  const onAccount = jest.fn();
  const t = await render(<EmptyState scheme="dark" system="metric" onPress={onPress} onAccount={onAccount} />);
  await fireEvent.press(buttonNamed(t, 'Sign in or create an account'));
  expect(onAccount).toHaveBeenCalledTimes(1);
  expect(onPress).not.toHaveBeenCalled();
  await fireEvent.press(actionIn(t));
  expect(onPress).toHaveBeenCalledTimes(1);
});

it('lifts the teaching block to the top when the offer is drawn, and centres it when not', async () => {
  const contentOf = (t: RenderResult) => {
    const [scroll] = nodesIn(t).filter((n) => typeof n.type === 'string' && n.type.includes('ScrollView'));
    if (!scroll) throw new Error('EmptyState drew no scroll');
    return StyleSheet.flatten(scroll.props.contentContainerStyle);
  };
  const withOffer = await render(<EmptyState scheme="dark" system="metric" onPress={() => {}} onAccount={() => {}} />);
  // The air falls between the scale and the button, not above the mark (the owner's call).
  expect(contentOf(withOffer).justifyContent).toBe('flex-start');
  const without = await render(<EmptyState scheme="dark" system="metric" onPress={() => {}} />);
  expect(contentOf(without).justifyContent).toBe('center');
});

// ---------------------------------------------------------------------------------------
// Keeping *Log your first dive* above the fold (review round 2 of PR #52, Aleš's call)
// ---------------------------------------------------------------------------------------
//
// With the offer, the button scrolls with the teaching block, so at a large text size on a small
// phone it can start below the fold. The screen then trims what it teaches — the two reason lines
// first, then the mark — one step per measurement, never back up from a trimmed layout, and starts
// again only when the viewport or the text size changes. The label, the promise and the legend's
// bars stay at every step.

function scrollNode(t: RenderResult) {
  const [node] = nodesIn(t).filter((n) => typeof n.type === 'string' && n.type.includes('ScrollView'));
  if (!node) throw new Error('EmptyState drew no scroll');
  return node;
}

async function layout(node: ReturnType<typeof markIn>, { y = 0, height = 0 }: { y?: number; height?: number }) {
  await fireEvent(node, 'layout', { nativeEvent: { layout: { x: 0, y, width: 375, height } } });
}

/** The three measurements the screen decides from: its viewport, the button, and where the
 * footer starts inside the content. */
async function measure(t: RenderResult, { viewport, footerY }: { viewport: number; footerY: number }) {
  await layout(scrollNode(t), { height: viewport });
  await layout(actionIn(t), { height: 52 });
  const footer = actionIn(t).parent;
  if (!footer) throw new Error('the primary has no parent');
  await layout(footer, { y: footerY });
}

const teaches = (t: RenderResult) => ({
  reasons: linesIn(t).some((line) => line.includes('colour is depth')),
  mark: nodesIn(t).some((n) => n.type === 'Image'),
  legend: linesIn(t).includes('0–6'),
  promise: textIn(t).includes('Ponor keeps every dive on this phone'),
});

describe('keeping the first dive’s button above the fold', () => {
  afterEach(async () => {
    await act(() => {
      Dimensions.set({ window: { ...Dimensions.get('window'), fontScale: 2 }, screen: Dimensions.get('screen') });
    });
  });

  it('teaches in full when the button fits', async () => {
    const t = await render(<EmptyState scheme="dark" system="metric" onPress={() => {}} onAccount={() => {}} />);
    await measure(t, { viewport: 600, footerY: 400 });
    expect(teaches(t)).toEqual({ reasons: true, mark: true, legend: true, promise: true });
  });

  it('drops the reasons when the button would start below the fold, then the mark', async () => {
    const t = await render(<EmptyState scheme="dark" system="metric" onPress={() => {}} onAccount={() => {}} />);
    await measure(t, { viewport: 600, footerY: 700 });
    expect(teaches(t)).toEqual({ reasons: false, mark: true, legend: true, promise: true });

    // The trimmed layout is measured again and the button is still under the fold.
    await layout(actionIn(t).parent!, { y: 620 });
    expect(teaches(t)).toEqual({ reasons: false, mark: false, legend: true, promise: true });

    // Last step: still hidden, and the screen stops there — the content scrolls as before.
    await layout(actionIn(t).parent!, { y: 590 });
    expect(teaches(t)).toEqual({ reasons: false, mark: false, legend: true, promise: true });
  });

  it('never comes back up from a trimmed layout', async () => {
    const t = await render(<EmptyState scheme="dark" system="metric" onPress={() => {}} onAccount={() => {}} />);
    await measure(t, { viewport: 600, footerY: 700 });
    // Trimmed, the button now fits with room to spare — which would be a reason to come back up,
    // and coming back up would push it under again: the flicker this rule exists to prevent.
    await layout(actionIn(t).parent!, { y: 300 });
    expect(teaches(t).reasons).toBe(false);
  });

  it('starts again in full when the viewport changes', async () => {
    const t = await render(<EmptyState scheme="dark" system="metric" onPress={() => {}} onAccount={() => {}} />);
    await measure(t, { viewport: 600, footerY: 700 });
    expect(teaches(t).reasons).toBe(false);
    await layout(scrollNode(t), { height: 900 });
    expect(teaches(t)).toEqual({ reasons: true, mark: true, legend: true, promise: true });
  });

  it('starts again in full when the text size changes', async () => {
    const t = await render(<EmptyState scheme="dark" system="metric" onPress={() => {}} onAccount={() => {}} />);
    await measure(t, { viewport: 600, footerY: 700 });
    expect(teaches(t).reasons).toBe(false);
    const before = scrollNode(t);
    await act(() => {
      Dimensions.set({ window: { ...Dimensions.get('window'), fontScale: 3 }, screen: Dimensions.get('screen') });
    });
    expect(teaches(t)).toEqual({ reasons: true, mark: true, legend: true, promise: true });
    // ...and the scroll is a fresh mount, so every text is measured at the new size. Re-rendering
    // in place while iOS applied the size left the texts that stayed with their old heights, on
    // the simulator.
    expect(scrollNode(t)).not.toBe(before);
  });

  // Review round 3: the Dives tab stays mounted under /account, so a guest who trimmed, then
  // signed in to an account with no dives, came back to the same EmptyState — offer gone, button
  // pinned, and the reasons and the mark still hidden for no layout reason. And on sign-out the
  // offer came back carrying that stale level.
  it('teaches in full again when the offer goes, and starts afresh when it comes back', async () => {
    const t = await render(<EmptyState scheme="dark" system="metric" onPress={() => {}} onAccount={() => {}} />);
    await measure(t, { viewport: 600, footerY: 700 });
    await layout(actionIn(t).parent!, { y: 620 });
    expect(teaches(t)).toEqual({ reasons: false, mark: false, legend: true, promise: true });

    await t.rerender(<EmptyState scheme="dark" system="metric" onPress={() => {}} />);
    expect(teaches(t)).toEqual({ reasons: true, mark: true, legend: true, promise: true });

    await t.rerender(<EmptyState scheme="dark" system="metric" onPress={() => {}} onAccount={() => {}} />);
    expect(teaches(t)).toEqual({ reasons: true, mark: true, legend: true, promise: true });
  });

  it('trims nothing without the offer, where the button is pinned and never below the fold', async () => {
    const t = await render(<EmptyState scheme="dark" system="metric" onPress={() => {}} />);
    await layout(scrollNode(t), { height: 300 });
    await layout(actionIn(t), { height: 52 });
    await layout(actionIn(t).parent!, { y: 700 });
    expect(teaches(t)).toEqual({ reasons: true, mark: true, legend: true, promise: true });
  });
});

// ---------------------------------------------------------------------------------------
// Czech (M3g) — §0.6's first-run screen, the one that teaches §0.1
// ---------------------------------------------------------------------------------------

describe('in Czech', () => {
  beforeEach(() => {
    setActiveLanguage('cs');
  });
  afterEach(async () => {
    // Unmounted first, then switched back. `useT` subscribes every mounted component to
    // i18next's `languageChanged` (src/i18n), so a switch made while one is still on screen is
    // a real state update outside `act` — the library's own cleanup runs in its own hook, and
    // this does not depend on which of the two Jest happens to call first.
    await cleanup();
    setActiveLanguage('en');
  });

  it('says every one of the block’s five things in Czech', async () => {
    const t = await render(<EmptyState scheme="dark" system="metric" onPress={() => {}} />);
    const text = textIn(t);
    expect(text).toContain('ZATÍM NIC ZAZNAMENÁNO');
    expect(text).toContain('Ponor drží každý ponor v tomto telefonu a funguje i s lodí mimo signál.');
    expect(text).toContain('barva je hloubka');
    expect(text).toContain('Zaznamenat první ponor');
    // And nothing is left in English behind it — the whole screen moves or none of it does.
    expect(text).not.toContain('NOTHING LOGGED YET');
    expect(text).not.toContain('Log your first dive');
  });

  it('offers the account in Czech', async () => {
    const t = await render(<EmptyState scheme="dark" system="metric" onPress={() => {}} onAccount={() => {}} />);
    const lines = linesIn(t);
    expect(lines).toContain('nebo');
    expect(lines).toContain('S účtem je to lepší');
    const text = textIn(t);
    expect(text).toContain('Přihlásit se nebo vytvořit účet');
  });

  /**
   * **The reason line is one string with two figures dropped into it, not an English sentence
   * with gaps.** Czech puts the clauses in a different order and §0.5 makes it 20–30 % longer,
   * so a sentence assembled from JSX fragments would be untranslatable without rebuilding the
   * component — and the two depths still come from `theme/depth.ts` in the diver's own units,
   * which is what stops the caption contradicting the bars above it.
   */
  it('keeps the two band boundaries inside the Czech sentence, in the diver’s own units', async () => {
    const metric = await render(<EmptyState scheme="dark" system="metric" onPress={() => {}} />);
    expect(textIn(metric)).toContain('červená mizí v 6 m, modrá drží i za 40 m — škála sleduje světlo');

    const imperial = await render(<EmptyState scheme="dark" system="imperial" onPress={() => {}} />);
    expect(textIn(imperial)).toContain('červená mizí v 20 ft, modrá drží i za 131 ft — škála sleduje světlo');
  });
});

// **Side by side in a wide window** (#143, the owner's pick 3 B): what Ponor is, and what to do, both
// on screen at once, in a window too low to hold the one over the other.
describe('in a wide window', () => {
  const wide = useWideLayout as jest.Mock;
  beforeEach(() => wide.mockReturnValue(true));
  afterEach(() => wide.mockReturnValue(false));

  const halves = (t: RenderResult) => {
    const styles = makeStyles('dark');
    const find = (style: unknown) => nodesIn(t).find((n) => [n.props?.style].flat(5).includes(style as never));
    return { teach: find(styles.emptyStateTeach), act: find(styles.emptyStateAct) };
  };
  const within = (half: ReturnType<typeof halves>['teach'], node: unknown) => half?.queryAll((n) => n === node).length === 1;

  it('teaches on the left and acts on the right', async () => {
    const t = await render(<EmptyState scheme="dark" system="metric" onPress={() => {}} onAccount={() => {}} />);
    const { teach, act: acts } = halves(t);
    expect(within(teach, markIn(t))).toBe(true);
    expect(within(acts, actionIn(t))).toBe(true);
    expect(within(acts, buttonNamed(t, 'Sign in or create an account'))).toBe(true);
    expect(within(teach, actionIn(t))).toBe(false);
    expect(teaches(t)).toEqual({ reasons: true, mark: true, legend: true, promise: true });
  });

  it('says what a phone says', async () => {
    const two = await render(<EmptyState scheme="dark" system="metric" onPress={() => {}} onAccount={() => {}} />);
    const said = linesIn(two);
    wide.mockReturnValue(false);
    const one = await render(<EmptyState scheme="dark" system="metric" onPress={() => {}} onAccount={() => {}} />);
    expect([...said].sort()).toEqual([...linesIn(one)].sort());
  });

  it('offers no account to a diver who has one', async () => {
    const t = await render(<EmptyState scheme="dark" system="metric" onPress={() => {}} />);
    expect(within(halves(t).act, actionIn(t))).toBe(true);
    expect(linesIn(t)).not.toContain('Better with an account');
    expect(linesIn(t)).not.toContain('or');
  });

  // Nothing is pinned and nothing is trimmed: the button is beside the lesson, never under it, and a
  // window too low for either half scrolls the two as one page.
  it('scrolls both halves together, and never teaches less', async () => {
    const t = await render(<EmptyState scheme="dark" system="metric" onPress={() => {}} onAccount={() => {}} />);
    expect(insideScroll(t, markIn(t))).toBe(true);
    expect(insideScroll(t, actionIn(t))).toBe(true);
    await measure(t, { viewport: 300, footerY: 700 });
    expect(teaches(t)).toEqual({ reasons: true, mark: true, legend: true, promise: true });
  });

  it('stands in a measure of its own, the scroll as wide as the page', async () => {
    const t = await render(<EmptyState scheme="dark" system="metric" onPress={() => {}} />);
    const scroll = scrollNode(t);
    expect(StyleSheet.flatten(scroll.props.contentContainerStyle).maxWidth).toBe(892);
    expect(StyleSheet.flatten(scroll.props.style)?.maxWidth).toBeUndefined();
  });
});
