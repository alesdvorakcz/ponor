import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

import { fonts } from './fonts';
import { themeFor } from './resolve';
import {
  liftedBottomInset,
  makeStyles,
  PROFILE_PLOT_HEIGHT,
  PROFILE_PLOT_INSET_Y,
  PROFILE_SPARK_HEIGHT,
  screenBottomInset,
  sheetBottomInset,
  screenTopInset,
  OWN_VERSION_HIT_SLOP,
  OWN_VERSION_HIT_SLOP_UNDER_CONTROL,
  REVIEW_LINE_HIT_SLOP,
  SITE_REGION_HIT_SLOP,
} from './styles';
import { depthScale } from './tokens';

// makeStyles(scheme) is called on every render (see src/screens/DivesScreen.tsx). If it built a
// fresh StyleSheet each time, `styles` would get a new object identity on every render,
// defeating React.memo on any component that receives it as a prop — invisible with two
// screens, a real cost once a FlashList of dive rows depends on it. The sheets must be
// built once per scheme and handed back by reference, so this pins reference equality,
// not just deep equality (two different objects with the same shape would still fail
// React.memo's shallow prop comparison).
describe('makeStyles', () => {
  it('returns the same object reference for repeated calls with the same scheme', () => {
    expect(makeStyles('dark')).toBe(makeStyles('dark'));
    expect(makeStyles('light')).toBe(makeStyles('light'));
  });

  it('still returns a different sheet for a different scheme', () => {
    expect(makeStyles('dark')).not.toBe(makeStyles('light'));
  });
});

// DESIGN.md §0.5: "Tap targets never below 48 dp." A style that says `minHeight: 48` is
// claiming to meet that floor, and a negative vertical margin on the same style takes it
// straight back: the parent lays the view out at `48 + marginTop + marginBottom` and the
// view's own bounds overhang that box, while a touch only ever reaches a view whose every
// ancestor contains the point too. `formStatus` carried `marginVertical: -8` under a
// comment saying the tap target "stays 48 dp" — it was 32.
//
// Swept across the whole sheet rather than asserted for that one style, because the shape
// is a general one and the next control to want a compact row will reach for the same
// trick: this is a property of the design system, not a fact about one form control.
describe('the 48 dp floor a style claims is a floor it keeps', () => {
  const negativeVerticalMargin = (style: Record<string, unknown>) =>
    [style.marginVertical, style.marginTop, style.marginBottom].filter(
      (value): value is number => typeof value === 'number' && value < 0,
    );

  it.each(['dark', 'light'] as const)('never shrinks a 48 dp box with a negative margin (%s)', (scheme) => {
    const sheet = makeStyles(scheme) as unknown as Record<string, Record<string, unknown>>;
    const claiming48 = Object.entries(sheet).filter(([, style]) => style?.minHeight === 48);
    // The sweep is worth nothing if it sweeps nothing: several controls declare this floor,
    // and a sheet where none did would pass every assertion below by vacuity.
    expect(claiming48.length).toBeGreaterThan(3);
    const shrunk = claiming48
      .filter(([, style]) => negativeVerticalMargin(style).length > 0)
      .map(([name]) => name);
    expect(shrunk).toEqual([]);
  });

  /**
   * **Every control drawn as a small pill inside a bigger target keeps the target** (M3c).
   *
   * §0.6's day strip, §2.4's *Complete dive*, the Map's
   * *Site page* all use one shape: `actionPill` nested inside a `Pressable` whose own box is
   * §0.5's 48 dp floor — "small visible control, generous hidden target". The pill itself is
   * 11 pt of label and ~26 dp tall, so **the floor is the only thing making any of them
   * pressable by a wet thumb**, and nothing was checking it: the sweep above only refuses a
   * negative margin on a box that already claims 48.
   *
   * Swept by NAME rather than listed, on this file's own rule: a style `X` whose sibling
   * `XPill` exists is one of these pairs by construction, so a fifth arrives already covered
   * and a fifth that forgot the floor fails here rather than shipping.
   */
  it.each(['dark', 'light'] as const)('gives every pill control a 48 dp box to sit in (%s)', (scheme) => {
    const sheet = makeStyles(scheme) as unknown as Record<string, Record<string, unknown>>;
    const pairs = Object.keys(sheet).filter((name) => sheet[`${name}Pill`] !== undefined);
    // Vacuity check, exactly as above: a sheet with no such pairs would pass by saying nothing.
    expect(pairs.length).toBeGreaterThan(3);
    const short = pairs.filter(
      (name) => sheet[name]?.minHeight !== 48 || sheet[name]?.minWidth !== 48,
    );
    expect(short).toEqual([]);
  });
});

// ──────────────────────────────────────────────────────────────────────────────────────
// **What a tap target IS, read off the app rather than listed here** (found in M2f).
// ──────────────────────────────────────────────────────────────────────────────────────

/**
 * **Neither sweep above can fail in the direction that matters.**
 *
 * The first one sweeps *the styles that already claim 48*. Delete `minHeight: 48` from a
 * shared definition (`outlinedAction`, say) and it does not fail — the keys built from it simply
 * leave the swept set, every remaining member still keeps its own claim, and the
 * `claiming48.length > 3` vacuity floor survives one fewer member. The second is a real check
 * and a narrow one: it knows about pills, because a pill is the one shape it can recognise by
 * name. Between them, a control that stops claiming §0.5's floor is invisible to this file —
 * which is that section's whole guarantee going unguarded, by a check that guards drift while
 * being itself a hand-maintained list of what to look at. This project's signature defect,
 * inside the test written to prevent it.
 *
 * So the subject set is read from the app instead: **every `<Pressable>` in a shipped `.tsx`,
 * and the sheet styles its own `style` prop names**. `Pressable` is the only touchable
 * primitive Ponor uses — there is no `TouchableOpacity`, `TouchableHighlight` or bare
 * `onPress` anywhere in `src/` — so *being one* is the definition of a tap target, this file
 * decides nothing, and a control added to a screen tomorrow is in the set before anybody
 * thinks to put it there. A hand-written list of "the styles that are tap targets" would be
 * the same defect one level up, which is what M2c's account-deletion check was caught doing.
 *
 * `src/db/schemaParity.test.ts` is the shape being copied, at the other end of the app:
 * enumerate the subjects from a source that is not this test, require every one of them to be
 * CLASSIFIED, and keep the departures as data with a reason attached rather than as a loosened
 * comparison. Compared as a set in both directions, so an exemption that goes stale — a style
 * that has since gained its floor, or stopped being pressed at all — fails here too.
 *
 * ── What this cannot see, stated plainly ──────────────────────────────────────────────
 *
 * **Width.** Most of these are rows as wide as the screen, about which a stylesheet has no
 * opinion to check. The pill sweep above is what holds the deliberately-small controls to
 * 48 x 48, and that is the half of §0.5 it owns.
 *
 * **`hitSlop`.** A prop, not a style. One control still reaches the floor that way; it is
 * named below and has to keep declaring the prop for its exemption to hold.
 *
 * **Whether a floor that IS claimed survives.** A negative margin taking it back is the first
 * sweep's business, and the two together are what §0.5 needs: this one says the claim is made,
 * that one says it is kept.
 */

/** `src/`, which is both the scan root and what failure messages are made relative to. */
const APP_SOURCE_ROOT = join(__dirname, '..');

/**
 * Every `.tsx` the app ships. Test files are excluded because a test may render a `Pressable`
 * of its own as a fixture, and a fixture is not a control a diver can reach.
 */
const appSources = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return appSources(path);
    return path.endsWith('.tsx') && !path.endsWith('.test.tsx') ? [path] : [];
  });

/**
 * The source with its comments and its string/template literals blanked to spaces, newlines
 * kept so the line numbers below still point at the file.
 *
 * Both halves earn their place. This repo's prose is long enough that a `<Pressable>` written
 * inside a docblock is a real possibility (`DiveRow.test.tsx` has one today), and it would
 * arrive here as a subject with no style prop and no way to acquire one. A `>` or a stray
 * brace inside a string would end an opening tag early and truncate the very prop being read.
 *
 * The one construct this cannot tell from a string is a regex literal, of which the app's
 * `.tsx` sources contain none. If one arrives, the tag it corrupts fails "names a style this
 * sheet defines" below rather than quietly leaving the set — the direction that matters.
 */
const codeOnly = (source: string): string => {
  const out = source.split('');
  const blank = (at: number) => {
    if (source[at] !== '\n') out[at] = ' ';
  };
  let i = 0;
  while (i < source.length) {
    const here = source[i];
    if (here === '/' && source[i + 1] === '/') {
      while (i < source.length && source[i] !== '\n') blank(i++);
    } else if (here === '/' && source[i + 1] === '*') {
      const closes = source.indexOf('*/', i + 2);
      const stop = closes === -1 ? source.length : closes + 2;
      while (i < stop) blank(i++);
    } else if (here === '"' || here === "'" || here === '`') {
      // A quote ends at its line's end unless it is a template literal, which is the one that
      // may span lines. That bound is the whole safety of this: JSX text is not a string, so an
      // apostrophe in a rendered word would otherwise open one that runs to the next quote
      // anywhere in the file — and a `Pressable` swallowed by it would leave the subject set
      // without failing anything, which is the failure this whole section exists to end.
      const spansLines = here === '`';
      i += 1;
      while (i < source.length && source[i] !== here && (spansLines || source[i] !== '\n')) {
        if (source[i] === '\\' && i + 1 < source.length) blank(i++);
        blank(i++);
      }
      if (source[i] === here) i += 1;
    } else {
      i += 1;
    }
  }
  return out.join('');
};

/**
 * An element's opening tag, from `<Name` to the `>` that closes it — brace depth, not the
 * first `>`, because every interesting prop on these is a JSX expression and several of them
 * contain a `>` (an arrow function, a comparison). Self-closing tags end at the same `>`.
 */
const openingTag = (source: string, from: number): string => {
  let depth = 0;
  for (let at = from; at < source.length; at += 1) {
    const here = source[at];
    if (here === '{') depth += 1;
    else if (here === '}') depth -= 1;
    else if (here === '>' && depth === 0) return source.slice(from, at);
  }
  return source.slice(from);
};

/** The `style={…}` prop's own expression, or `null` for a `Pressable` that declares none. */
const stylePropOf = (tag: string): string | null => {
  const opens = tag.search(/(?:^|\s)style=\{/);
  if (opens === -1) return null;
  const from = tag.indexOf('{', opens);
  let depth = 0;
  for (let at = from; at < tag.length; at += 1) {
    if (tag[at] === '{') depth += 1;
    else if (tag[at] === '}') {
      depth -= 1;
      if (depth === 0) return tag.slice(from, at + 1);
    }
  }
  return tag.slice(from);
};

interface PressSite {
  /** `screens/DiveDetailScreen.tsx:232`, so a failure says where to go and look. */
  readonly where: string;
  /** The sheet styles the `style` prop names, in the order a style array merges them. */
  readonly styles: readonly string[];
  /** Whether the site declares the one prop that can reach the floor without the sheet. */
  readonly hitSlop: boolean;
}

/** Every pressable control the app draws, found once. */
const PRESSABLES: readonly PressSite[] = appSources(APP_SOURCE_ROOT).flatMap((file) => {
  const source = codeOnly(readFileSync(file, 'utf8'));
  const sites: PressSite[] = [];
  const tags = /<Pressable\b/g;
  let found: RegExpExecArray | null = tags.exec(source);
  while (found !== null) {
    const tag = openingTag(source, found.index);
    const styleProp = stylePropOf(tag) ?? '';
    sites.push({
      where: `${relative(APP_SOURCE_ROOT, file)}:${source.slice(0, found.index).split('\n').length}`,
      styles: [...styleProp.matchAll(/\bstyles\.([A-Za-z0-9_]+)/g)].flatMap((name) =>
        name[1] === undefined ? [] : [name[1]],
      ),
      hitSlop: /(?:^|\s)hitSlop=/.test(tag),
    });
    found = tags.exec(source);
  }
  return sites;
});

/**
 * **The pressable styles that do NOT meet the floor in the sheet, and why.** Data with a
 * reason attached, in `schemaParity.test.ts`'s sense: an exemption is a deliberate edit, it is
 * compared as a set in both directions, and each of these two carries a mechanism or a
 * measurement rather than a shrug.
 */
const BELOW_THE_FLOOR: Record<string, string> = {
  recordSheetScrim:
    'The whole screen behind the dive detail\'s record-actions sheet (issue #3): `flex: 1` inside a ' +
    'full-screen `Modal`, so its height is the display\'s and no number a style could state. It ' +
    'claims no floor because it is never smaller than the screen; the sheet\'s own actions are ' +
    '64 and its Cancel 52, and those are swept like every other control.',
  confirmSheetScrim:
    'The whole screen behind the confirmation sheet (issue #54): `flex: 1` inside a full-screen ' +
    '`Modal`, the record-actions sheet\'s scrim over again, so its height is the display\'s and no ' +
    'number a style could state. The sheet\'s own action and Cancel rows are 56 and are swept like ' +
    'every other control.',
  pickerCardScrim:
    'The page under a place\'s card on the picker\'s list (issue #161): laid over the page at all four ' +
    'edges, absolutely, so its height is the page\'s and no number a style could state. The card\'s ' +
    'own *Close*, its two rows to a page and its *Use* button are 48 and are swept like every other control.',
  pagePickerLayer:
    'The page under the window a date or a time is picked in on a tablet (issue #155): laid over the page ' +
    'at all four edges, absolutely, so its height is the page\'s and no number a style could state. The ' +
    'bar on the window is 48 and is swept like every other control.',
  railScrimPress:
    'The page under the open rail in a window with no room for both (issue #143): `flex: 1` in a ' +
    'layer laid over the whole window, so its height is the window\'s and no number a style could ' +
    'state. The rail\'s own rows and controls are 48 and are swept like every other control.',
  reorderButton:
    'A 34 x 26 visible box that reaches 48 x 48 through `ARROW_HIT_SLOP` (ReorderControls.tsx), ' +
    'which is a prop and not a style — §0.6 wanted the arrows narrower than the row they sit ' +
    'beside. The arithmetic is proven on the rendered node in ReorderControls.test.tsx ("still ' +
    'reaches a 48 dp touch target via hitSlop"), the container that has to be big enough to ' +
    'DELIVER that slop is pinned by "the reorder arrows row" below, and the prop itself is ' +
    'required to still be there by the test that reads this list.',
  siteRegionLine:
    'The line under a site\'s name (#93), `Indonesia · Bali`, which opens the Sites directory on ' +
    'its region: a 26 pt box (16 leading, 5 above and below) that reaches 48 through ' +
    '`SITE_REGION_HIT_SLOP` — the spec\'s "48 pt target through hit slop", since a 48 pt line would ' +
    'part the name, the line and the summary the board sets 5 apart. The slop is required to still ' +
    'be there by the test below, and its arithmetic is asserted here and on the rendered node in ' +
    'DiveSiteScreen.test.tsx.',
  reviewWriter:
    'Who wrote a review (#43), pressed to their page: a name 20 tall at the head of a row padded 14 above and ' +
    'below, so it reaches 48 through `REVIEW_LINE_HIT_SLOP` and no further than the row. A 48 pt line would ' +
    'part the name from the rating and the words the board sets 6 apart. The slop is required by the test below.',
  reviewPlaceRow:
    'The place at the head of a review on its writer’s page (#43): the same line, the same slop.',
  ownVersionRow:
    'The line under a field that is the diver\'s own (#55), `yours · Public version`, which opens the ' +
    'public value in place: a 22 pt row that reaches 48 through `OWN_VERSION_HIT_SLOP` (all of it ' +
    'below, `OWN_VERSION_HIT_SLOP_UNDER_CONTROL`, straight under a control) — the spec\'s ' +
    '"made a 48 pt target by slop, as the region line is", since a 48 pt line would part a field from ' +
    'the line about it. The slop is required to still be there by the test below, and its arithmetic ' +
    'is asserted here and on the rendered node in OwnVersionLine.test.tsx.',
};

/**
 * **`detailRow` was the second entry here and M3k removed it, which is what an exemption list is
 * for.**
 *
 * It said the dive detail's *Site* and *Centre* rows navigate with no floor, that both ways out
 * cost something a stylesheet cannot decide alone, and that the choice was the owner's and wanted
 * a device. It got one: the row answered at y=351 and y=358 and not at y=364 — a ~9 pt dead band
 * between two adjacent navigation targets — and the answer was the `minHeight`, not the slop,
 * because slop deep enough to reach the floor overruns `detailCluster`'s 10 pt gap and hands
 * presses aimed at the site to the centre.
 *
 * What it became was a rule: **a row you can press is a control and takes the floor**. M3k left
 * the fact rows dense beside it; issue #3 brought every row on the screen to the canvas's 48, so
 * the pressable row and the fact rows are now one `detailRow` and the floor is simply the row's
 * height. The sweep below is what carries it — the pressable row clears 48 on `detailRow` alone,
 * and a navigation row that lost the floor arrives here as a failure rather than as a new entry
 * in this list.
 */

describe('every control the app can press', () => {
  // §0.5's floor, and the two ways a style can claim it: `minHeight` for a control that grows
  // with its label, a fixed `height` for one drawn at exactly the target's size (`capsuleGlyph`,
  // `ratingTarget`). Reading only `minHeight` would put those two in the exemption list for no
  // reason, which is how an exemption list stops meaning anything.
  const claimedHeight = (style: Record<string, unknown>) =>
    Math.max(
      ...[style.minHeight, style.height]
        .filter((value): value is number => typeof value === 'number')
        .concat(0),
    );

  it('finds all of them, and every one names a style this sheet defines', () => {
    // The sweep is worth nothing if it sweeps nothing, and this one is a file walk: a wrong
    // root, a rename of `src/screens`, or a tag reader that stops matching would otherwise
    // leave every assertion below passing over an empty list. 57 sites today.
    expect(PRESSABLES.length).toBeGreaterThan(40);

    // **No subject may silently drop out** — the property the swept-set version lacked, and the
    // reason this is a check of its own rather than a `filter` upstream of the floor. A
    // `Pressable` with no `style` prop at all, or one styled from somewhere this file cannot
    // read, is not a control that passes: it is a control nothing here can speak for.
    const sheet = makeStyles('dark') as unknown as Record<string, Record<string, unknown>>;
    const unreadable = PRESSABLES.filter(
      (site) => !site.styles.some((name) => sheet[name] !== undefined),
    ).map((site) => site.where);
    expect(unreadable).toEqual([]);
  });

  it.each(['dark', 'light'] as const)('gives every one of them §0.5’s 48 dp floor, or says why not (%s)', (scheme) => {
    const sheet = makeStyles(scheme) as unknown as Record<string, Record<string, unknown>>;
    const short = PRESSABLES.filter((site) => {
      const merged = site.styles.reduce(
        (box, name) => ({ ...box, ...(sheet[name] ?? {}) }),
        {} as Record<string, unknown>,
      );
      return claimedHeight(merged) < 48;
    }).map((site) => site.styles[0]);

    // A set, in both directions. A control that loses its floor arrives here and fails; an
    // exemption for a control that has since gained one, or been deleted, fails just as loudly
    // — which is the half that keeps this list from becoming the hand-maintained thing it
    // replaces.
    expect([...new Set(short)].sort()).toEqual(Object.keys(BELOW_THE_FLOOR).sort());
  });

  // **The one exemption whose mechanism this file CAN see, required to still be there.** An
  // exemption that only says words is a comment; this one names `hitSlop`, so deleting the prop
  // from ReorderControls.tsx has to fail something — and the sheet cannot notice, because the
  // arrows' own style is 34 x 26 either way.
  it('keeps the slop the one hitSlop exemption is granted for', () => {
    const arrows = PRESSABLES.filter((site) => site.styles[0] === 'reorderButton');
    expect(arrows.length).toBeGreaterThan(0);
    expect(arrows.filter((site) => !site.hitSlop).map((site) => site.where)).toEqual([]);
  });

  // The second exemption on slop (#93): the site page's region line, and the slop has to make 48.
  it('keeps the slop the region line’s exemption is granted for, and it makes 48', () => {
    const lines = PRESSABLES.filter((site) => site.styles[0] === 'siteRegionLine');
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.filter((site) => !site.hitSlop).map((site) => site.where)).toEqual([]);
    const sheet = makeStyles('light');
    const box =
      (sheet.siteRegionLine.paddingVertical as number) * 2 + (sheet.siteRegion.lineHeight as number);
    expect(box + SITE_REGION_HIT_SLOP.top + SITE_REGION_HIT_SLOP.bottom).toBeGreaterThanOrEqual(48);
  });

  // #43's two lines at the head of a review.
  it.each(['reviewWriter', 'reviewPlaceRow'])('keeps the slop %s’s exemption is granted for, and it makes 48', (name) => {
    const lines = PRESSABLES.filter((site) => site.styles[0] === name);
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.filter((site) => !site.hitSlop).map((site) => site.where)).toEqual([]);
    const sheet = makeStyles('light');
    expect((sheet.reviewName.lineHeight as number) + REVIEW_LINE_HIT_SLOP.top + REVIEW_LINE_HIT_SLOP.bottom).toBeGreaterThanOrEqual(48);
    expect(REVIEW_LINE_HIT_SLOP.top).toBeLessThanOrEqual(sheet.reviewItem.paddingVertical as number);
  });

  // A name of thirty letters wraps before the ⋯ instead of running under it, which a browser does by default.
  it('lets who wrote a review give way to what stands after it', () => {
    const sheet = makeStyles('light');
    expect([sheet.reviewSigned.flexShrink, sheet.reviewWriter.flexShrink]).toEqual([1, 1]);
  });

  // The third (#55): the line under a field that is the diver's, and the slop has to make 48.
  it('keeps the slop the own-version line’s exemption is granted for, and it makes 48', () => {
    const lines = PRESSABLES.filter((site) => site.styles[0] === 'ownVersionRow');
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.filter((site) => !site.hitSlop).map((site) => site.where)).toEqual([]);
    const row = makeStyles('light').ownVersionRow.minHeight as number;
    // Both slops make 48: the even one, and the one under a control, which takes nothing above the line.
    for (const slop of [OWN_VERSION_HIT_SLOP, OWN_VERSION_HIT_SLOP_UNDER_CONTROL]) {
      expect(row + slop.top + slop.bottom).toBeGreaterThanOrEqual(48);
    }
    expect(OWN_VERSION_HIT_SLOP_UNDER_CONTROL.top).toBe(0);
  });
});

/**
 * **The dive detail's rows: one height, centred, the ones you press included** (M3k's floor,
 * issue #3's canvas, and the owner's call on PR #20).
 *
 * A navigating row is a `Pressable` on `detailRow` and nothing else, so the sweep above reads
 * this row's height for it; what the sweep cannot see is the centring. A 21 pt line left at the
 * top of a 48 pt box has 27 pt of empty ink under it — a row that reads as having failed to
 * render — and #3 moved the row from `flex-start` to `center` for exactly that.
 * DiveDetailScreen.test.tsx asks the rendered rows the same thing, pressable and read alike.
 */
describe('the dive detail’s rows', () => {
  it('are the canvas’s 48, centred, in both themes', () => {
    for (const scheme of ['dark', 'light'] as const) {
      const sheet = makeStyles(scheme) as unknown as Record<string, Record<string, unknown>>;
      expect(sheet.detailRow?.minHeight).toBe(48);
      expect(sheet.detailRow?.alignItems).toBe('center');
    }
  });
});

/**
 * **The map's marks, issue #84 — the owner's pick D**: small marks in ink, each with its name
 * beside it. What the stylesheet can pin is the vocabulary's geometry and ink; whether the marks
 * sit on their coordinates and read apart over Apple's muted map is the simulator's (DiveMap.tsx,
 * `MapMarkItem`, records the three layouts it measured).
 */

describe('a map mark', () => {
  /**
   * **Three shapes, so the kinds read apart before anything inside them does**: a hollow round dot,
   * a fully rounded pill, and a square with corners — and the square is the one kind that is not
   * round, because §3's one forbidden confusion is a centre reading as a site.
   */
  it.each(['dark', 'light'] as const)('draws the three kinds in three shapes (%s)', (scheme) => {
    const sheet = makeStyles(scheme) as unknown as Record<string, Record<string, number>>;
    expect(sheet.mapDot?.borderRadius).toBe((sheet.mapDot?.width ?? 0) / 2);
    expect(sheet.mapCount?.borderRadius).toBe((sheet.mapCount?.height ?? 0) / 2);
    expect(sheet.mapSquare?.borderRadius).toBeLessThan((sheet.mapSquare?.width ?? 0) / 2);
  });

  /**
   * **Ink only** (§0.1): every mark is painted in `fg` and `surface`, one way round or the other —
   * the dot hollow (`surface` inside an `fg` ring), the count pill solid (`fg` inside a `surface`
   * ring that keeps it off the map's own dark ink), the square hollow.
   */
  it.each(['dark', 'light'] as const)('paints every mark in the two inks and no other (%s)', (scheme) => {
    const theme = themeFor(scheme);
    const sheet = makeStyles(scheme) as unknown as Record<string, Record<string, unknown>>;
    expect([sheet.mapDot?.backgroundColor, sheet.mapDot?.borderColor]).toEqual([theme.surface, theme.fg]);
    expect([sheet.mapCount?.backgroundColor, sheet.mapCount?.borderColor]).toEqual([theme.fg, theme.surface]);
    expect([sheet.mapSquare?.backgroundColor, sheet.mapSquare?.borderColor]).toEqual([theme.surface, theme.fg]);
    expect(sheet.mapCountLabel?.color).toBe(theme.surface);
    expect(sheet.mapDotPip?.backgroundColor).toBe(theme.fg);
  });

  /**
   * **A chosen mark is the same mark, bigger** — by one factor for every kind, so a focused site
   * and a pressed place are visibly the same state — and its `Chosen` style changes its size and
   * nothing else: a chosen dot that acquired a fill would read as a count pill.
   */
  it('grows a chosen mark by one factor and touches nothing but its size', () => {
    const sheet = makeStyles('dark') as unknown as Record<string, Record<string, number>>;
    const factor = (sheet.mapDotChosen?.width ?? 0) / (sheet.mapDot?.width ?? 1);
    expect(factor).toBeGreaterThan(1);
    expect((sheet.mapCountChosen?.height ?? 0) / (sheet.mapCount?.height ?? 1)).toBeCloseTo(factor);
    expect((sheet.mapSquareChosen?.width ?? 0) / (sheet.mapSquare?.width ?? 1)).toBeCloseTo(factor);
    for (const chosen of ['mapDotChosen', 'mapCountChosen', 'mapSquareChosen']) {
      for (const key of Object.keys(sheet[chosen] ?? {})) {
        expect(['width', 'height', 'minWidth', 'borderRadius']).toContain(key);
      }
    }
  });

  /**
   * **The halo is ink at low strength, and big enough to show round the biggest chosen mark** —
   * the canvas's selected place sits in a soft disc, never in a hue.
   */
  it.each(['dark', 'light'] as const)('haloes a chosen mark in faint ink (%s)', (scheme) => {
    const theme = themeFor(scheme);
    const sheet = makeStyles(scheme) as unknown as Record<string, Record<string, number | string>>;
    expect(sheet.mapMarkHalo?.backgroundColor).toBe(theme.fg);
    expect(sheet.mapMarkHalo?.opacity as number).toBeLessThan(0.5);
    expect(sheet.mapMarkHalo?.width as number).toBeGreaterThan(sheet.mapCountChosen?.height as number);
  });

  /**
   * **A name is a muted pill, and the chosen one is inverted** — `mapLabel`/`mapLabelFg`, two grey
   * steps that are tokens of their own (tokens.js), and `action` ink for the chosen place, as a
   * chosen chip is (§0.6). Its pointer is painted with it, so the two never part.
   */
  it.each(['dark', 'light'] as const)('draws a name in the label inks, and a chosen name inverted (%s)', (scheme) => {
    const theme = themeFor(scheme);
    const sheet = makeStyles(scheme) as unknown as Record<string, Record<string, unknown>>;
    expect(sheet.mapLabel?.backgroundColor).toBe(theme.mapLabel);
    expect(sheet.mapLabelText?.color).toBe(theme.mapLabelFg);
    expect(sheet.mapLabelPointer?.backgroundColor).toBe(theme.mapLabel);
    expect(sheet.mapLabelChosen?.backgroundColor).toBe(theme.action);
    expect(sheet.mapLabelTextChosen?.color).toBe(theme.actionFg);
    expect(sheet.mapLabelPointerChosen?.backgroundColor).toBe(theme.action);
    expect(theme.mapLabel).not.toBe(theme.mapLabelFg);
  });

  /**
   * **The iOS box is the size the measurement found** — the one layout that sat on its coordinate —
   * and the mark's slot and the name's lane are centred on it.
   */
  it('centres the mark and the name on the 22 pt box Apple Maps places', () => {
    const sheet = makeStyles('light') as unknown as Record<string, Record<string, number>>;
    expect(sheet.mapPin?.width).toBe(22);
    expect(sheet.mapPin?.height).toBe(22);
    const slot = sheet.mapPinSlot;
    expect((slot?.left ?? 0) * 2 + (slot?.width ?? 0)).toBe(22);
    expect((slot?.top ?? 0) * 2 + (slot?.height ?? 0)).toBe(22);
    const lane = sheet.mapLabelLane;
    expect((lane?.top ?? 0) * 2 + (lane?.height ?? 0)).toBe(22);
    expect(lane?.height).toBe(sheet.mapLabel?.height);
  });
});

describe('the picker map (#30)', () => {
  /**
   * **The pin is one teardrop, its point on the spot** — a square with three corners rounded to a
   * circle and the fourth sharp, turned so the sharp corner points down. Drawn as a disc over a
   * turned square it read as two marks on the simulator: a diamond is widest in its middle, so it
   * hung under the disc rather than growing out of it.
   */
  it.each(['dark', 'light'] as const)('draws the pin as one teardrop pointing down (%s)', (scheme) => {
    const sheet = makeStyles(scheme) as unknown as Record<string, Record<string, unknown>>;
    const head = sheet.mapDroppedPinHead ?? {};
    const round = (head.width as number) / 2;
    expect([head.borderTopLeftRadius, head.borderTopRightRadius, head.borderBottomRightRadius]).toEqual([round, round, round]);
    expect(head.borderBottomLeftRadius).toBe(0);
    expect(head.transform).toEqual([{ rotate: '-45deg' }]);
    // The drawing ends at the point: half the head above its centre, half a diagonal below.
    expect(sheet.mapDroppedPin?.height).toBeCloseTo(round + (head.width as number) * Math.SQRT1_2, 5);
  });

  /**
   * **The dropped pin and a centre you have dived with are ink too** (§0.1): the pin's head is `fg`
   * ringed in `surface` with a `surface` dot; the dived centre is the square filled —
   * `fg` inside a `surface` edge, as the count pill is.
   */
  /**
   * **Your sites' filter icon, switched on, inverts as the capsule's other icons do**: the pill turns
   * `actionFg` inside an `action` ring, the mark in it (#158) `action` — on the switch's `action` disc.
   */
  it.each(['dark', 'light'] as const)('inverts your sites’ filter pill when it is on (%s)', (scheme) => {
    const theme = themeFor(scheme);
    const sheet = makeStyles(scheme) as unknown as Record<string, Record<string, unknown>>;
    expect([sheet.mapKindMineOn?.backgroundColor, sheet.mapKindMineOn?.borderColor]).toEqual([theme.actionFg, theme.action]);
    expect([sheet.mapKindMark?.tintColor, sheet.mapKindMarkOn?.tintColor]).toEqual([theme.surface, theme.action]);
  });

  it.each(['dark', 'light'] as const)('paints the pin and the filled square in the two inks (%s)', (scheme) => {
    const theme = themeFor(scheme);
    const sheet = makeStyles(scheme) as unknown as Record<string, Record<string, unknown>>;
    expect([sheet.mapDroppedPinHead?.backgroundColor, sheet.mapDroppedPinHead?.borderColor]).toEqual([theme.fg, theme.surface]);
    expect(sheet.mapDroppedPinDot?.backgroundColor).toBe(theme.surface);
    expect([sheet.mapSquareDived?.backgroundColor, sheet.mapSquareDived?.borderColor]).toEqual([theme.fg, theme.surface]);
  });
});

// Every field on the dive form (FormField.tsx, DateTimeField.tsx, OptionChips in
// DiveFormScreen.tsx) is one CONTROL row: §0.6's clear control, a picker field's `×` and the
// field's own input all land in it (M1h's accessory chips did too, until #58). The
// two `×` controls reached §0.5's floor through `hitSlop` when this was written and are one real
// 48 dp box now (`ClearFieldControl`; its own test and `DateTimeField`'s assert it has no slop) —
// either way the row has to be at least as tall as the tallest thing that sits in it, and it was
// 24 dp while its contents claimed 48. Pinned here rather than left implicit: a row that is only
// as tall as its label is what put those targets outside their own row in the first place.
//
// The floor moved from `formFieldHeader` (the label row above a bordered input) to
// `formField` itself when §0.6's design pass collapsed the two into one row — same floor,
// same reason, one row instead of two.
describe('the form field row', () => {
  it('is tall enough for the controls that sit in it', () => {
    expect(makeStyles('dark').formField.minHeight).toBe(48);
  });

  // ...and the LABEL/VALUE line inside it carries the floor too, which neither of the two
  // above implies. A field whose value trails gets there for free: the input's own 48 sets
  // the line's height, `formField` centres it, and the label lands 24 below the hairline. A
  // field whose value is STACKED underneath — `OptionChips`, notes, an opened picker — has
  // content past 48 already, so the centring does nothing and the line collapsed to the
  // height of the label text: *Units* sat 10 below Settings' first hairline, touching it,
  // while *Dives before Ponor* under it sat at 24 (reported on the running app). Tied to the
  // input's own floor rather than to a retyped 48, because they are the same floor: the row
  // has to be at least as tall as the tallest thing that can sit in it.
  it('holds the label line at that floor too, so a stacked field keeps its label off the rule', () => {
    const styles = makeStyles('dark');
    expect(styles.formFieldRow.minHeight).toBe(styles.formFieldInput.minHeight);
    expect(styles.formFieldRow.minHeight).toBe(styles.formField.minHeight);
  });

  // ...and the input inside it reaches the floor too, which the row's own height does not
  // imply: a `TextInput` shorter than its row leaves the rest of that row inert, so a diver
  // aiming at the field's top or bottom third focuses nothing. Both halves are needed —
  // vertical padding on the row would satisfy the assertion above while breaking this one.
  it('gives the input the same floor, so the whole row focuses the field', () => {
    expect(makeStyles('dark').formFieldInput.minHeight).toBe(48);
    // No vertical padding on the row, in any of its three spellings: padding there would
    // hold the row at 48 while pushing the input — the thing a diver taps to start typing —
    // below the floor, which is exactly the shape `da2769f` found in four controls at once.
    const row = makeStyles('dark').formField as unknown as Record<string, unknown>;
    expect(row.paddingVertical ?? 0).toBe(0);
    expect(row.paddingTop ?? 0).toBe(0);
    expect(row.paddingBottom ?? 0).toBe(0);
  });
});

// The reorder arrows are the same arrangement one screen over: a 34 x 26 visible box
// reaching 48 dp through hitSlop, inside a container that has to be big enough to deliver
// it. `ARROW_HIT_SLOP` (ReorderControls.tsx) is 11 vertical / 7 horizontal.
describe('the reorder arrows row', () => {
  it('holds the slop its buttons declare, vertically and at both ends', () => {
    const arrows = makeStyles('dark').reorderArrows;
    expect(arrows.minHeight).toBeGreaterThanOrEqual(26 + 11 * 2);
    expect(arrows.paddingHorizontal).toBeGreaterThanOrEqual(7);
  });

  it('keeps the two buttons far enough apart that their slop cannot overlap', () => {
    // Facing slops of 7 need 14 between the boxes. Any less and the down arrow — drawn
    // later, so hit-tested first — would take presses aimed at the up arrow, which is the
    // worst possible failure for a control whose whole job is direction.
    expect(makeStyles('dark').reorderArrows.gap).toBeGreaterThanOrEqual(7 * 2);
  });
});

// **The rating dots begin in the form's leading column, like every other row's contents.**
// §0.6 puts the chips and the dots in the same slot — a field's second line — and a field's
// contents start at its own inset; `formRatingRow`'s comment says so in words ("it starts at
// the leading edge under its own label") and, until a review measured it on a device, it did
// not: each dot is centred inside its 48 dp target (§0.5's floor per dot, since each dot is a
// control), so the first dot's ink sat 15 dp right of the label above it and of every chip on
// the form.
//
// Pinned here, as a RELATIONSHIP between the three styles rather than as the number `-15`,
// because the number is not the rule: the rule is that the row gives back exactly the slack
// its own targets take, so resizing a dot or a target cannot silently reintroduce the indent.
// A geometry defect is otherwise invisible in review — every one of the three styles reads
// correctly on its own, and the offset only exists between them.
describe('the form rating row', () => {
  it.each(['dark', 'light'] as const)('starts its first dot where the label above it starts (%s)', (scheme) => {
    const sheet = makeStyles(scheme) as unknown as Record<string, Record<string, unknown>>;
    const target = Number(sheet.ratingTarget?.width);
    const dot = Number(sheet.ratingDotField?.width);
    const slack = (target - dot) / 2;
    // The centring is real — a target the size of its dot would make this whole rule moot and
    // the assertion below pass on zero.
    expect(slack).toBeGreaterThan(0);
    expect(sheet.formRatingRow?.marginLeft).toBe(-slack);
  });

  it.each(['dark', 'light'] as const)('is a leading row, not a centred or trailing one (%s)', (scheme) => {
    // The other way to lose the alignment, and the one that is a single word rather than a
    // measurement: `justifyContent: 'center'` on this row re-centres all five targets in the
    // field's width and moves the offset above from a correction into a new error. Five 48 dp
    // targets are laid out to fit without wrapping (see the style's own comment), so nothing
    // here ever needs a distribution rule — the absence is the design.
    const sheet = makeStyles(scheme) as unknown as Record<string, Record<string, unknown>>;
    expect(sheet.formRatingRow?.justifyContent ?? 'flex-start').toBe('flex-start');
  });
});

// DESIGN.md §4.1: what a screen calls itself is one rule, so it has one owner. Three screens
// draw a title — the dive form, Settings, and the Dives list — and the face, size and ink of
// all three come from one `screenHeading` definition; each screen supplies only the column it
// indents to, which genuinely differs (the form and Settings use the form row's 20, the Dives
// list its own rows' 16). Pinned as agreement rather than as values, so the three can still
// be restyled together and can no longer drift apart one at a time.
//
// The Dives list's title is a native LARGE title now — it lives in the scroll content and
// scrolls away — and it still reads at this one size rather than at UIKit's 34: taking that
// would have split this rule three ways for one screen.
describe('a screen title', () => {
  it('reads the same on every screen that draws one', () => {
    const styles = makeStyles('dark');
    const dives = styles.divesTitle as Record<string, unknown>;
    for (const other of [
      styles.formHeading,
      styles.settingsHeading,
      styles.certificationHeading,
      // Issue #19's *Choose a site*, and the *New dive site* page it pushes.
      styles.pickerHeading,
      styles.newPlaceHeading,
    ] as Record<string, unknown>[]) {
      expect(dives.fontFamily).toBe(other.fontFamily);
      expect(dives.fontSize).toBe(other.fontSize);
      expect(dives.color).toBe(other.color);
    }
  });

  // A title with nothing on its line must not carry the `flex: 1` that lets one wrap beside a
  // control (§0.5's Czech): the map sheet's name shares its line with the close control and
  // needs it, while the form's, Settings' and the Dives list's titles have the line to
  // themselves and would be claiming membership of a row they are not in. Written as the
  // contrast rather than as separate assertions, since it is the difference that is the rule.
  it('takes the wrapping flex only where something shares its line', () => {
    const styles = makeStyles('dark');
    expect((styles.mapSheetTitle as Record<string, unknown>).flex).toBe(1);
    expect((styles.formHeading as Record<string, unknown>).flex).toBeUndefined();
    expect((styles.divesTitle as Record<string, unknown>).flex).toBeUndefined();
    expect((styles.settingsHeading as Record<string, unknown>).flex).toBeUndefined();
    expect((styles.accountTitle as Record<string, unknown>).flex).toBeUndefined();
  });

  /**
   * **The one exception, and it is the owner's** (issue #24, 2026-11-16). M2e kept the account
   * screen's title at every other title's 20 on the argument that a sign-in screen is where a
   * title quietly grows a size of its own. The owner found the screen "boring" and picked the
   * design canvas's grouped option, which draws it at 28 — so the exception is pinned as an
   * exception: one screen, the screen face and ink, a size of its own.
   */
  it('lets the account screen alone take a larger title, in the same ink', () => {
    const styles = makeStyles('dark');
    const account = styles.accountTitle as Record<string, unknown>;
    const dives = styles.divesTitle as Record<string, unknown>;
    expect(account.fontSize).toBe(28);
    expect(account.fontSize).toBeGreaterThan(dives.fontSize as number);
    expect(account.color).toBe(dives.color);
  });
});

// **Where the top of a screen is — one owner, one answer** (DESIGN.md §4.1). The Dives
// screen got this rule first, in the pinned bar it has since lost, and the other five roots
// kept the sheet's flat 48 for a release, which is INSIDE the safe area on a Dynamic Island
// phone: measured on an
// iPhone 17 Pro, the capsule sat at 62 pt (exactly where iOS 26's Files puts its trailing
// `•••`) while "Settings" sat at 56.3 and crowded the island. Two screens of one app
// disagreeing about where the top is, and only one agreeing with iOS.
//
// The helper is what these tests pin, deliberately: it is the rule, and it is a pure
// function of the device's inset. Restating each screen's resulting padding here would be
// six assertions that can only fail by being edited, and none of them would have caught the
// defect — every one of the six was green while Settings was 5.7 pt too high.
describe('the screen top inset', () => {
  // Pinned as the RULE (the greater of the device's inset and the app's own floor) rather
  // than as 62, which is one phone's answer: a hard-coded 62 would be wrong on every device
  // without an island, and is the reason this is a function of `insets.top` at all.
  it('clears the greater of the device safe area and the app floor', () => {
    // A Dynamic Island phone (iPhone 17 Pro reports 62): the device wins, and the app lands
    // on the same line iOS 26's own apps use.
    expect(screenTopInset(62)).toBe(62);
    // A notched phone, an iPad (24) and an iPhone SE (20): the app's own floor wins, so
    // nothing moves from where it has sat since M0, and the wide layout's two columns stay
    // aligned (the list column's bar and the detail pane beside it ask this same function).
    expect(screenTopInset(47)).toBe(48);
    expect(screenTopInset(24)).toBe(48);
    expect(screenTopInset(0)).toBe(48);
    // It is a floor, not a clamp: a device with a deeper inset than any shipped today gets
    // its own clearance rather than being cropped back to 48.
    expect(screenTopInset(100)).toBe(100);
  });

  // **The second implementation, as a property of the sheet.** `screen` carried
  // `paddingTop: 48` — a second answer to the question the helper above owns, and the one
  // every screen except Dives was actually getting. It cannot come back quietly: a static
  // number here would silently outrank nothing and silently under-clear an island, whereas
  // its absence forces every root to compose the device's answer in. Asserted as "no top
  // padding at all" rather than as some particular number, because any number here is the
  // defect regardless of which one it is.
  it('is not also written into the sheet, where the device cannot be read', () => {
    for (const scheme of ['dark', 'light'] as const) {
      const screen = makeStyles(scheme).screen as Record<string, unknown>;
      expect(screen.paddingTop).toBeUndefined();
      expect(screen.padding).toBeUndefined();
      expect(screen.paddingVertical).toBeUndefined();
    }
  });
});

// **Where the bottom of a screen is — the other edge, and the same rule** (DESIGN.md §4.1,
// M1h). The empty state's "Log your first dive" sat behind the iOS 26 Liquid Glass tab bar
// for a release: `emptyStateWrap` carried `paddingBottom: 48`, and a screen inside `(tabs)`
// reports 83 pt of bottom safe area on an iPhone 17 Pro — 34 of home indicator plus a 49 pt
// `UITabBar`, measured on the device against the same app's dive form, which is drawn over
// the tabs and reports 34. §0.6 leaves the top-right capsule off the empty logbook on
// purpose, so the hidden button was a first-run diver's only way into the form.
//
// The helper is what these pin, for the reason the top's own tests give: it IS the rule, and
// restating the padding each screen ends up with would be assertions that can only fail by
// being edited. What no assertion in this file can do is SEE a tab bar — that is a fact
// about a real UITabBarController, not about a stylesheet — so these pin the arithmetic and
// DivesScreen.test.tsx pins that the screen actually asks for it.
describe('the screen bottom inset', () => {
  // Pinned as the RULE (the greater of the device's inset and the app's own floor) rather
  // than as 83, which is one phone's answer on one kind of screen.
  it('clears the greater of the device safe area and the app floor', () => {
    // A tab screen on an iPhone 17 Pro: home indicator plus the Liquid Glass bar in front of
    // it, which UIKit reports as one inset. The device wins, and the button clears the bar.
    expect(screenBottomInset(83)).toBe(83);
    // The same phone with no tab bar over the screen (the dive form reports exactly this),
    // and an Android gesture strip: the app's own floor wins.
    expect(screenBottomInset(34)).toBe(48);
    // The browser, where the tab bar is a sibling below the screen and obscures nothing:
    // the empty state keeps the 48 it has had since M0, so nothing moves there.
    expect(screenBottomInset(0)).toBe(48);
    // A floor, not a clamp: a device with a deeper inset than anything shipped today gets
    // its own clearance instead of being cropped back to 48 and hidden all over again.
    expect(screenBottomInset(120)).toBe(120);
  });

  // A sheet or a card standing on a map's bottom edge (#158). Where the device reports something
  // there, the sheet clears it as any screen does; where it reports nothing, the sheet ends at its
  // own gap, because the floor is for a page's last line and would be an empty strip on a card.
  it('is only a gap for a sheet on a map with nothing over its foot', () => {
    expect(sheetBottomInset(83, 4)).toBe(83);
    expect(sheetBottomInset(34, 16)).toBe(48);
    expect(sheetBottomInset(0, 16)).toBe(16);
  });

  // **The constant, as a property of the sheet.** `emptyStateWrap` held `paddingBottom: 48`
  // — a second answer to the question the helper above owns, and the one the button was
  // actually getting. Asserted as "no bottom padding at all" rather than as some particular
  // number, because any number here is the defect regardless of which one it is: 83 typed
  // into the sheet would look fixed on the one phone it was measured on and be wrong on
  // every other, which is the whole reason this is a function of `insets.bottom`.
  it('is not also written into the sheet, where the device cannot be read', () => {
    for (const scheme of ['dark', 'light'] as const) {
      const wrap = makeStyles(scheme).emptyStateWrap as Record<string, unknown>;
      expect(wrap.paddingBottom).toBeUndefined();
      expect(wrap.padding).toBeUndefined();
      expect(wrap.paddingVertical).toBeUndefined();
    }
  });
});

// **What each scrolling screen meets at its bottom edge, and why one constant could not
// serve two of them** (M1h, DESIGN.md §4.1's "a deliberate near-duplicate names its
// siblings"). `rowScrollContent` carried `paddingBottom: 40` for both the dive form and
// Settings. The form's scroll is a SIBLING ABOVE `formFooter`, which composes
// `insets.bottom + 24` itself, so its frame stops at the footer and 40 is internal spacing.
// Settings' scroll is its root's only child and runs to the bottom of the display, where 40
// is 43 pt short of the 83 a screen inside `(tabs)` reports — a last row under the Liquid
// Glass, invisible only because Settings has too few rows to reach the bottom. The Dives
// list had the same defect at 24 and enough rows to show it.
//
// Written as RELATIONS between the two styles rather than as their numbers: what matters is
// that they agree where they are one rule and differ where they are two, so re-merging them
// fails here, and so does splitting the half that was never in dispute.
describe('what a scrolling screen clears at its bottom edge', () => {
  it('shares the row rhythm between the form and Settings, and nothing about the bottom', () => {
    for (const scheme of ['dark', 'light'] as const) {
      const styles = makeStyles(scheme);
      const form = styles.formScrollContent as Record<string, unknown>;
      const settings = styles.settingsContent as Record<string, unknown>;

      // One rule, and it stays one: both screens are the same column of §0.6 rows, so where
      // their first row starts and how far apart their groups sit must not drift.
      expect(form.paddingTop).toBe(settings.paddingTop);
      expect(form.gap).toBe(settings.gap);

      // Two rules, and they must stay two. The form's bottom is a constant because a footer
      // that already spent the device's inset is what sits below it — reading the safe area
      // there would spend the tab bar twice, in the one place it is already spent.
      expect(typeof form.paddingBottom).toBe('number');
      // Settings' is the device's, so the sheet cannot hold it. Any number here is the
      // defect regardless of which one it is.
      expect(settings.paddingBottom).toBeUndefined();
      expect(settings.paddingVertical).toBeUndefined();
    }
  });

  // **The Dives list's contentContainer is empty on purpose**, and both absences are a defect
  // that has already shipped. `paddingTop` was 60 — clearance for a capsule that floated over
  // the TOP of the list's content. The capsule floats again (M1k) and this must stay 0
  // anyway, because it floats BESIDE the title rather than above it: 60 here would open the
  // list with a hole and push the title back down by more than the pinned bar ever did.
  // `paddingBottom` was 24, described in the sheet as "a last row's breathing room above the
  // tab bar", which is the claim it could not keep: 24 against an 83 pt inset put the last
  // dive 59 pt inside the bar, its site name cut mid-word.
  it('leaves the Dives list no clearance of its own at either end', () => {
    for (const scheme of ['dark', 'light'] as const) {
      const list = makeStyles(scheme).listContent as Record<string, unknown>;
      expect(list.paddingTop ?? 0).toBe(0);
      expect(list.paddingBottom).toBeUndefined();
      expect(list.padding).toBeUndefined();
      expect(list.paddingVertical).toBeUndefined();
    }
  });
});

// The Dives screen's floating capsule (DESIGN.md §0.6 and §10, the owner's call, M1k —
// replacing the pinned bar these tests used to describe). Three properties, and each is a
// defect this screen has already shipped in one direction or the other.
describe('the Dives screen floating capsule', () => {
  // **It floats, and it floats over a corner.** `position: absolute` is what takes it out of
  // flow — in flow it is the bar again, and the title goes back to sitting a bar's height too
  // low. `top: 0` is the region's own top edge (`divesListArea`), which is the title's, so
  // "beside the title" needs no arithmetic and no inset read twice.
  //
  // **No `left` and no `width`**, and that is the half that keeps it a capsule rather than a
  // strip: either one would stretch this wrapper across the screen, which would put an
  // invisible 48 pt band over the full width of the first row — swallowing taps meant for it —
  // and would be the pinned bar rebuilt as an overlay, which is the arrangement §10 rejected.
  it('floats out of flow at the top trailing corner, sized by the capsule and not by the screen', () => {
    for (const scheme of ['dark', 'light'] as const) {
      const float = makeStyles(scheme).capsuleFloat as Record<string, unknown>;
      expect(float.position).toBe('absolute');
      expect(float.top).toBe(0);
      expect(float.left).toBeUndefined();
      expect(float.width).toBeUndefined();
      // ...and it paints nothing. A ground here would be the opaque bar again, drawn over a
      // capsule whose own material is deliberately glass.
      expect(float.backgroundColor).toBeUndefined();
      // The region it floats in is a containing block and nothing else: give it padding or a
      // ground and `top: 0` stops meaning "the title's own top edge".
      expect(makeStyles(scheme).divesListArea).toEqual({ flex: 1 });
    }
  });

  // **The title lands where every other screen's title lands** — the owner's whole complaint
  // (M1k): "Dives" sat a pinned bar's height below "Settings" on the same phone, which nothing
  // could see because each screen's own spacing was correct in isolation. Written as the
  // relation rather than as 4: every root composes `screenTopInset`, so what remains is what
  // each screen puts between that inset and its first line, and the three must agree.
  //
  // The two zeroes are the rest of the sum, and each is a real way to break it: a `paddingTop`
  // on the Dives root's sheet entry (`screen`) would move that screen alone, and one on the
  // list's contentContainer would push the title down inside the scroll.
  it('starts the Dives title the same distance below the safe area as Settings', () => {
    // Every `paddingTop` between a screen's safe-area inset and its title, added up. Written
    // as a sum over the named layers rather than as one lookup, because the two screens reach
    // the same distance through different objects — a scroll's content padding on Settings, the
    // title's own on Dives — and it is the DISTANCE that has to agree.
    const topPadding = (sheet: Record<string, Record<string, unknown>>, keys: readonly string[]) =>
      keys.reduce((total, key) => {
        const value = sheet[key]?.paddingTop;
        return total + (typeof value === 'number' ? value : 0);
      }, 0);

    for (const scheme of ['dark', 'light'] as const) {
      const styles = makeStyles(scheme) as unknown as Record<string, Record<string, unknown>>;
      const dives = topPadding(styles, ['listContent', 'divesTitle']);
      const settings = topPadding(styles, ['settingsContent', 'settingsHeading']);
      // A sum of two absent paddings is 0 and would agree with anything, including a Dives
      // title that had lost its own spacing entirely.
      expect(dives).toBeGreaterThan(0);
      expect(dives).toBe(settings);
      // Neither screen's ROOT adds any of its own: both compose the device's inset and
      // nothing else (`screen` carries no `paddingTop` at all — the test above pins that).
      expect(styles.screen?.paddingTop).toBeUndefined();
    }
  });

  // The capsule, the large title and the list rows all sit on this screen's own 16 dp column
  // (§0.6), so the capsule's trailing edge lines up with the date ranges it floats near and
  // the title with the trip titles below it. Read off the sheet as a relation, so moving the
  // list's inset moves all of them rather than silently splitting them.
  it('shares the list rows own column with the title beneath it', () => {
    const styles = makeStyles('dark');
    const inset = (styles.capsuleFloat as Record<string, unknown>).right;
    expect(inset).toBe((styles.divesTitle as Record<string, unknown>).paddingHorizontal);
    expect(inset).toBe((styles.tripHeader as Record<string, unknown>).paddingHorizontal);
    expect(inset).toBe((styles.diveRow as Record<string, unknown>).paddingHorizontal);
  });

  // **The capsule reaches past the title, so the header's text column has to stop short of it**
  // (§0.6, M1m — the correction to M1l). The float is 48 pt tall at `top: 0` of the region the
  // title heads and the title's own block is about 36, so the two overlap in the vertical
  // whatever either does; the clearance can only come out of the horizontal. Measured on the
  // device with this cap removed and the sheet's own 128-dive line rendered: the capsule's
  // leading edge is at 281.0 pt and the line's ink ends at 291.3, so it runs 10 pt UNDER the
  // glass. It clears at one dive, which is why this arrives with the diver's hundredth and with
  // nobody's edit — or sooner, in Czech (§0.5: 20–30 % longer).
  //
  // **A relation, not a number, and the capsule's own geometry is what it is read from**: the
  // two glyph boxes, the hairline between them and the capsule's inner padding, summed here the
  // way Yoga sums them rather than restated as the 105 pt they currently make. So widening
  // §0.5's tap floor, or the capsule's padding, moves the requirement — and a hand-typed inset
  // in the sheet fails this the moment either moves, which is the whole reason the sheet derives
  // it. What this cannot see is how many glyphs the capsule holds (a prop, not a style); §3
  // expects a third, and DivesScreen.test.tsx counts the rendered ones against this same sum.
  it('stops the header text column short of the capsule that floats beside it', () => {
    for (const scheme of ['dark', 'light'] as const) {
      const sheet = makeStyles(scheme) as unknown as Record<string, Record<string, unknown>>;
      const capsuleWidth =
        (sheet.actionCapsulePlain?.paddingHorizontal as number) * 2 +
        (sheet.capsuleGlyph?.width as number) * 2 +
        (sheet.capsuleDivider?.width as number);
      const leadingEdge = (sheet.capsuleFloat?.right as number) + capsuleWidth;
      expect(leadingEdge).toBeGreaterThan(0);

      // Both lines of the header, because the cap is on the COLUMN. `divesSummary` is the line
      // that was rendering behind the glass; `divesTitle` is the one that would if a translation
      // ever made it long, and capping only the line that misbehaves today is how this screen
      // acquires a second answer to one question.
      const short = ['divesTitle', 'divesSummary'].filter((name) => {
        const inset = sheet[name]?.paddingRight;
        return typeof inset !== 'number' || inset < leadingEdge;
      });
      expect(short).toEqual([]);
      // One column, so one cap: two different values would be a visible step between two lines
      // that read as one block.
      expect(sheet.divesSummary?.paddingRight).toBe(sheet.divesTitle?.paddingRight);
      // The LEADING edge is untouched by any of it — still the app's one content column, which
      // is what the sweep further down reads off `paddingHorizontal`.
      expect(sheet.divesTitle?.paddingHorizontal).toBe(sheet.diveRow?.paddingHorizontal);

      // **And the height is not reserved any more.** M1l bought this same clearance out of
      // vertical space — `minHeight: CAPSULE_HEIGHT` on the title, so the line wrapped below the
      // capsule — and the cost, measured on the device either side of the change, was 14 pt of
      // extra gap between "Dives" and the line under it, which was the owner's actual complaint.
      // A `minHeight` reappearing here would pay for the clearance twice and undo the fix while
      // every other assertion above stayed green.
      expect(sheet.divesTitle?.minHeight).toBeUndefined();

      // The glass capsule is the same object on a device that has Liquid Glass, so neither the
      // height nor the padding this width is summed from may differ between the two materials.
      expect(sheet.actionCapsuleGlass?.height).toBe(sheet.actionCapsulePlain?.height);
      expect(sheet.actionCapsuleGlass?.paddingHorizontal).toBe(
        sheet.actionCapsulePlain?.paddingHorizontal,
      );
    }
  });
});

// **The sheet holds no depth colour, anywhere** (DESIGN.md §4.1: "`theme/depth.ts` is the only
// reader of the depth scale"). Swept over every style rather than asserted for the two that
// could plausibly want one, because the shape is general and the tempting version is specific:
// six `depthLegendBar1…6` keys would make the legend a one-liner and would put a second copy of
// the palette in a file that has no way to know a band from a depth. The same edit reaches for
// `depthValue` every time somebody notices it carries no colour.
//
// This is also the half `unexpectedGraphics` cannot see: that guard checks what a screen
// composes at a call site, and a hue baked into the sheet is by definition a style the sheet
// handed out.
describe('the depth scale and the stylesheet', () => {
  it('keeps every band colour out of the sheet, in both schemes', () => {
    for (const scheme of ['dark', 'light'] as const) {
      const palette: readonly string[] = [...depthScale.dark, ...depthScale.light];
      const painted = Object.entries(makeStyles(scheme) as unknown as Record<string, Record<string, unknown>>)
        .filter(([, style]) =>
          Object.values(style).some((value) => typeof value === 'string' && palette.includes(value)),
        )
        .map(([name]) => name);
      expect(painted).toEqual([]);
    }
  });

  // The two styles that are drawn in a band colour and must therefore carry none: the legend's
  // swatch and the dive row's depth. Each is completed at its call site out of `theme/depth.ts`,
  // and an absence is what makes that the only way to complete it.
  it('leaves the swatch and the depth value uncoloured, for the call site to finish', () => {
    for (const scheme of ['dark', 'light'] as const) {
      const styles = makeStyles(scheme) as unknown as Record<string, Record<string, unknown>>;
      expect(styles.depthLegendBar?.backgroundColor).toBeUndefined();
      expect(styles.depthValue?.color).toBeUndefined();
    }
  });
});

// **The mark is monochrome, and the sheet is where that is decided** (§0.1, M1h). §0.3 strokes
// the same shape in the depth gradient ON THE APP ICON; on screen that would be colour used as
// brand, on the one screen whose job is teaching that colour is only ever depth. The asset is
// single-colour before any tint (scripts/build-icons.mjs), and this is the other half: the ink
// it is tinted with is a theme token and not a band.
describe('the first-run mark', () => {
  it('is drawn in the theme ink, at half strength, in both themes', () => {
    for (const scheme of ['dark', 'light'] as const) {
      const mark = makeStyles(scheme).emptyStateMark as Record<string, unknown>;
      expect(mark.tintColor).toBe(themeFor(scheme).fg);
      // Half strength — the owner's drawing. Pinned as "quieter than the ink", not as 0.5
      // exactly, because the number is a design judgement and the rule is that the mark
      // recedes behind the legend it introduces.
      expect(typeof mark.opacity).toBe('number');
      expect(mark.opacity as number).toBeGreaterThan(0);
      expect(mark.opacity as number).toBeLessThan(1);
    }
  });

  // **The mark gets more air beneath it than the block's own rhythm gives** (M1l, the owner:
  // *"the icon/logo should have a bit higher bottom padding"*). Every seam in the first-run
  // block is `emptyStateContent`'s one `gap`; under a 120 pt graphic that read as the mark
  // being the first item of the list it heads rather than the thing the page opens with.
  //
  // **Two halves, and the second one is what a first draft of this test missed.** Deleting the
  // mark's `marginBottom` is the obvious way to lose this; raising the container's `gap` to 32
  // is the *plausible* way, and it passed the version of this test that only asked whether the
  // mark's seam was bigger than the rhythm — because that mutation grows both. It answers a
  // different request: the legend drifts from the caption that explains it and the label from
  // the mark it names, to fix one seam.
  //
  // So the block's rhythm is bounded as well as compared against. A band rather than the exact
  // 16, because the number is a spacing judgement and the RULE is that the block runs on a text
  // rhythm with the graphic's clearance as its one exception — 32 pt between two lines of
  // caption is not a rhythm, it is this property having been used to do the mark's job.
  it('gives the mark more clearance beneath it than the block gives its other seams', () => {
    for (const scheme of ['dark', 'light'] as const) {
      const sheet = makeStyles(scheme) as unknown as Record<string, Record<string, unknown>>;
      const gap = sheet.emptyStateContent?.gap;
      expect(typeof gap).toBe('number');
      const extra = sheet.emptyStateMark?.marginBottom ?? 0;
      expect(typeof extra).toBe('number');
      // The mark's seam is meaningfully the wider one, not wider by a point.
      expect((extra as number) + (gap as number)).toBeGreaterThan((gap as number) * 1.4);
      // ...and every other seam is still a seam between two lines of type.
      expect(gap as number).toBeLessThanOrEqual(20);
    }
  });

  // **The prose has a measure** (M1l, the owner: *"the text lines should not go for full
  // width"*). The first-run screen is the only place in Ponor that sets running prose, and both
  // of its blocks — §1's promise and the two-line reason under the legend — ran the whole
  // column.
  //
  // Three claims, and the middle one is the one a lazy fix passes: a `maxWidth` that exists,
  // that actually constrains on the phone the owner is looking at, and that is the SAME on both
  // blocks. `maxWidth: 9999` is a real number and a real property and constrains nothing;
  // measuring it against a known content width is what makes this a test rather than a
  // spelling check.
  it('holds both prose blocks to one measure narrower than the screen', () => {
    // An iPhone 17 Pro is 402 pt wide, and the first-run block sits in the app's content
    // column on both sides — so this is the width a line would take with no measure at all.
    const sheet = makeStyles('light') as unknown as Record<string, Record<string, unknown>>;
    const column = sheet.diveRow?.paddingHorizontal as number;
    const fullWidth = 402 - 2 * column;

    for (const scheme of ['dark', 'light'] as const) {
      const themed = makeStyles(scheme) as unknown as Record<string, Record<string, unknown>>;
      const measure = themed.emptyStateText?.maxWidth;
      expect(typeof measure).toBe('number');
      expect(measure as number).toBeLessThan(fullWidth);
      // Not so narrow that the block becomes a ribbon: the request was to stop the line
      // running edge to edge, not to break it every few words.
      expect(measure as number).toBeGreaterThan(fullWidth / 2);
      // One measure, not two. The reason lines sit directly under the paragraph, so two
      // different right edges would be the four-point step this screen has already paid for
      // once, on the other side.
      expect(themed.emptyStateReason?.maxWidth).toBe(measure);
    }
  });

  it('says NOTHING LOGGED YET in the same cluster-label treatment the other two screens use', () => {
    for (const scheme of ['dark', 'light'] as const) {
      const styles = makeStyles(scheme) as unknown as Record<string, Record<string, unknown>>;
      const label = styles.emptyStateLabel ?? {};
      const detail = styles.detailClusterTitle ?? {};
      // §0.6 introduced the shared definition because *Conditions* and *Gas & cylinders* carried
      // two treatments for one thing. A third call site retyping 10.5/uppercase/+0.14 em is the
      // same defect with a third spelling, so this compares the treatment rather than the
      // numbers — the detail screen's own margin is the only thing that may differ.
      for (const key of ['fontFamily', 'fontSize', 'color', 'textTransform', 'letterSpacing']) {
        expect(label[key]).toBe(detail[key]);
      }
    }
  });
});

// **The first-run block hangs off one edge** (M1h, the owner's drawing, settled against the
// build). The first version centred it — mark, cluster label, paragraph, legend and both reason
// lines — and that was the one visible departure from the design: every other screen in Ponor
// hangs its content off a single column, so a centred block is the one place the eye has to find
// a new starting point.
//
// Swept over the whole first-run block rather than asserted for the container, because the way
// this breaks is a MIXTURE and not a reversal: somebody adds a caption, reaches for
// `textAlign: 'center'` because a first-run screen "usually is", and the screen ends up with two
// left edges. Nothing about the rendering looks broken; it just stops being one composition.
describe('the first-run block alignment', () => {
  // Every style this screen draws text with. Listed rather than derived from a prefix, because
  // the legend's own two are not named `emptyState*` and are exactly the ones a sweep by name
  // would miss — the same reason `unexpectedGraphics` names its exemptions instead of matching
  // them.
  const FIRST_RUN_TEXT = ['emptyStateLabel', 'emptyStateText', 'emptyStateReason', 'depthLegendLabel'];

  it('starts every line of it at the same edge, in both schemes', () => {
    for (const scheme of ['dark', 'light'] as const) {
      const sheet = makeStyles(scheme) as unknown as Record<string, Record<string, unknown>>;
      const container = sheet.emptyStateContent ?? {};
      expect(container.alignItems).toBe('flex-start');
      // The sweep is worth nothing if it sweeps nothing — a renamed style would otherwise leave
      // this passing over an empty list.
      const found = FIRST_RUN_TEXT.filter((name) => sheet[name] !== undefined);
      expect(found).toEqual(FIRST_RUN_TEXT);
      const centred = found.filter((name) => sheet[name]?.textAlign === 'center');
      expect(centred).toEqual([]);
    }
  });

  // **The legend has to claim the width the container stopped handing out**, and this is one
  // relation rather than two facts. While the block was centred, a legend with no `alignSelf`
  // was at least centred at its content width; under `flex-start` its six `flex: 1` columns have
  // nothing to divide and the whole scale collapses to the width of its six labels. So the two
  // properties are asserted together: change the container's alignment without the legend's and
  // this fails, which is the point at which somebody would otherwise ship a squashed scale.
  it('still lets the legend span that column, which a sized child would not', () => {
    for (const scheme of ['dark', 'light'] as const) {
      const sheet = makeStyles(scheme) as unknown as Record<string, Record<string, unknown>>;
      expect(sheet.emptyStateContent?.alignItems).toBe('flex-start');
      expect(sheet.depthLegend?.alignSelf).toBe('stretch');
    }
  });

  // **And it is the SAME edge as the title above it.** `emptyStateWrap` carried
  // `paddingHorizontal: 20` from M0, when the whole screen was a sentence and a button with
  // nothing over them to line up with; the title and the summary sit at 16, so the first-run
  // block hung four points inboard of the heading it belongs to — the mark's ink at 20.00 pt
  // against "0 dives" at ≈16.7, measured on the device. A centred block has no left edge to
  // disagree with, which is why left-aligning is what exposed it.
  //
  // Written as a RELATION, because the rule is "one column on this screen" and not "16": move
  // the Dives title's inset and this requires the block to follow rather than quietly
  // reintroducing the step at a new width.
  it('shares the Dives title own column, so the screen has one left edge', () => {
    for (const scheme of ['dark', 'light'] as const) {
      const sheet = makeStyles(scheme) as unknown as Record<string, Record<string, unknown>>;
      const column = sheet.divesTitle?.paddingHorizontal;
      expect(typeof column).toBe('number');
      expect(sheet.divesSummary?.paddingHorizontal).toBe(column);
      expect(sheet.emptyStateWrap?.paddingHorizontal).toBe(column);
    }
  });
});

// **One content column, across every screen** (M1l, the owner: *"I think there is no reason to
// have them different"*).
//
// The app had two: the Dives list, its title and the dive detail's hero at 16, and the form,
// Settings and the detail's own clusters at 20 through a constant called `FORM_ROW_INSET`. The
// owner found it by putting the Dives title beside Settings'; M1d had already found the same
// 4 pt step inside one screen, between the detail's back control and the hero title under it,
// and fixed that one control alone.
//
// **This is the assertion the whole suite was missing.** Moving every one of these from 20 to
// 16 — the change this test exists for — left 1654 tests green, because a 4 pt inset is a
// layout fact and Jest has no layout: nothing rendered, nothing measured, nothing compared. A
// sheet-level relation is the only place it can be caught, which is the same trade
// `screenBottomInset`'s own tests make about a tab bar no unit test can see.
//
// **Written as a relation to the list's own row, not against the number 16.** The rule is "one
// column", so moving `diveRow` moves all of them; retyping the number here would let two of
// these drift to a new shared value while this test agreed with a copy of the old one.
describe('the app content column', () => {
  // **Every style in the sheet that pads horizontally and is NOT this rule**, so the sweep
  // below can be over the sheet itself rather than over a list of names.
  //
  // That direction matters, and a hand-listed set of column members is what it replaces:
  // dropping a name from such a list shortens the expectation as well as the sweep, so the
  // list can quietly stop covering a screen while staying green — this project's most-repeated
  // defect, and a mutation deleting one name from it passed. Swept from the sheet, a new style
  // at some other inset fails until somebody puts it here on purpose, which is the deliberate
  // act the test exists to force. `unexpectedGraphics` is the same shape: sweep everything,
  // name the exemptions.
  //
  // Each of these is a distance INSIDE an object rather than where a screen's content begins —
  // a button's own label padding, a pill's, a glyph capsule's, a notice's inner padding (its
  // OUTER margin is the column, asserted below), a centred message's breathing room, the search
  // screen's bottom dock.
  const NOT_THE_COLUMN = [
    // Inside the reader's own review: the ink behind *Your review* in the dark theme (#43).
    'reviewOwnLabelInked',
    // The two rails (#143, #56): a column beside the page, not the page's. Their distances are inside
    // the rail's own width; a narrow rail's are what centres a 48 square in 72.
    'rail',
    'railNarrow',
    'railBrand',
    'railBrandNarrow',
    'railHead',
    'railRow',
    'railRowNarrow',
    'railNewDiveNarrow',
    // The admin area's own chrome (#56, web only): its distances are inside its panes and a gate's
    // centred sentence.
    'adminPill',
    'adminGate',
    'adminLineBox',
    'adminListHead',
    'adminChip',
    'adminRow',
    'adminPaneBody',
    'adminTextAction',
    // The place editor's overlays on a map (#56): a button and a readout inset 12 from the map's corner.
    'adminEditorMove',
    'adminReadout',
    'action',
    'centerFill',
    'searchDock',
    'searchCapsuleGlass',
    'searchCapsulePlain',
    'actionCapsuleGlass',
    'actionCapsulePlain',
    'reorderArrows',
    'dayStripAction',
    'dayStripActionPill',
    'detailDeleteError',
    // The sent line's own air inside its hairline block (#54); its outer edge is the column's margin.
    'suggestionSent',
    // The card in the New account form's place (#14): its words' distance from its own edge, the field
    // card's. The card itself stands on the column, in `accountBody`.
    'noNewAccounts',
    // The dive detail's chrome and cards since issue #3: *Edit*'s air inside its own 48 box, a
    // card's inner padding (its outer margin is the column, asserted below), and the
    // record-actions sheet, which stands 8 in from the screen edge and pads its header 12 in.
    'detailAction',
    'detailMapCard',
    'profileCard',
    'recordSheet',
    'recordSheetHeader',
    'pictureSheetNote',
    'recordSheetAction',
    // Issue #46's explanation sheet: the same sheet, padded 12 in from its own edge like the
    // record-actions header, its working card 14 in from the card's edge.
    'infoHead',
    'infoLead',
    'infoPart',
    'infoSteps',
    'infoCard',
    'infoNote',
    'formChip',
    // The Stats tab's year chip (#4): the label's air inside the pill, inside its 48 dp box.
    'statsChipPill',
    // A tile is the same control drawn as a tile (issue #6): its padding is inside the tile.
    'formTile',
    // ...and the empty slot of a short tile row, which carries the tile's padding to keep its width.
    'formTileSpacer',
    'formSaveError',
    'reorderNotice',
    'settingsNotice',
    'certificationNotice',
    // The *Add profile* page's other-day notice (#25): a card, so its padding is inside it; its
    // outer edge is the column, asserted with the other notices below.
    'profileNotice',
    // The same page's setting pill (`valuePill`, the padding inside the pill around its words) and
    // a card of its pairing sheet, which stands inside the record sheet's 8 like that sheet's own.
    'valuePill',
    'pairingOption',
    // A map mark's own pills: the padding inside the count pill and inside a name beside a mark,
    // at map scale (issue #84). Nothing about them is where a screen's content begins — they are
    // not on a screen's column at all, they are on Apple's cartography.
    'mapCount',
    'mapLabel',
    // The hint floating over a picker's map (issue #30): the padding inside its pill, on the map.
    'pickerMapHint',
    // The Map's pills that leave the screen — a focused map's *Directions* under the summary line
    // (issue #21), and *Site page* and *+ Log a dive* inside an open sheet: the 48 dp target around
    // each and the pill's own label padding. All of them are distances INSIDE a control —
    // `mapDirectionsRow` is the one that says where the row begins, and that is in the column and
    // asserted below.
    'mapPillBox',
    'mapPill',
    // The sheet's own row of them: 4 short of the column, which is the 4 between a pill and the edge
    // of its 48 dp box, so the pill stands on it.
    'mapSheetActions',
    // *+ Add cylinder* (#44): the pill's own label padding, inside the 48 dp target around it.
    'formAddCylinderPill',
    // The focused field's card (2026-11-14): its padding is a distance inside the card, and its
    // negative margin exactly undoes it, so what the card holds sits on the column. That
    // cancellation is asserted on its own below rather than taken on trust here.
    'formFieldCard',
    // The outlined pill as *+ Add a name* on the *New dive site* page (issue #31; the site picker's
    // *Near me* drew it from #19 until #161): the label's air inside the pill. Its row,
    // `newPlaceAddNames`, is on the column.
    'newPlaceAddNamePill',
    // ...and as the GPS altitude offer under *Altitude* (issue #31, round 4); its row,
    // `newPlaceAltitudeOffers`, is on the column.
    'newPlaceAltitudeOfferPill',
    // ...and as the dive form's *+ Other features* (#63), inside the set's own field, which is on
    // the column.
    'formFeaturesMorePill',
    // ...and as *+ Add your gear* (#58), inside the *My gear* field, which is on the column.
    'formGearAddFirstPill',
    // ...and the shared act pill (#5, `OutlinePill`): the same pill's 14 pt is inside it, not a column.
    'outlinePillShape',
    // The *New dive site* page's position card (issue #19): `detailMapCard`'s own frame, whose
    // padding is a distance inside the card and whose margin is the column.
    'newPlacePositionCard',
    'newPlacePositionRow',
    // Issue #24. The outlined button — the label's air inside the box, exactly as `action`'s —
    // under its shared name, inside the offer card, and as *Remove it from this phone*.
    'secondaryAction',
    'accountOfferButton',
    'placeStateCardButton',
    'accountRemoveKept',
    // ...and as *Use the public version* (#55), inside the own-version line, which is on the column.
    'ownVersionUse',
    // The account screen's field card holds its rows on its own inner inset (14): a grouped row
    // takes the card's inset rather than the screen's, and draws none of its own. The card itself
    // sits on the column through `accountBody`, which is asserted with the column below.
    'formFieldGrouped',
    'formFieldCardGrouped',
    'accountReadRow',
    // A refusal under a grouped row, on the same inner inset (review of PR #52).
    'formFieldErrorGrouped',
    // What is said under that card, on the card's own text edge rather than the screen's.
    'accountCaption',
    // *Privacy*'s line under it (#15), on the same edge.
    'accountPrivacy',
    // *Forgot password?*'s quiet pill — the label's air inside the pill.
    'accountForgotPill',
    // The Sites directory's *Region* pill (#93): the label's air inside the pill. Its row,
    // `regionFilterRow`, is on the column.
    'regionPill',
  ];

  // The surfaces this is about, named so the test says which screens it is claiming — the
  // Dives list, the first-run screen, the dive detail, the form, Settings and the certification
  // editor. This half catches a rename or a deletion; the sweep above catches a drift, and
  // catches it whether or not anyone remembered to add the style here.
  const COLUMN = [
    'divesTitle',
    'divesSummary',
    'tripHeader',
    'diveRow',
    'dayStrip',
    'emptyStateWrap',
    'detailHero',
    'detailBack',
    // The detail's content has no padding of its own since issue #3 — every row runs its hairline
    // to the screen's edges and holds the column with its own padding, as a dive row does.
    'detailRow',
    'detailClusterHeader',
    'detailTankTitle',
    'detailNotes',
    'formHeadingRow',
    'formCarriedNote',
    'formField',
    'formGroupHeader',
    'formFieldError',
    'formBack',
    'formFooter',
    'certificationHeading',
    'settingsHeading',
    'settingsCaption',
    'settingsSectionTitle',
    'settingsCertificationEmpty',
    // The Map tab (M2n): its title and the layer line under it, and the three blocks of the
    // sheet a tapped site opens. The sheet is a panel over the map rather than a screen, and it
    // still hangs off the app's one column — a site's name starting 4 pt inboard of the dive
    // rows listed beneath it is exactly the step M1l found between Dives and Settings.
    'mapTitle',
    'mapSummary',
    'mapSheetHeader',
    'mapSheetSummary',
    'mapSheetFacts',
    // A focused map's *Directions* and the catalogue's four screens. A control under the summary line
    // hangs off the same column that line does, and a catalogue row's page and its directory are
    // ordinary row screens — Settings' shape, Settings' column.
    'mapDirectionsRow',
    // The search page's headings (#165), its two lists (#160) and the sentence under either.
    'searchGroupTitle',
    'searchBrowseRow',
    'searchNote',
    'centerHeading',
    'centerSummary',
    'centerSectionTitle',
    'centerEmpty',
    'centersHeading',
    'centerRow',
    'siteHeading',
    'siteSummary',
    'siteSectionTitle',
    'siteEmpty',
    'sitesHeading',
    'siteRow',
    'siteFactsNote',
    // The site and centre picker (issue #19): a pushed page of rows over the dive form, on the
    // form's own column — its way out, its title, its notes, its group headers and its
    // rows (its pill row went with #161, and the *Selected* line became a card in the search's margins, #156).
    'pickerBack',
    'pickerHeading',
    'pickerNote',
    'pickerGroupTitle',
    'pickerRow',
    'pickerActionRowShort',
    // The *New dive site / New dive centre* page it pushes: its way out, its header, the
    // failed-write note and the row the altitude offer stands in. Its rows are the form's own,
    // asserted above. (Its *POSITION* label went with *Use current position*, #162.)
    'newPlaceBack',
    'newPlaceHeader',
    'newPlaceNote',
    'newPlaceAltitudeOffers',
    // The account screen (issue #24): its head and everything under it, on the form's column.
    'accountHead',
    'accountBody',
    // The Sites directory's region filter row and the Regions page's rows (#93).
    'regionFilterRow',
    'regionRow',
    // The line under a field that is the diver's own, on a place's page (#55).
    'ownVersionLine',
  ];

  // A focused field draws its card 8 in from the screen edge, and what the card holds — the label
  // and the value — must not move by a point when it does: the card's padding has to cancel its
  // margin exactly, or focusing a field would shift the row under the finger that just touched it.
  it('keeps what a focused field’s card holds on the column', () => {
    for (const scheme of ['dark', 'light'] as const) {
      const card = makeStyles(scheme).formFieldCard;
      expect(typeof card.paddingHorizontal).toBe('number');
      expect(card.marginHorizontal).toBe(-(card.paddingHorizontal as number));
    }
  });

  it('starts every screen content at the same edge, in both schemes', () => {
    for (const scheme of ['dark', 'light'] as const) {
      const sheet = makeStyles(scheme) as unknown as Record<string, Record<string, unknown>>;
      const column = sheet.diveRow?.paddingHorizontal;
      expect(typeof column).toBe('number');

      // The named surfaces still exist and are in it. A renamed or deleted style shows up here
      // rather than silently leaving the set.
      const found = COLUMN.filter((name) => sheet[name] !== undefined);
      expect(found).toEqual(COLUMN);
      expect(COLUMN.filter((name) => sheet[name]?.paddingHorizontal !== column)).toEqual([]);

      // ...and nothing else in the whole sheet pads horizontally to some other number without
      // being named as an inside-an-object distance. This is the half that does not depend on
      // the list above being complete.
      const strays = Object.entries(sheet)
        .filter(([name, style]) => !NOT_THE_COLUMN.includes(name) && style?.paddingHorizontal !== undefined)
        .filter(([, style]) => style.paddingHorizontal !== column)
        .map(([name]) => name);
      expect(strays).toEqual([]);
    }
  });

  // A notice banner is a card, so its INNER padding is its own; what has to sit in the column
  // is its outer edge, or a failed-read banner hangs four points inboard of the rows it is
  // reporting on. `detailDeleteError` joined them in issue #3, when the detail's content stopped
  // padding itself and every child began to carry the column.
  it('lands a notice banner outer edge on that column too', () => {
    for (const scheme of ['dark', 'light'] as const) {
      const sheet = makeStyles(scheme) as unknown as Record<string, Record<string, unknown>>;
      const column = sheet.diveRow?.paddingHorizontal;
      for (const name of ['reorderNotice', 'settingsNotice', 'syncNotice', 'syncNoticeWithAct', 'downloadNotice', 'formSaveError', 'certificationNotice', 'detailDeleteError', 'profileNotice', 'accountSignOutNotice']) {
        expect([name, sheet[name]?.marginHorizontal]).toEqual([name, column]);
      }
    }
  });

  // **The hint over a picker's map stops at the column** (#30). Its pill sizes to its words, and
  // the Czech hint wraps on a phone: positioned on its own, the pill then grew to both screen
  // edges. So a row standing on the column on both sides is what is positioned, it centres the
  // pill, and a wrapped hint centres its lines inside it.
  it('stands the picker map hint on the column and centres a wrapped hint', () => {
    for (const scheme of ['dark', 'light'] as const) {
      const sheet = makeStyles(scheme) as unknown as Record<string, Record<string, unknown>>;
      const column = sheet.diveRow?.paddingHorizontal;
      expect(sheet.pickerMapHintRow).toMatchObject({ position: 'absolute', left: column, right: column, alignItems: 'center' });
      expect(sheet.pickerMapHint?.position).toBeUndefined();
      expect(sheet.pickerMapHintText?.textAlign).toBe('center');
    }
  });

  // **Which styles override that column's own trailing edge, named** (M1m). `paddingHorizontal`
  // sets both edges, and an edge-specific `paddingRight` beside it wins on the right — which is
  // how the Dives header stops short of the floating capsule while its left edge stays in the
  // column. The sweep above reads only `paddingHorizontal`, so it would stay green over a style
  // whose real right edge is anywhere at all; this is the half that says only the header's own
  // lines are allowed to be doing that, and which they are.
  //
  // **`divesPending` joined them in M2h** (§7.5's quiet indicator) and had to: the cap is on the
  // header's COLUMN rather than on one line of it, so a pending count that kept the plain column
  // would run under the floating capsule exactly as the summary did before M1m fixed it. A new
  // line in this block that is NOT here is the same defect; a line here that is not in the
  // header is a style borrowing the capsule's clearance for no reason.
  //
  // **The Map tab's two header lines joined them in M2n**, and they carry a DIFFERENT reserve
  // rather than the same one: that capsule holds three glyphs since #160 against this one's two, so
  // `MAP_HEADER_TRAILING_INSET` is wider than `DIVES_HEADER_TRAILING_INSET` by one glyph box and one
  // hairline. Both are derived from `actionCapsuleWidth`; neither is
  // typed. **`mapHeaderFocused` (#160)** is both of them on a map pointed at one place, which has no
  // magnifier. The test below asserts the membership; the two `it`s after it assert that each set
  // clears its own capsule.
  //
  // **`diveMissingTag` (#40) is on the list for a different reason**: it is a small chip inside a
  // row, not a line of the column, and its 8 / 10 padding is deliberately lopsided (the pencil
  // sits closer to the edge than the words' end), which a plain `paddingHorizontal` cannot say.
  // It overrides no column's edge — it is not one — so it is named here rather than excused.
  //
  // **`statsChipYearsContent` (#4) is named for the same kind of reason**: it is the inside of
  // the Stats tab's sideways scroll of years, whose leading edge sits 8 after the pinned *All
  // time* chip, so its content needs only a trailing pad — the column's own inset, so the oldest
  // year rests on the column's edge when scrolled to the end. It overrides no column either.
  //
  // **`pillRowRingRoom` (#153) pads a row that has nothing at its end**: the width the turning ring
  // will add to one of its pills, so the row breaks in the same place before a press and after it.
  //
  // **`pickerSelected` (#156) is a card inside the column**, 14 before its words and 10 after its
  // pill, whose own rounded end needs less air than a line of text: `diveMissingTag`'s case again.
  it('lets only the two screens with a floating capsule override that column trailing edge', () => {
    for (const scheme of ['dark', 'light'] as const) {
      const sheet = makeStyles(scheme) as unknown as Record<string, Record<string, unknown>>;
      const overriding = Object.entries(sheet)
        .filter(([, style]) => style?.paddingRight !== undefined || style?.paddingEnd !== undefined)
        .map(([name]) => name)
        .sort();
      expect(overriding).toEqual([
        'diveMissingTag',
        'divesPending',
        'divesSummary',
        'divesTitle',
        'mapHeaderFocused',
        'mapSummary',
        'mapTitle',
        'pickerSelected',
        'pillRowRingRoom',
        'statsChipYearsContent',
      ]);
    }
  });

  // **The Map tab's own cap, read the same way and against its own capsule** (M2n).
  //
  // Written as a relation for the reason the Dives one is, and as a test of its own because each
  // capsule counts its own glyphs: three here since #160, two on Dives. A sheet that gave one header
  // the other's reserve put a line under the glass or left a column of empty header. Neither can
  // happen while both are derived, and this is what fails if either stops being.
  it('stops the map header text column short of its own capsule, glyph for glyph', () => {
    for (const scheme of ['dark', 'light'] as const) {
      const sheet = makeStyles(scheme) as unknown as Record<string, Record<string, unknown>>;
      // **Three glyphs since #160** — the magnifier, *Show where I am* and the filter button; two under
      // #159, the filter alone under #113, three under M3e (a switch per kind), two under M3c, one under
      // M2n's toggle. The count moves here each time because a hand-typed reserve is the defect this
      // pairing exists to catch.
      const capsuleOf = (glyphs: number) =>
        (sheet.actionCapsulePlain?.paddingHorizontal as number) * 2 +
        (sheet.capsuleGlyph?.width as number) * glyphs +
        (sheet.capsuleDivider?.width as number) * (glyphs - 1);
      const leadingEdge = (sheet.capsuleFloat?.right as number) + capsuleOf(3);
      expect(leadingEdge).toBeGreaterThan(0);

      const short = ['mapTitle', 'mapSummary'].filter((name) => {
        const inset = sheet[name]?.paddingRight;
        return typeof inset !== 'number' || inset < leadingEdge;
      });
      expect(short).toEqual([]);
      // One column, so one cap across both lines of the block.
      expect(sheet.mapSummary?.paddingRight).toBe(sheet.mapTitle?.paddingRight);
      // ...and a map pointed at one place has the Dives header's own, two glyphs each. Asserted as a
      // relation rather than a number, so the day either capsule changes only the one that changed
      // has to move.
      expect(sheet.mapHeaderFocused?.paddingRight).toBe(sheet.divesTitle?.paddingRight);
      // The LEADING edge is untouched, exactly as on the Dives header.
      expect(sheet.mapTitle?.paddingHorizontal).toBe(sheet.diveRow?.paddingHorizontal);
    }
  });

  // The capsule floats at the column's TRAILING edge, so its `right` is the same rule read from
  // the other side — and it is the one member of the set that is not a `paddingHorizontal`,
  // which is precisely why the sweep above cannot see it.
  it('lands the floating capsule on the same column, from the trailing side', () => {
    for (const scheme of ['dark', 'light'] as const) {
      const sheet = makeStyles(scheme) as unknown as Record<string, Record<string, unknown>>;
      expect(sheet.capsuleFloat?.right).toBe(sheet.diveRow?.paddingHorizontal);
    }
  });

  // **The dive detail's content carries no column of its own** (issue #3). It used to pad both
  // ways — and was once one `padding: 20` doing both jobs — and the canvas runs every row's
  // hairline to the screen's edges, so the column moved onto the children. A padded content
  // column would cut every hairline 16 short without moving a word, which Jest cannot see; this
  // is the one place that can.
  it('lets the dive detail rows run their hairlines to the screen edges', () => {
    for (const scheme of ['dark', 'light'] as const) {
      const sheet = makeStyles(scheme) as unknown as Record<string, Record<string, unknown>>;
      const content = sheet.detailContent ?? {};
      expect(content.padding).toBeUndefined();
      expect(content.paddingHorizontal).toBeUndefined();
      expect(sheet.detailRow?.paddingHorizontal).toBe(sheet.diveRow?.paddingHorizontal);
    }
  });
});

// **The pair this sheet's own comment calls load-bearing, defended** (M1h; the second half
// re-aimed in M1k). `emptyStateContent` carries `flexGrow: 1` and `justifyContent: 'center'`
// and the comment beside them explains what each does: short content is centred in the space
// above the button (it was pushed down against it until the owner asked for the block to move
// up); tall content makes the container taller than its frame, which leaves `justifyContent`
// no free space and lays the block out from the TOP, so nothing overflows off the top edge
// unreachable — which is true of `center` exactly as it was of `flex-end`, because the
// container grows to its content rather than clipping it. Deleting both left 86 tests green.
//
// A comment asserting a guarantee that nothing defends is this project's signature defect, and
// neither half can be checked by rendering: Jest has no layout, and the failure only appears on a
// screen short enough to overflow. So they are pinned as the properties they are, with the reason
// each exists written where it can be read — which is the same trade `screenBottomInset`'s own
// tests make about a tab bar no unit test can see.
describe('the first-run block scroll', () => {
  it('keeps both halves of the pair that positions it', () => {
    for (const scheme of ['dark', 'light'] as const) {
      const content = makeStyles(scheme).emptyStateContent as Record<string, unknown>;
      // Without this the container is only as tall as its content, `justifyContent` has no
      // space to distribute even on a tall screen, and the block floats at the top of the
      // scroll with the button far below it.
      expect(content.flexGrow).toBe(1);
      // Without this the block sits at the top of a full-height container, hard under "0
      // dives", with every point of the screen's slack in one hole above the button. The
      // owner's call is that the slack is split, not spent at one end — it was all at the top
      // before M1k and would be all at the bottom without this.
      expect(content.justifyContent).toBe('center');
    }
  });

  // The scroll has to take the slack for either of those to mean anything: a `ScrollView` with
  // no `flex` is sized by its content, so the container would never be shorter than the frame
  // and the pair above would never fire.
  it('gives the scroll the slack, so the content container has a frame to fill', () => {
    for (const scheme of ['dark', 'light'] as const) {
      expect((makeStyles(scheme).emptyStateScroll as Record<string, unknown>).flex).toBe(1);
    }
  });
});

// The three properties a first-run screen can lose without any test noticing, because each
// degrades to something that still renders: an invisible mark, an invisible scale, and a caption
// in the wrong face. All three survived mutation before this block existed.
describe('the first-run block stays legible', () => {
  it('draws the mark quietly but visibly, in both themes', () => {
    for (const scheme of ['dark', 'light'] as const) {
      const opacity = (makeStyles(scheme).emptyStateMark as Record<string, unknown>).opacity;
      expect(typeof opacity).toBe('number');
      // A band, not a value, because the number is a design judgement and the RULE is that the
      // mark is present and recedes. `> 0 && < 1` was the first version of this and `0.02`
      // passed it — a mark nobody can see, on the screen a diver meets first.
      expect(opacity as number).toBeGreaterThanOrEqual(0.35);
      expect(opacity as number).toBeLessThanOrEqual(0.7);
    }
  });

  it('draws the legend swatches as bands rather than hairlines', () => {
    for (const scheme of ['dark', 'light'] as const) {
      const bar = makeStyles(scheme).depthLegendBar as Record<string, unknown>;
      // `height: 0` renders a legend of six invisible bars under six labels — on the screen
      // whose entire purpose is showing the scale — and every colour assertion in
      // `DepthLegend.test.tsx` stays green, because the styles are all still correct.
      expect(typeof bar.height).toBe('number');
      expect(bar.height as number).toBeGreaterThanOrEqual(4);
      // The radius is what makes it a swatch rather than a rule, and it cannot exceed the half
      // height without the pill becoming a lozenge of a different height than stated.
      expect(bar.borderRadius).toBe((bar.height as number) / 2);
    }
  });

  it('sets the caption in the face §0.2 reserves for figures', () => {
    for (const scheme of ['dark', 'light'] as const) {
      const sheet = makeStyles(scheme) as unknown as Record<string, Record<string, unknown>>;
      // "red fades out by 6 m, blue carries past 40 m" is a reading, not a sentence about the
      // app, and it sits directly under a row of mono figures it has to agree with. Archivo
      // here renders perfectly and quietly breaks that pairing.
      expect(sheet.emptyStateReason?.fontFamily).toBe(fonts.mono);
      expect(sheet.depthLegendLabel?.fontFamily).toBe(fonts.mono);
    }
  });
});

/**
 * **The account screen borrows and invents nothing** (M2e). §0.6's whole origin is "a screen
 * that was built to spec and then styled by default into a different language", and a sign-in
 * screen is where that happens by reflex. Asserted by IDENTITY against the definitions the
 * other screens already use — a look-alike copy would satisfy any property-by-property check
 * and is exactly what `noticeBanner`, `backControl` and the old muted delete label (gone with
 * #5's pills) were each written after finding.
 */
describe('the account screen', () => {
  it.each(['dark', 'light'] as const)('takes the app’s existing definitions rather than copies of them (%s)', (scheme) => {
    const styles = makeStyles(scheme);

    // The sentence under a row, shared with Settings — one definition, two names.
    expect(styles.accountCaptionText).toBe(styles.settingsCaptionText);
    // The notice, shared with the certification editor's own failed save.
    expect(styles.accountNotice).toBe(styles.certificationNotice);
    expect(styles.accountNoticeText).toBe(styles.certificationNoticeText);
    // *Forgot password?* is §0.6's quiet pill — the day strip's *Reorder* — not a look-alike.
    expect(styles.accountForgotPill).toBe(styles.dayStripActionPill);
    expect(styles.accountForgotLabel).toBe(styles.dayStripActionLabel);
    // Issue #24: every second button is the ONE outlined definition — the mode switch and *Back
    // to sign in* wear it as it is, *Remove it from this phone* adds only the air above it.
    expect(styles.accountRemoveKept).toMatchObject(styles.secondaryAction as object);
    // #163: a failed sign-out on *Account & data* is the same notice, with the air above it the
    // account screen's scroll used to give it.
    expect(styles.accountSignOutNotice).toMatchObject(styles.accountNotice as object);
  });

  /**
   * The two kinds of row that are not settings — a card's name and a hub row's name (§3's
   * account & sync, before #163) — wear one ink, and it is not the ink a label wears: §0.1 rules out a hue, so ink against muted
   * ink tells them apart, and since #5 each row's › says it too.
   */
  it.each(['dark', 'light'] as const)('marks a destination with ink, from one definition (%s)', (scheme) => {
    const styles = makeStyles(scheme);
    const theme = themeFor(scheme);

    expect(styles.settingsAccountLabel).toBe(styles.settingsCertificationName);
    expect((styles.settingsAccountLabel as Record<string, unknown>).color).toBe(theme.fg);
    // The contrast is the rule: a row taking the label's own muted ink would be
    // indistinguishable from `Units` with its value missing.
    expect((styles.formFieldLabel as Record<string, unknown>).color).toBe(theme.fgMuted);
  });
});

/**
 * M3m's second wave, and the rule it replaces was written twice before it was written once.
 *
 * `SearchScreen`'s dock and `DiveFormScreen`'s save footer are the same object — a control
 * anchored to the bottom of the screen that a `KeyboardAvoidingView` lifts — and both composed
 * `insets.bottom + <gap>` inline. That is right with the keyboard down and wrong with it up:
 * the inset exists to clear a home indicator, and while the keyboard is up the keyboard is
 * covering the indicator, so the control floats a whole inset above where it belongs. On an
 * island phone that is 34 pt of nothing between a button and the keys under it.
 */
describe('the New dive site page', () => {
  // Issue #31: the canvas draws *+ Add a name* as the same 36 pill as the picker's *Near me*, which
  // went with #161; the pill is the shared act pill's (`OutlinePill`, #5) — its box and its label the
  // very same definitions, and its shape the same but for the row `OutlinePill` lays its ring in.
  it.each(['dark', 'light'] as const)('draws + Add a name as the shared outlined pill, not a copy of it (%s)', (scheme) => {
    const styles = makeStyles(scheme);
    expect(styles.newPlaceAddName).toBe(styles.outlinePillBoxed);
    expect(styles.outlinePillShape).toEqual({ ...styles.newPlaceAddNamePill, flexDirection: 'row' });
    expect(styles.newPlaceAddNameLabel).toBe(styles.outlinePillLabelBoxed);
  });

  // Issue #31, round 4: the GPS altitude offer is the same quiet pill again, right-aligned under
  // the *Altitude* row as the canvas draws it.
  it.each(['dark', 'light'] as const)('draws the altitude offer as the same pill, at the row’s end (%s)', (scheme) => {
    const styles = makeStyles(scheme);
    expect(styles.newPlaceAltitudeOffer).toBe(styles.newPlaceAddName);
    expect(styles.newPlaceAltitudeOfferPill).toBe(styles.newPlaceAddNamePill);
    expect(styles.newPlaceAltitudeOfferLabel).toBe(styles.newPlaceAddNameLabel);
    expect(styles.newPlaceAltitudeOffers).toMatchObject({ flexDirection: 'row', justifyContent: 'flex-end' });
  });
});

// #63: *+ Other features* under the dive form's *On this dive* set is the same pill again.
describe('the dive form’s On this dive set', () => {
  it.each(['dark', 'light'] as const)('draws + Other features as + Add a name’s pill (%s)', (scheme) => {
    const styles = makeStyles(scheme);
    expect(styles.formFeaturesMore).toMatchObject(styles.newPlaceAddName);
    expect(styles.formFeaturesMorePill).toBe(styles.newPlaceAddNamePill);
    expect(styles.formFeaturesMoreLabel).toBe(styles.newPlaceAddNameLabel);
  });
});

// Issue #31, round 4 (the owner's pick C): the note under a site's *The site* cluster naming the rows
// that picking the site fills in — the canvas draws it in muted mono, a note about the rows rather than a
// sentence of the page.
describe('a site page’s note', () => {
  it.each(['dark', 'light'] as const)('is muted mono at the canvas’s 11.5 (%s)', (scheme) => {
    const styles = makeStyles(scheme);
    expect(styles.siteFactsNoteText).toMatchObject({
      fontFamily: fonts.mono,
      fontSize: 11.5,
      color: themeFor(scheme).fgMuted,
    });
  });
});

describe('liftedBottomInset', () => {
  it('spends the device inset only while the keyboard is not covering it', () => {
    // Keyboard down on an island phone: the indicator is real and has to be cleared, and the
    // control's own gap sits on top of it. This is what both call sites already computed.
    expect(liftedBottomInset(34, 24, false)).toBe(58);
    // Keyboard up: the keys are drawn over the indicator, so clearing it is 34 pt spent on
    // something nothing can reach. Only the control's own gap survives.
    expect(liftedBottomInset(34, 24, true)).toBe(24);
  });

  it('leaves a device with no inset exactly as it was, either way', () => {
    // A phone with a home button, and the browser: there is no indicator to clear, so the
    // keyboard changes nothing and the gap is the whole answer. Worth pinning because the
    // obvious wrong implementation — dropping the gap instead of the inset — reads the same
    // on the case above and differs here.
    expect(liftedBottomInset(0, 12, false)).toBe(12);
    expect(liftedBottomInset(0, 12, true)).toBe(12);
  });

  it('never returns less than the gap its caller asked for', () => {
    // No floor of its own, unlike `screenBottomInset`: that one answers for a control over a
    // tab bar and needs breathing room the device may not report. This one is asked by a
    // control the keyboard is about to sit under, where the gap IS the breathing room and a
    // floor would be a second opinion about it.
    expect(liftedBottomInset(0, 0, true)).toBe(0);
    expect(liftedBottomInset(120, 24, false)).toBe(144);
  });
});

// Task 6 review, Important #1: `diveSparkline` carries a hard `height: PROFILE_SPARK_HEIGHT`
// (16), but its sibling `diveChip` — the metadata chip a sparkline sits beside, inside the same
// `diveRowBottom` row — declared no `lineHeight` at all, so its line box was whatever the
// platform's own font metrics happened to produce for 11.5 pt type. `diveRowBottom` has no
// fixed height of its own and sizes to its tallest child, so a logbook mixing dives with and
// without a sparkline showed two interleaved row heights — exactly what this task's own "the
// row's tap target and height must not change" rule forbids.
//
// The two numbers can only stay equal by CONSTRUCTION, not by two literals that happen to
// agree today — `PROFILE_AXIS_LINE_HEIGHT` (above `PROFILE_SPARK_HEIGHT` in styles.ts) already
// makes this exact call for the plot's own axis labels, for the same reason. So this pins the
// relationship, not a number: `diveChip.lineHeight` has to read the very constant
// `diveSparkline.height` does.
describe('the row sparkline and the chip beside it', () => {
  it.each(['dark', 'light'] as const)(
    "gives the metadata chip the sparkline's own line height, so the row cannot grow for one and not the other (%s)",
    (scheme) => {
      const styles = makeStyles(scheme) as unknown as Record<string, Record<string, unknown>>;
      expect(styles.diveChip?.lineHeight).toBe(PROFILE_SPARK_HEIGHT);
      // Task 6 review, fix round 2, Finding 2: the assertion above pinned only `diveChip`'s
      // side of the relationship the comment above already claims — `diveSparkline.height`
      // could drift to a stray literal and this test would still pass, which is the exact
      // failure this describe block exists to catch. Pinned to the same named constant, not
      // to `styles.diveChip?.lineHeight` directly, matching how the assertion above already
      // reads: two readers of one constant, not two literals asserted equal to each other.
      expect(styles.diveSparkline?.height).toBe(PROFILE_SPARK_HEIGHT);
    },
  );
});

/**
 * Whole-branch review, Important #1, and it is `PROFILE_SPARK_HEIGHT`'s finding above one card
 * over: **the sheet lays the depth axis out against the drawing's geometry, so it has to be
 * told when that geometry changes.** It was not. An earlier fix inset both of the plot's
 * vertical scales by `PROFILE_PLOT_INSET_Y` so an edge stroke would not be half-clipped, and
 * `profileDepthAxis` went on spreading its labels over the full `PROFILE_PLOT_HEIGHT` — putting
 * the 0 m label 3 pt above its own gridline and the deepest one 3 pt below, which reads as a
 * 6 pt shear across an axis whose own docblock claims exactness.
 *
 * **Arithmetic, not a rendered position, and that is forced rather than chosen.** Jest runs no
 * layout pass, so `space-between` never actually distributes anything here; what can be pinned
 * is the relationship the layout will then produce — where a label's centre lands, computed
 * from the sheet's own numbers, against where the drawing puts the gridline it names, computed
 * from the constants the component draws with. Two readers of one geometry, checked against
 * each other, which is the only shape that can catch the sheet being left behind again.
 */
describe('the depth axis column and the gridlines its labels name', () => {
  it.each(['dark', 'light'] as const)(
    'lands every axis label on its own gridline, inset and all (%s)',
    (scheme) => {
      const styles = makeStyles(scheme) as unknown as Record<string, Record<string, number>>;
      const column = styles.profileDepthAxis!;
      const line = styles.profileAxisLabel!.lineHeight!;

      // `space-between` over N labels of `line` inside a box of `column.height`: the gaps are
      // equal, so label i's top edge sits at `i * (line + gap)` and its centre half a line
      // below that. `marginTop` then shifts the whole column against the plot's own top edge.
      const labelCentre = (i: number, n: number): number => {
        const gap = (column.height! - n * line) / (n - 1);
        return column.marginTop! + i * (line + gap) + line / 2;
      };
      // `yDepth` (components/DepthProfile.tsx) for the i-th of n ticks, which `depthAxis`
      // spaces evenly from 0 to `axis.max`.
      const gridline = (i: number, n: number): number =>
        PROFILE_PLOT_INSET_Y + (i / (n - 1)) * (PROFILE_PLOT_HEIGHT - 2 * PROFILE_PLOT_INSET_Y);

      // Two ticks is the shallowest axis `depthAxis` can produce (0 and 10 m), four is the
      // reference dive's (24.33 m → 0/10/20/30) and seven is a deep one — every count has to
      // hold, since a diver's own dive decides which one this card draws.
      for (const ticks of [2, 4, 7]) {
        for (let i = 0; i < ticks; i += 1) {
          expect(labelCentre(i, ticks)).toBeCloseTo(gridline(i, ticks), 10);
        }
      }

      // **And nothing hangs to the plot's right.** The consumption ceiling used to be a third
      // column in `profilePlotRow`, and a column that sizes to its own text is a column that
      // decides the chart's width — `40.0 l/min` against `1,41 cu ft/min`, so the same dive
      // drew narrower in Czech imperial (owner's call, 2026-09-10). Pinned here rather than
      // left to a comment, because the width it cost was invisible to every test we had.
      expect(styles.profileGasAxisLabel).toBeUndefined();
    },
  );
});

// A catalogue fact row (a centre's or a site's page): the label keeps its natural width and the
// value takes what is left, wrapping and right-aligned. `formFieldLabel` shrinks so the dive
// form's value keeps its column — on a fact row that wrapped "Služby" as "Služb / y".
describe('catalogue fact rows', () => {
  it.each(['dark', 'light'] as const)('keep the label whole and let the value wrap (%s)', (scheme) => {
    const styles = makeStyles(scheme);
    const label = styles.factLabel as Record<string, unknown>;
    expect(label.flexShrink).toBe(0);
    expect((styles.formFieldLabel as Record<string, unknown>).flexShrink).toBe(1);
    for (const key of ['centerFactValue', 'centerFactFigure', 'siteFactValue'] as const) {
      const value = styles[key] as Record<string, unknown>;
      expect(value.flexShrink).toBe(1);
      expect(value.textAlign).toBe('right');
    }
  });
});

describe('the assumed-size helper under the size chips', () => {
  // The simulator pass (#44) found its ≈ on the screen's edge and the sentence running past the
  // right one: it sits between rows, outside any field, so it must carry the rows' own inset.
  it.each(['dark', 'light'] as const)('is inset like the form rows around it (%s)', (scheme) => {
    const styles = makeStyles(scheme);
    const helper = styles.formAssumedHelper as Record<string, unknown>;
    expect(helper.paddingHorizontal).toBe((styles.formField as Record<string, unknown>).paddingHorizontal);
  });
});

describe('the Regions page heading', () => {
  // *All* is a 48 row with no rule on its top edge; without a gap it started against the title.
  it.each(['dark', 'light'] as const)('has a gap under it before the first row (%s)', (scheme) => {
    const styles = makeStyles(scheme);
    const heading = styles.regionsHeading as Record<string, unknown>;
    expect(heading.paddingBottom).toBeGreaterThan(0);
    expect(heading.paddingHorizontal).toBe((styles.pickerHeading as Record<string, unknown>).paddingHorizontal);
  });
});
