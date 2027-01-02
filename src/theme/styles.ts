import { Platform, StyleSheet, type TextStyle, type ViewStyle } from 'react-native';

import { DIVE_TWO_COLUMNS, EMPTY_TWO_HALVES, LIST_WIDTH, PAGE_COLUMN, RAIL_NARROW_WIDTH, RAIL_WIDTH, SHEET_CARD, STATS_TWO_COLUMNS } from '../hooks/useWideLayout';
import { fonts } from './fonts';
import { atLargeText, LARGE_TEXT } from './largeText';
import { themeFor } from './resolve';
import { type ColorScheme } from './tokens';

/**
 * Builds this scheme's StyleSheet from the design tokens.
 *
 * A screen calls `makeStyles(scheme)` once per render and reads named styles off the
 * result — it never writes a colour or font-family literal itself. Every value in here
 * traces back to `theme` (from tokens.js by way of resolve.ts) or `fonts` (tokens.js's
 * font map, by way of fonts.ts's per-platform naming), so this module is the single
 * place those two things are allowed to meet a style property. That indirection is
 * what makes the design system's delivery mechanism swappable — StyleSheet today,
 * something else tomorrow — without ever touching a screen or its colours.
 *
 * A colour that depends on more than the theme (the depth scale, which also depends on
 * the depth value) does not live here — see `depthColor` in ./depth. It still only
 * reads from tokens, so the same rule holds; it just cannot be precomputed per-scheme.
 *
 * Only two schemes exist, so both sheets are built once at module scope (below) and
 * `makeStyles` just selects between them. Building fresh on every call would hand out a
 * new object identity each render — harmless with two screens, but it would defeat
 * `React.memo` on every styled row once a long list depends on this, since a new
 * `styles` prop reference looks like a change even when nothing did. Callers still get
 * to treat `makeStyles(scheme)` as a per-render call; only this module needs to know it
 * is actually a cache lookup.
 */
/**
 * The **floor** under `screenTopInset` below, and nothing else: the clearance a screen gets
 * on a device that reports a smaller top inset than the app's own composition wants. It was
 * every screen's clearance outright from M0 until the fix `screenTopInset` records; it is
 * now only the answer for devices with no notch and no island.
 *
 * It was once spent as an absolute `top` while the action capsule floated over the list:
 * Yoga measures an absolute child's offsets from its containing block's BORDER edge, so
 * `screen`'s padding was invisible to it and a `top: 0` capsule landed over the clock and
 * the battery (seen on the simulator, not deduced). Nothing in the app is absolutely
 * positioned against this any more, so the constant has one meaning again.
 *
 * Module scope rather than inside `build` because it is scheme-independent and
 * `screenTopInset` — which is not a style and takes no theme — has to read it.
 */
const MIN_SCREEN_TOP_INSET = 48;

/** In a window with the rail a place's picture is a card in the page's column, and no taller than this (#267). */
export const PICTURE_CARD_MOST = 400;
/** A page's bar, which a picture runs on behind (`detailBack`, `detailAction`). */
export const PAGE_BAR = 48;

/**
 * **How far below the top of the display any screen's content begins: the greater of the
 * device's own top safe-area inset and the app's floor above.** One function for the whole
 * app — every screen's root `View`, the Dives list's included since M1k took away the pinned
 * bar that used to spend it — because it is one rule (§4.1), and a second helper computing
 * the same clearance for a different screen is the drift this project keeps paying for.
 *
 * The one number in this sheet's vocabulary that cannot be baked into a scheme-only
 * stylesheet: it depends on the device, not the theme. So `screen` below deliberately
 * carries **no** `paddingTop`, and every screen composes it in as
 * `[styles.screen, { paddingTop: screenTopInset(insets.top) }]` — the same shape
 * `DiveFormScreen`'s footer already uses for `insets.bottom`, and one `unexpectedGraphics`
 * permits by key (nothing here can carry a colour).
 *
 * **Derived, not measured for one phone.** The owner measured iOS 26 on the device: Files
 * puts its trailing `•••` at 62 pt and Photos its trailing controls at the same place, while
 * ours sat at ~52 and read as touching the Dynamic Island. On that device (iPhone 17 Pro)
 * `insets.top` is 62. The safe-area inset IS the clearance Apple is using; there is no magic
 * constant to keep in step with a phone.
 *
 * **Why every screen and not just the bar.** The Dives bar got this first, and for one
 * release the other five roots kept the flat 48 — which is INSIDE the safe area on an island
 * phone, so Settings' title sat at 56.3 pt where the bar's capsule sat at 62. Two screens of
 * one app disagreeing about where the top of the screen is, and only one of them agreeing
 * with iOS. The back controls on the form and the dive detail move down ~14 pt as a result:
 * that is the correction, not a regression — their containers were starting inside the safe
 * area and a control's own 48 dp centring (§0.5) was absorbing enough of it to disguise that.
 *
 * The `max` is what keeps every other device sane rather than cramped: an iPhone SE reports
 * 20 and an iPad 24, and content 20 pt from the top edge would be worse than what this
 * replaces. Below a notch the app's own 48 wins and nothing moves from where it has sat
 * since M0 — which is also what keeps the wide layout's two columns aligned, since the list
 * column's bar and the detail pane beside it now ask this same function the same question.
 */
export function screenTopInset(safeAreaTop: number): number {
  return Math.max(safeAreaTop, MIN_SCREEN_TOP_INSET);
}

/**
 * The **floor** under `screenBottomInset` below, and a deliberate near-duplicate of
 * `MIN_SCREEN_TOP_INSET` above rather than a second use of it (§4.1: "a deliberate
 * near-duplicate names its siblings"). The two hold the same number and answer different
 * questions. The top's 48 is what a phone with neither notch nor island needs to clear its
 * status bar. This one is the breathing room a control wants above the bottom edge on the
 * platforms whose tab bar is IN FLOW beneath the screen instead of drawn over it — the
 * browser's JS bar (`(tabs)/_layout.web.tsx`) and Android's, where `insets.bottom` is 0 or a
 * thin gesture strip and nothing at all is obscured. Sharing one constant would assert that
 * a future device moving one edge must move the other, and nothing here has measured that.
 */
const MIN_SCREEN_BOTTOM_INSET = 48;

/**
 * **How far above the bottom of the display a control must sit: the greater of the device's
 * own bottom safe-area inset and the app's floor above.** `screenTopInset`'s sibling in
 * every sense — same shape, same reason, other edge — and, like it, one function rather than
 * a number any screen is free to guess at.
 *
 * **The inset already contains the tab bar, and that was measured rather than reasoned.**
 * Running on an iPhone 17 Pro, `useSafeAreaInsets().bottom` reports **83** on a screen inside
 * `(tabs)` and **34** on the dive form, which is a root-Stack screen drawn over the tabs:
 * 34 pt of home indicator, plus the 49 pt `UITabBar` wherever there is one. `NativeTabs`
 * ((tabs)/_layout.tsx) renders a real `UITabBarController`, UIKit folds that bar into the
 * child controller's `safeAreaInsets`, and react-native-screens reports each screen's own
 * insets rather than the window's — so a screen under the tab bar asks this one function and
 * gets the bar and the home indicator together. There is no bar height to look up and none
 * to keep in step with when iOS changes it.
 *
 * **The defect it exists to prevent.** `emptyStateWrap` carried a flat `paddingBottom: 48`
 * — 35 pt short of the 83 the device reports — so "Log your first dive" rendered UNDERNEATH
 * the iOS 26 Liquid Glass tab bar: the label illegible through the material, only the
 * button's left edge exposed. The exposed sliver still opened the form, which is the worst
 * version of this — nothing was broken, so nothing failed. §0.6 leaves the top-right capsule
 * off the empty logbook on purpose, so that button is a brand-new diver's ONLY way to log a
 * dive, and the constant hid the one control the screen exists for.
 *
 * It survived because the development database has held dives since M1a, so the branch had
 * never once rendered on a device; and no unit test can see it, because a tab bar is a
 * layout fact of a real `UITabBarController` and not of a Jest tree. That is why the tests
 * next door pin that the number comes from the device AT ALL rather than restating whichever
 * number one phone produces, and why the fix was looked at on a simulator before it was
 * called done.
 *
 * The `max` is a floor and not a clamp, exactly as at the top: in the browser and on Android
 * the tab bar is a sibling below the screen rather than glass over it, `insets.bottom` is 0
 * or a gesture strip, and the empty state keeps the 48 it has had since M0.
 *
 * **A caller with its own gap composes it into the argument**, not onto the result:
 * `screenBottomInset(insets.bottom + 24)` is what `EmptyState` asks, so the gap is spent
 * over the tab bar where there is one, and the app's floor still wins where the device
 * reports nothing at all. Added to the result instead, the browser would gain 24 pt it has
 * never had and never needed. The gap itself is the call site's business and is written
 * there, exactly as `DiveFormScreen`'s footer and `SearchScreen`'s dock write theirs — this
 * function owns the clearance, never how much air a particular control wants above it.
 *
 * **One call site today, and the two queued behind it.** Only `EmptyState` asks — it is the
 * app's only control pinned to the bottom of a tab screen. Two constants are the same rule
 * waiting to be asked and are deliberately NOT converted here, because each is a scroll
 * view's content padding rather than a fixed child, which is a different question (a list may
 * legitimately scroll its last row under a bar that has a scroll-edge effect): `listContent`'s
 * 24 on the Dives list, and `rowScrollContent`'s 40, which Settings shares with the dive form
 * — one screen under the bar and one over it, so that definition has to be split before
 * either can ask. **The moment either is converted this stops being a local fix and this
 * function is the owner they both ask**, which is the whole reason it is a function here and
 * not a `Math.max` written inline in a component.
 */
export function screenBottomInset(safeAreaBottom: number): number {
  return Math.max(safeAreaBottom, MIN_SCREEN_BOTTOM_INSET);
}

/**
 * **The same clearance for a sheet or a card that stands on a map's bottom edge** (#158): the Map's
 * place sheet and the pickers' card. Where the device reports anything there, a tab bar, a home
 * indicator or a gesture strip, they clear it as every screen does. Where it reports nothing, in a
 * browser above all, whose tab bar is below the map and not over it, they end at their own `gap`: the
 * floor above is air under a page's last line, and on a sheet it is an empty strip taken from the map.
 */
export function sheetBottomInset(safeAreaBottom: number, gap: number): number {
  return safeAreaBottom > 0 ? screenBottomInset(safeAreaBottom) : gap;
}

/**
 * **The bottom clearance for a control that stands on the screen's bottom edge** (M3m):
 * `SearchScreen`'s dock, which a `KeyboardAvoidingView` raises with the keys, and every page's
 * footer. A form's footer no longer rises (#154): with the keyboard up it is the page's last thing,
 * and `FormPage` asks this only while the keyboard is away.
 *
 * The first two callers wrote `insets.bottom + <their own gap>` inline, and that is right with the
 * keyboard down and wrong with it up. **The device inset exists to clear a home indicator; while the
 * keyboard is up the keyboard is covering the indicator**, so the inset buys nothing and the
 * control floats a whole inset above where it belongs — 34 pt of dead air between a button and
 * the keys, measured on an island phone, and named as an accepted cost in §9 before it was
 * closed. So the inset is spent only when there is something to clear, and the gap always is.
 *
 * **A deliberate near-duplicate of `screenBottomInset` above, and §4.1 asks it to name its
 * sibling.** That one answers for a control sitting over a **tab bar** — `EmptyState` is its
 * only caller — where the caller composes its gap into the argument and a floor
 * (`MIN_SCREEN_BOTTOM_INSET`) supplies breathing room on the platforms that report no inset at
 * all. This one cannot take a composed argument, because the whole question is which HALF of
 * that sum survives, and it carries no floor: a control the keyboard is about to sit under has
 * its gap as its breathing room, and a floor here would be a second opinion about a number the
 * call site has already decided.
 *
 * `keyboardShown` rather than a measured keyboard height: how far the control moves is
 * `KeyboardAvoidingView`'s answer and this has no business restating it. All this decides is
 * whether the indicator still needs clearing.
 */
export function liftedBottomInset(safeAreaBottom: number, gap: number, keyboardShown: boolean): number {
  return keyboardShown ? gap : safeAreaBottom + gap;
}

/**
 * **How many units tall the tallest bar of the RMV sparkline is** (M3d — `RmvSparkline`,
 * components/RmvSparkline.tsx), and the reason a bar is drawn in units at all.
 *
 * When this was written the app had no drawing primitive at all: `react-native-svg` was
 * deliberately absent (§10), so a sparkline was `View`s — which is how the depth legend's six
 * bars and §0.6's rating dots are already drawn. **The dependency has since arrived** for the
 * dive profile's dense curve (the profile spec's §2 amendment, and `PROFILE_PLOT_HEIGHT`
 * below), and this row is deliberately not converted with it: a bar row is a bar row, so §10's
 * original reasoning still holds here exactly as written and converting it would be change for
 * symmetry's sake. What a bar row does not have is a **height that depends on data**, and this
 * sheet is §4.1's owner of every place a token meets a style property: a `{ height: value /
 * max * 18 }` composed in a component would put the app's drawing outside its one styling
 * owner, and `unexpectedGraphics` — the guard that keeps §0.1 and §0.4 honest — reports
 * exactly that shape and should keep doing so.
 *
 * So a bar's height is its **count** of one sheet-defined cell (`rmvSparkCell` below), and
 * this is how many cells the tallest can be. The quantisation is not a workaround being
 * apologised for: §0.4 already says a sparkline in a row *"contributes shape and the number
 * magnitude"*, so this is a shape beside a figure that carries the exact value, and six steps
 * is enough for a shape at this size. Exported because the component counts the cells and the
 * sheet sizes the track they stack in (`rmvSparkBar`), and those two are one fact.
 */
export const RMV_SPARK_STEPS = 6;

/**
 * **How many cells a depth-band bar is divided into** (`DepthBandChart`,
 * components/DepthBandChart.tsx) — `RMV_SPARK_STEPS`'s twin, for the same reason and exported
 * for the same one: the component counts the painted cells, the sheet sizes the track they sit
 * in, and those two are one fact.
 *
 * A bar's length is the **count** of one sheet-defined cell (`statsBandCell`), never a width
 * composed at render: an inline `{ width: count / max * 100 }` is the data-sized style
 * `unexpectedGraphics` reports and §4.1 refuses. The busiest band fills every cell and a band
 * with any dives at all gets at least one, so a band that was dived in never looks like one
 * that was not. Twenty-four is enough for a shape beside a figure that carries the exact count.
 */
export const BAND_BAR_STEPS = 24;

/**
 * **How tall the dive profile's plot is, in points** (`DepthProfile`,
 * components/DepthProfile.tsx) — the one number the sheet and the drawing both have to agree
 * on, and `RMV_SPARK_STEPS` above is exported for exactly the same reason.
 *
 * The `<Svg>` is this many points high and every depth is scaled into that range; the depth
 * axis's own column is sized against it (`profileDepthAxis` below) so that each label lands on
 * the gridline it names. Written twice, the labels would drift off the lines the moment either
 * copy changed — one fact, two readers, one constant.
 *
 * The plot's **width** is deliberately not here: it is whatever the content column gives it,
 * and the drawing stretches to fill (see `PLOT_WIDTH` in the component, which is the viewBox's
 * nominal x-extent rather than a size anything is laid out at).
 */
export const PROFILE_PLOT_HEIGHT = 140;

/**
 * **The depth curve's stroke width and the deepest-sample mark's radius**, in the profile's own
 * viewBox units (`DepthProfile`, components/DepthProfile.tsx, which hands both straight to an
 * SVG element as props).
 *
 * They sit here rather than in the component for the one reason `PROFILE_PLOT_HEIGHT` above
 * does: `PROFILE_PLOT_INSET_Y` below is derived from them, the axis column is laid out against
 * that inset, and a number two files both have to agree on has one owner or it has two copies.
 * The card's other three weights — the gas trace, the gridlines, the scrub hairline — stay in
 * the component, because nothing here is laid out against any of them.
 *
 * Note where they are NOT: inside `build` below, which is the one place a *token* may meet a
 * *style property* (this file's own header). Neither of these is either — they carry no colour,
 * and no `View` is painted with them — so they are module constants beside the sheet rather
 * than entries in it, exactly as `PROFILE_PLOT_HEIGHT` and `RMV_SPARK_STEPS` are.
 */
export const PROFILE_DEPTH_STROKE_WIDTH = 2;
export const PROFILE_DEEPEST_MARK_RADIUS = 3;

/**
 * **How far the plotted curve is pulled in from the viewBox's own top and bottom edge**, in
 * those same units. Without it, a stroke or marker drawn at either extreme value sits exactly
 * on `y = 0` or `y = PROFILE_PLOT_HEIGHT` and has the far half of its own width or radius
 * clipped by the viewport: a round `axis.max` sample puts the deepest-sample marker's centre on
 * the bottom edge with nothing beyond it to show the rest of its radius, and a near-surface
 * sample thins the depth stroke the same way at the top.
 *
 * Derived from the two named constants above — the ones that can actually poke past a point
 * sitting on either edge — rather than a new magic number: half the widest stroke this plot
 * draws, and the marker's own radius, whichever reaches further. The marker wins today (`3`
 * beats `PROFILE_DEPTH_STROKE_WIDTH / 2`'s `1`), but writing it as a `max` of both means a
 * stroke that ever grew past `2 * PROFILE_DEEPEST_MARK_RADIUS` could not silently reopen this
 * clip.
 *
 * **It is in this file because the sheet is its second reader, and that is the whole finding.**
 * The inset was the component's own constant when it arrived, and `profileDepthAxis` below —
 * which spreads the axis labels over the plot's height so each lands on its gridline — was
 * never told: the drawing inset both vertical scales while the column went on spreading labels
 * over the full 140, so the outer two labels sat 3 pt off their own lines in opposite
 * directions and the axis read as a 6 pt shear. Every reader of the plot's vertical geometry
 * now reads it from here (`PROFILE_PLOT_HEIGHT`'s own argument, one number over), and
 * `styles.test.ts` pins the arithmetic that ties the two together.
 */
export const PROFILE_PLOT_INSET_Y = Math.max(
  PROFILE_DEPTH_STROKE_WIDTH / 2,
  PROFILE_DEEPEST_MARK_RADIUS,
);

/**
 * The exact line box of a profile axis label, which is what makes `profileDepthAxis`'s
 * alignment arithmetic work rather than approximately work: the column is one line taller than
 * the plot's own inset band and pulled up by half a line, so `space-between` puts each label's
 * CENTRE on its gridline instead of its top edge. Both halves of that read this number, so it
 * is a constant rather than a `lineHeight` and two hand-matched literals.
 */
const PROFILE_AXIS_LINE_HEIGHT = 13;

/**
 * **How tall the row sparkline is, in points** (`ProfileSparkline`,
 * components/ProfileSparkline.tsx) — `PROFILE_PLOT_HEIGHT`'s own reason, one size down: the
 * component's `<Svg>` is this many points high, and `diveSparkline` below sizes the row's own
 * wrapper to match, so the two cannot drift apart into a shape that is clipped or a wrapper
 * with dead space around it.
 *
 * **`diveChip`'s own `lineHeight`, below, is set to this exact constant — not merely sized to
 * sit inside whatever line box 11.5 pt type happens to measure.** A review found this docblock
 * once claiming that implicit line box "already runs 14–16 pt", with nothing in the stylesheet
 * actually pinning that number: `diveChip` carried no `lineHeight` at all, so its real line box
 * was whatever a given platform's font metrics produced for 11.5 pt type, which is not
 * guaranteed to land anywhere near 16. A logbook mixing dives with and without a sparkline
 * could then show two interleaved row heights, since `diveRowBottom` sizes itself to its
 * tallest child and has no fixed height of its own to fall back on — exactly what DESIGN.md
 * §0.5's 48 dp floor and this task's own "the row's height must not change" rule forbid.
 * `PROFILE_AXIS_LINE_HEIGHT` just above already makes this same call for the plot's own axis
 * labels, for the same reason: a hand-matched implicit line box is a claim nothing enforces,
 * and the one way to make two numbers agree by construction rather than by coincidence is to
 * give them one name.
 */
export const PROFILE_SPARK_HEIGHT = 16;

/**
 * **The map's marks, issue #84 — the owner's pick D** on the design canvas, after the map of
 * another dive app he sent as the look he likes: small marks in ink, each with its name beside it
 * (`mapLabel`), over Apple's muted map. Sizes in points.
 *
 * `MAP_MARK_SLOT` is the square every mark is drawn in, whatever its kind: the mark sits in its
 * middle, so the mark's centre is the coordinate for every kind and size, and a chosen mark grows
 * inside it without moving. **On iOS it is not the tap target**: it is centred on the 22 pt box
 * Apple Maps hit-tests (`MAP_PIN`) and overflows it, and what overflows that box is not hit-tested
 * by the marker — on the simulator, presses 12 pt and more off a mark's centre missed it (review of
 * PR #85). Since #30 the map hands a press on a mark's drawn ink or its name to the mark
 * (`markAtPress`, DiveMap). DESIGN.md §0.5 records the 22 pt target as an exception. On Android,
 * which draws a marker from its own bounds, the slot is the marker and so the target; that is not
 * checked on a device.
 */
export const MAP_MARK_SLOT = 44;
/**
 * **The box Apple Maps centres on a mark's coordinate** (`mapPin`), which everything a mark draws
 * is centred on and overflows. 22, because that is the size this library's Apple Maps marker
 * keeps whatever its content: measured on the simulator, a mark drawn in a box of any other size
 * sat off its coordinate (DiveMap.tsx, `MapMarkItem`).
 */
export const MAP_PIN = 22;
/** The widest a name beside a mark may be before it is cut with an ellipsis. */
export const MAP_LABEL_MAX = 150;
/** A community site: a small hollow dot. */
export const MAP_DOT = 15;
/** The diver's own place: an ink pill carrying the count — its height, and its least width. */
export const MAP_COUNT = 21;
/** A dive centre: a small square carrying the shop glyph. */
export const MAP_SQUARE = 20;

/** How far a wide window's card stands from the map's corner (#143); the map is told what the card covers (#158). */
export const MAP_CARD_INSET = 24;

/** The return mark on a carried value (§0.6's sheet: 16). `CarriedMark` draws it at this size, and the
 * styles keep room for it. */
export const CARRIED_MARK_SIZE = 16;

/** The explanation sheet (#46): its body scrolls past this share of the window's height, and a
 * wave step's drawing beside its sentence is this size. */
export const INFO_SHEET_MAX_SHARE = 0.7;
export const INFO_STEP_ICON = 28;
/** How much a chosen mark grows — the canvas's selected place, haloed. */
export const MAP_CHOSEN = 1.35;
/** The soft halo around a chosen mark: one disc for every kind, the chosen count pill's height
 * and this much more on every side. */
export const MAP_HALO = 7;
export const MAP_HALO_SIZE = MAP_COUNT * MAP_CHOSEN + 2 * MAP_HALO;
/**
 * **The dropped pin** (issue #30, the owner's look A): one ink teardrop — a 24 pt square with three
 * corners rounded to a circle and the fourth sharp, turned so the sharp corner points down — the
 * one mark on the map that points, so it cannot be read as a place already there, and its point is
 * exactly the point that will be stored. The drawing ends at the point: half the head above the
 * square's centre and half its diagonal below, about 29 pt in all.
 */
export const MAP_PIN_HEAD = 24;
export const MAP_PIN_HEIGHT = MAP_PIN_HEAD / 2 + MAP_PIN_HEAD * Math.SQRT1_2;
/** The name beside a mark (`mapLabel`): its height, and its gap from the mark's edge. */
export const MAP_LABEL_HEIGHT = 22;
export const MAP_LABEL_GAP = 6;
/** The name's pill: its padding either side of the text, and the widest it is drawn — 8 pt short
 * of its lane (`MAP_LABEL_MAX`), so the pill never meets the lane's far end. */
export const MAP_LABEL_PADDING = 8;
export const MAP_LABEL_PILL_MAX = MAP_LABEL_MAX - 8;
/**
 * **The name's sizes, as the one place that decides where names go reads them**
 * (`placeLabels` and `estimateLabelWidth`, domain/mapLabels.ts, by way of DiveMap). Placing a name
 * and drawing it from two copies of these numbers would agree only until one of them changed.
 */
export const MAP_LABEL_METRICS = {
  height: MAP_LABEL_HEIGHT,
  gap: MAP_LABEL_GAP,
  padding: MAP_LABEL_PADDING,
  maxWidth: MAP_LABEL_PILL_MAX,
} as const;

/**
 * **The site page's region line** (#93): its leading and the air above and below it, which make a
 * 26 pt box, and the slop that lifts that box to §0.5's 48 — the spec's "48 pt target through hit
 * slop", because a 48 pt line would part the head's name, line and summary, which the board sets
 * 5 apart. `DiveSiteScreen` hands the slop to the line's `Pressable`; styles.test.ts names the
 * exemption and requires the slop to be there.
 */
const SITE_REGION_LINE = 16;
const SITE_REGION_PAD = 5;
const SITE_REGION_SLOP = (48 - SITE_REGION_LINE - 2 * SITE_REGION_PAD) / 2;
export const SITE_REGION_HIT_SLOP = { top: SITE_REGION_SLOP, bottom: SITE_REGION_SLOP } as const;

/** A review's line that is pressed — its writer, or the place on a diver's page (#43): 20 tall, 48 with the slop, which the row's own 14 of padding holds. */
export const REVIEW_LINE_HIT_SLOP = { top: 14, bottom: 14 } as const;

/**
 * **The line under a field that is the diver's own** (#55, strip 3): a 22 pt row — the state, and
 * *Public version* with its chevron at the end — made §0.5's 48 by slop, as the region line is,
 * because a 48 pt line would part a field from the line about it. `OwnVersionLine` hands the slop to
 * the row's `Pressable`; styles.test.ts names the exemption and requires either slop to make 48.
 *
 * **Under a control, all of it goes below** (`OWN_VERSION_HIT_SLOP_UNDER_CONTROL`): React Native
 * hit-tests siblings from the last to the first, so where a later control's slop overlaps an earlier
 * one, the later one wins. A line straight under the region line, *Show on map* or a centre's link row
 * would take the lower part of that control's target with a top slop; with none, it takes nothing,
 * and a later control below it wins over its bottom slop in turn.
 */
const OWN_VERSION_ROW = 22;
const OWN_VERSION_SLOP = (48 - OWN_VERSION_ROW) / 2;
export const OWN_VERSION_HIT_SLOP = { top: OWN_VERSION_SLOP, bottom: OWN_VERSION_SLOP } as const;
export const OWN_VERSION_HIT_SLOP_UNDER_CONTROL = { top: 0, bottom: 2 * OWN_VERSION_SLOP } as const;

/** A centre's link value's line height, and so the ↗'s box (#5). */
const CENTER_LINK_LINE = 20;

function build(scheme: ColorScheme) {
  const theme = themeFor(scheme);

  // **How far in from a screen's side edges its content begins** — the app's one content
  // column, and the horizontal half of the pair `SCREEN_HEADING_TOP` below completes. Every
  // screen hangs everything it draws off this: the Dives title and its summary, trip headers,
  // dive rows, the day strip, the floating capsule's trailing edge, the first-run block, the
  // dive detail's hero, back control and clusters, every form row and group header, and
  // Settings' own title and rows.
  //
  // **It was two numbers until M1l** (the owner: *"I think there is no reason to have them
  // different"*). The list was at 16 and the form, the detail screen's clusters and Settings
  // at 20, under a constant called `FORM_ROW_INSET` — and the difference was visible exactly
  // where two things stack and are left-aligned. The owner found it comparing the Dives title
  // against Settings'; M1d had already found the same 4 pt step inside one screen, between the
  // detail's back control and the hero title under it, and fixed that one by moving the
  // control to 16. This is that fix applied to the whole app instead of one control.
  //
  // **The 20 had two stated reasons and both had expired.** Its own docblock recorded the
  // first as retired with M1h: the `carried ×` chip's outward `hitSlop` needed 20 dp of room
  // inside the field's unclipped box, and `clearFieldControl` replaced it with a real 48 dp
  // box laid out IN the row, which needs width rather than slop — and a narrower inset hands
  // the row 8 pt more of it, not less. The second was that a form field's text should land on
  // "the same 20 `detailContent` uses one screen over", which is 20 justified by 20; the
  // detail screen's own 20 was in turn justified as an "indented column" against the hero's
  // full-bleed 16, a contrast that cost the screen a left edge to buy a distinction the
  // hairlines were already making.
  //
  // **Named for the rule, not for its first caller** (§0.6's `disclosureChevron`, not
  // `formGroupChevron`). `FORM_ROW_INSET` stopped being true of anything the moment the number
  // was the app's; and two spellings of one distance is precisely how the 56 pt title gap
  // `SCREEN_HEADING_TOP` exists to close stayed invisible for four milestones.
  //
  // Not every 16 in this sheet is this rule: a notice banner's inner padding, a search
  // capsule's, and the `action` button's own label padding are distances INSIDE an object,
  // and they stay literals because they answer a different question.
  const CONTENT_INSET = 16;
  // **A card of grouped rows' own inner inset** (issue #24, the account screen's field card) —
  // where its rows' labels begin and their values end, its inner hairline starts, and a refusal
  // under a row trails. One number for all four (review of PR #52): two of them drifting apart by
  // 2 pt is exactly how a note stops standing under the value it is about.
  const FIELD_CARD_INSET = 14;

  // M1c closing fixes, Important #5: `reorderNotice`/`settingsNotice` below (and their
  // `*Text` siblings) used to be two byte-identical object literals — DivesScreen.tsx shows
  // the same banner shape for two different triggers (a reorder that didn't take effect, a
  // failed settings read), and each got its own copy of the shape rather than one shared
  // definition. Their shared intent lived only in a comment ("Visually identical to
  // reorderNotice above"), which is exactly the kind of claim a later edit to one copy
  // could silently make false. One definition, referenced twice below, so the two banners
  // can no longer drift apart by accident — and if they ever need to diverge on purpose,
  // that has to happen at a call site that spells out the difference, not by two
  // maintainers independently retyping the same ten properties.
  const noticeBanner: ViewStyle = {
    minHeight: 48,
    justifyContent: 'center',
    marginHorizontal: CONTENT_INSET,
    marginBottom: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: theme.border,
    backgroundColor: theme.surface,
    paddingHorizontal: 16,
    paddingVertical: 10,
  };
  // The same card with an act of its own under its words: *Share the file* (#216), *Try again* (#106). The
  // pill's 48 pt box brings 6 of air of its own above and below the pill, so the card gives 12 over the
  // words and 2 under it.
  const noticeWithAct: ViewStyle = { ...noticeBanner, paddingTop: 12, paddingBottom: 2 };
  const noticeBannerText: TextStyle = {
    fontFamily: fonts.sans,
    fontSize: 14,
    color: theme.fgMuted,
  };

  // The way out of a stacked screen — `detailBack` (DiveDetailScreen) and `formBack`
  // (DiveFormScreen, M1d task 7) — one definition rather than two copies of the same six
  // properties, the same reasoning `noticeBanner` above records. §0.6: "The dive-detail
  // back control is mono, muted and small — it is a way out, not a heading," and the form's
  // exit is exactly the same kind of object, so it must not invent a second treatment for
  // it. `minHeight: 48` is §0.5's tap-target floor and is not spacing. The two call sites
  // differ only in `paddingHorizontal`, which aligns each to the content beneath it (16 for
  // the detail hero, 20 for the form's own scroll padding) and is therefore set there.
  const backControl: ViewStyle = {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
  };
  const backControlLabel: TextStyle = {
    fontFamily: fonts.mono,
    fontSize: 13,
    color: theme.fgMuted,
  };

  // "This one is chosen", wherever a control shows which of a fixed set is on: the form's
  // option chips (entry, salinity, suit, cylinder material), which §0.1 leaves exactly one lever for that — inverted ink, the same `action` /
  // `action-fg` pair the app's single button treatment uses — because a hue here would
  // land in or beside a depth band and make a diver decide whether a coloured object is
  // data or chrome. One definition rather than two identical literals, the same reasoning
  // `noticeBanner` above records; `ratingDotFilled` marks state through fill for the same
  // reason.
  const selectedFill: ViewStyle = {
    backgroundColor: theme.action,
    borderColor: theme.action,
  };
  const selectedInk: TextStyle = {
    color: theme.actionFg,
  };

  // **The outlined button** (issue #24, the design canvas's screens 02 and 19–21) — a real
  // button that is not the screen's primary: the account offer's *Sign in or create an account*,
  // the account screen's other mode and *Back to sign in* (and *Sign out*, until #163 made it a
  // pill on *Account & data*). The owner found the muted label too quiet for these: on the
  // account screen *Forgot password?* and the mode switch read as text, hard to tell from the
  // rows above them. §0.1 still holds — no hue, the ink is the
  // screen's own — so what tells it from the primary is that it is drawn rather than filled: a
  // hairline in `border` round a box the primary's shape, with the label in full ink.
  //
  // One definition for all of them, so the second button on a screen can never be drawn two ways.
  const outlinedAction: ViewStyle = {
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: theme.border,
    paddingHorizontal: 20,
  };
  const outlinedActionLabel: TextStyle = {
    fontFamily: fonts['sans-medium'],
    fontSize: 16,
    color: theme.fg,
  };

  // A sentence under a row or a heading, explaining what the thing IS — Settings'
  // "Dives you logged before Ponor", the Stats screen's notes. §0.6's "a field error is text, not a field" turned around: that message trails, into
  // the column of the value it is about, because it names what went wrong with something the
  // diver typed; this one LEADS, under the label, because it is read before the value rather
  // than after it. Same absence of a box, for the reason `formFieldError` records — a
  // bordered, filled message under a row reads as a second, empty row.
  //
  // One definition rather than two, the same reasoning `noticeBanner` and `backControl` above
  // each record: a second screen retyping five properties is exactly how
  // `reorderNotice`/`settingsNotice` came to be two copies of one banner. (The account screen
  // shared the block until issue #24 moved its sentences under the field card, on the card's own
  // edge; it still shares `captionText`.)
  const captionBlock: ViewStyle = {
    paddingHorizontal: CONTENT_INSET,
    paddingTop: 6,
  };
  const captionText: TextStyle = {
    fontFamily: fonts.sans,
    fontSize: 12.5,
    color: theme.fgMuted,
    lineHeight: 17,
  };

  // §0.6's quiet control: "a bordered pill in tracked uppercase, not plain text, so it
  // reads as a control rather than a label." Written once and used by the day strip's
  // Reorder/Done, by the form's *Add cylinder* and by the map's sheet — one definition for the same object, the same reasoning
  // `noticeBanner` and `backControl` above record. Archivo, not mono: §0.2 splits the two
  // faces on content, and this is a UI control label, the same category as `actionLabel`,
  // never a data figure.
  const actionPill: ViewStyle = {
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  };
  const actionPillLabel: TextStyle = {
    fontFamily: fonts['sans-medium'],
    fontSize: 11,
    color: theme.fgMuted,
    textTransform: 'uppercase',
    letterSpacing: 1,
  };

  // §0.5's 48 dp floor around one of those pills, on the Map tab — the "small visible control,
  // generous hidden target" split `dayStripAction` already makes, which is why
  // the pill is nested inside the Pressable rather than being it.
  const mapAction: ViewStyle = {
    minHeight: 48,
    minWidth: 48,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  };

  // M1c task 11, DESIGN.md §0.6: the Dives screen's floating bottom row — the search
  // capsule and the "+" — is "separated by a soft shadow, not a line," and the "+" shares
  // that exact treatment ("its own floating button beside the capsule ... sharing the same
  // shadow"). One definition, spread into both `searchCapsuleGlass`/`searchCapsulePlain`
  // and `fab` below, for the same reason `noticeBanner` above is one definition shared by
  // two call sites: so the two floating pieces cannot quietly drift to different shadows.
  // Colour-independent of scheme on purpose — iOS's own floating chrome (tab bars, the
  // Messages search capsule this was measured from) shadows in plain black at low opacity
  // in both appearances, rather than switching to a lighter shadow colour in dark mode.
  const floatingShadow: ViewStyle = {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.18,
    shadowRadius: 12,
    elevation: 6,
  };
  // A capsule's shape only — no fill. DESIGN.md §0.6, measured off iOS 26 Messages: "no
  // bar, no border, no top rule — a fully rounded capsule" ("fully rounded" = radius =
  // height / 2, not a merely-rounded rectangle — SearchCapsule.test.tsx pins that relation
  // directly). `height` rather than `minHeight`: the radius/2 relationship above needs a
  // FIXED height to hold exactly, and §0.5's 48 dp tap-target floor is met with nothing to
  // spare either way. No `overflow: 'hidden'`: that would clip `floatingShadow` above,
  // which draws OUTSIDE this shape's own bounds.
  //
  // **Two capsules now share it** (§3's note, built with Settings): the search field, which
  // fills whatever width the top row leaves it, and the top-right action capsule, which is
  // sized by the glyphs inside it. The difference between them is width and padding and
  // nothing else — split below rather than written out twice, so the height, the rounding
  // and the shadow cannot drift between two objects a diver sees side by side.
  // **How tall a floating capsule is.** §0.5's 48 dp tap floor, met with nothing to spare, and
  // the radius above is half of it. It was briefly the Dives title's `minHeight` as well (M1l,
  // reversed in M1m — the clearance the summary line needs comes out of WIDTH now, see
  // `DIVES_HEADER_TRAILING_INSET` below), so this is a name with one consumer again; it stays
  // named because the three lines beneath it are geometry too and a bare 48 among them would be
  // the only one that could not be pointed at.
  const CAPSULE_HEIGHT = 48;
  // **One glyph's box inside a capsule** — §0.5's floor as a real target rather than `hitSlop`
  // (`capsuleGlyph` below), and a square: the ink is the glyph, so the box is as wide as it is
  // tall. Its own 48 is a deliberate near-duplicate of `CAPSULE_HEIGHT` above rather than a
  // second use of it (§4.1's rule, `MIN_SCREEN_BOTTOM_INSET`'s own note): both are §0.5's floor,
  // and a capsule that ever gained vertical padding would move one and not the other.
  const CAPSULE_GLYPH = 48;
  // The hairline BETWEEN two glyphs, never leading or trailing (`capsuleDivider` below, and
  // ActionCapsule.tsx renders it only for `index > 0`) — which is why `actionCapsuleWidth`
  // counts one fewer of these than it counts glyphs.
  const CAPSULE_DIVIDER = 1;
  // The action capsule's own inner padding, the whole of what it adds around its glyphs.
  const ACTION_CAPSULE_PADDING = 4;
  /**
   * **How wide the action capsule is with `glyphs` glyphs in it**, and it is a function because
   * the capsule is sized BY its glyphs rather than told a width: `actionCapsuleShape` carries no
   * `flex` and no `width`, so this is Yoga's own sum written down, not a second opinion about it.
   *
   * It exists because something outside the capsule now has to know where its leading edge is —
   * the Dives header's text column, which must stop short of it (`DIVES_HEADER_TRAILING_INSET`).
   * Written as a function of the glyph count rather than as the 105 pt the capsule measures
   * today, because §3 expects a third glyph (M2's Map, M3's Stats, Calendar's view toggle) and
   * that addition must move the header column with it. DivesScreen.test.tsx pins the count this
   * screen actually renders against the count the inset assumes, which is the half of that a
   * stylesheet cannot check.
   */
  const actionCapsuleWidth = (glyphs: number) =>
    ACTION_CAPSULE_PADDING * 2 + glyphs * CAPSULE_GLYPH + Math.max(glyphs - 1, 0) * CAPSULE_DIVIDER;
  const capsuleBase: ViewStyle = {
    height: CAPSULE_HEIGHT,
    borderRadius: 24,
    flexDirection: 'row',
    alignItems: 'center',
    ...floatingShadow,
  };
  // The search field's capsule: `flex: 1` so it takes the top row's remaining width beside
  // the action capsule, with room for the magnifier and the text beside it.
  const searchCapsuleShape: ViewStyle = {
    ...capsuleBase,
    flex: 1,
    paddingHorizontal: 16,
    gap: 8,
  };
  // The top-right action capsule (§3): "one top-right glass capsule carrying ... magnifier
  // and `+` as equal monochrome glyphs". No `flex` — it is as wide as its glyphs, which are
  // each a 48 dp square (`capsuleGlyph` below, §0.5's floor), so the capsule measures itself
  // rather than being told a width that would have to be kept in step with how many glyphs
  // it holds. That is what makes M2's Map and M3's Stats — and the view-toggle glyph
  // Calendar carries alongside them — additions rather than a re-measure.
  const actionCapsuleShape: ViewStyle = {
    ...capsuleBase,
    paddingHorizontal: ACTION_CAPSULE_PADDING,
  };

  // ---------------------------------------------------------------------------------------
  // The row grammar §0.6 gives the dive detail, and (M1d design pass) gives the form too:
  // "The form is the dive detail you can type into." Each of the four definitions below is
  // written ONCE here and read by both screens, rather than the form restating the detail
  // screen's values under its own names — which is exactly how the two came to speak
  // different visual languages for identical content in the first place. A form field that
  // needs a variant (an editable value has to be a `TextInput`, and a label has to be free
  // to wrap) derives it from the definition below rather than replacing it, so the
  // difference stays visible at the point it is made.
  // ---------------------------------------------------------------------------------------

  // §0.6's table row "Cluster label": Plex Mono 10.5, uppercase, +0.14 em (0.14 × 10.5 ≈
  // 1.5), muted. `detailClusterTitle` and the form's own `formGroupTitle` are the two call
  // sites — "*Conditions* and *Gas & cylinders* name the same groups on both screens and used
  // to carry two different treatments" (§0.6). Deliberately carries no margin: one of the two
  // is a block heading and the other sits in a flex row beside a disclosure state, and a
  // margin that suits one is wrong for the other.
  const clusterLabel: TextStyle = {
    fontFamily: fonts.mono,
    fontSize: 10.5,
    color: theme.fgMuted,
    textTransform: 'uppercase',
    letterSpacing: 1.5,
  };

  // What a screen calls itself: the form's "Log a dive" / "Edit dive", and Settings' own
  // title. Archivo SemiBold 20 in full ink — the largest type in the app that is not a
  // depth, which is what makes it read as the name of the thing rather than as part of it.
  // One definition rather than three, the same reasoning `noticeBanner` and `backControl`
  // above record: the call sites differ only in how they are placed (the form's and the
  // Dives list's each sit in a flex row beside a control; Settings' is a block and takes the
  // row inset directly), and none of them may quietly pick a different size.
  const screenHeading: TextStyle = {
    fontFamily: fonts['sans-semibold'],
    fontSize: 20,
    color: theme.fg,
  };

  // **The one screen title larger than every other** (`accountTitle`, the owner's pick of the
  // canvas's grouped option, 2026-11-16), and since #151 the mark's word on the web app's start
  // page, which the canvas draws at the same size as the sign-in title beside it.
  const largeTitle: TextStyle = {
    ...screenHeading,
    fontFamily: fonts['sans-bold'],
    fontSize: 28,
    lineHeight: 32,
    letterSpacing: -0.6,
  };

  // **How far below the safe area a screen's title begins** — the "ordinary heading padding"
  // §0.6 names, and the second half of `screenTopInset`'s rule rather than a spacing choice
  // of anyone's. Every root in the app composes that inset; this is what each of them then
  // puts between it and the first line of the page, so the form's, Settings' and the Dives
  // list's titles land on one line across the app.
  //
  // **One constant because the owner made it a requirement** (M1k): the Dives title sat a
  // whole pinned bar — 56 pt — below every other screen's, which he found by putting Dives
  // and Settings side by side. The form and Settings reach it through their scroll's own
  // `rowScrollContent` below; the Dives title carries it itself, since its scroll's content
  // padding has to stay at nothing (`listContent`). Two spellings of one distance is exactly
  // how the 56 pt gap became invisible, so there is one number and both read it.
  const SCREEN_HEADING_TOP = 4;

  // **How much air the Dives header's text keeps beside the floating capsule.** A distance
  // between two objects rather than one inside either, so it is its own number: a deliberate
  // near-duplicate of `searchDock`'s own 12 — the gap between the search field and the action
  // capsule on the search screen — and NOT a shared constant with it, because that one is a
  // flex `gap` between two capsules in a row and this is clearance from a floating shape to
  // text underneath it. §4.1's "a deliberate near-duplicate names its siblings"; sharing would
  // assert that restyling the search dock must move the Dives header, which nothing has decided.
  //
  // It is not zero, though §0.6 says the column stops "at the capsule's leading edge": at zero
  // the sheet's own three-digit example fits `128 dives · 96 h 12 min · deepest 41.2` on the
  // first line and orphans the `m`, which is the arithmetic being right about the wrong question
  // one more time. Text needs air from glass; 12 is what the app already gives it.
  const CAPSULE_CLEARANCE = 12;

  // **How far the Dives header's text column stops short of the screen's trailing edge** (§0.6,
  // M1m — the correction to M1l). The floating capsule's trailing edge sits at `CONTENT_INSET`
  // (`capsuleFloat`), so its LEADING edge is that plus its own width, and the header's text
  // stops one `CAPSULE_CLEARANCE` before that. The summary line then wraps under the capsule
  // instead of into it, which is what the owner's sheet draws.
  //
  // **Derived from the capsule, never typed.** `actionCapsuleWidth` above is the capsule's own
  // geometry summed; the 105 pt it currently returns appears nowhere. That matters twice: §3
  // expects a third glyph in this capsule, which widens it, and §0.5's 48 dp floor could move
  // under both. A hand-typed number here is the two-spellings-of-one-distance defect
  // `SCREEN_HEADING_TOP` and `CONTENT_INSET` were each written about — and this screen has now
  // been bitten by it twice.
  //
  // **The glyph count is the one part that is not derived**, because the capsule's glyphs are a
  // prop (DivesScreen.tsx's `capsuleActions`) and a scheme-only sheet cannot read a render.
  // DivesScreen.test.tsx closes that by counting the glyphs the screen actually renders and
  // requiring this inset to clear a capsule of that many — so §3's third glyph fails here rather
  // than arriving as a header line back under the glass.
  const DIVES_CAPSULE_GLYPHS = 2;
  const DIVES_HEADER_TRAILING_INSET =
    CONTENT_INSET + actionCapsuleWidth(DIVES_CAPSULE_GLYPHS) + CAPSULE_CLEARANCE;

  // **The same clearance for the Map tab's header**, for its own capsule: the magnifier (#160), *Show
  // where I am* (#159) and the button that opens the sheet of what the map shows (#113) — three layer
  // switches from M3e until then. Derived from the count, never typed, for the reason
  // `actionCapsuleWidth` exists; the day the capsule gains a glyph, only this number moves.
  const MAP_CAPSULE_GLYPHS = 3;
  const MAP_HEADER_TRAILING_INSET =
    CONTENT_INSET + actionCapsuleWidth(MAP_CAPSULE_GLYPHS) + CAPSULE_CLEARANCE;
  // **A map pointed at one place has no magnifier** (#160), so its header has a glyph's width more. It
  // keeps its *Directions* row, and a line folded for a glyph that is not there would only push it down.
  const FOCUSED_MAP_CAPSULE_GLYPHS = 2;
  const FOCUSED_MAP_HEADER_TRAILING_INSET =
    CONTENT_INSET + actionCapsuleWidth(FOCUSED_MAP_CAPSULE_GLYPHS) + CAPSULE_CLEARANCE;

  // The row the dive form's heading sits in: the heading alone. The form used to share this
  // line with a Logged/Planned control and the Dives list with its search/`+` capsule; the
  // control went with planned dives (#40) and the capsule floats over the list beside
  // `divesTitle` now (`capsuleFloat`), so this row has no trailing control to space apart.
  const headingRow: ViewStyle = {
    flexDirection: 'row',
    alignItems: 'center',
  };
  // A title that shares its line with a control (the map sheet's name beside its close
  // control). `flex: 1` so a longer heading wraps rather than squeezing the control off the
  // row — §0.5's "Czech runs 20–30 % longer than English", the same requirement `tripTitle`
  // and `formFieldLabel` answer the same way. A title with nothing beside it (`divesTitle`,
  // `settingsHeading`, `formHeading`) takes plain `screenHeading` instead: there is nothing
  // on its line to be squeezed, and `flex: 1` on a block child would be a claim about a row
  // it is not in.
  const headingTitle: TextStyle = {
    ...screenHeading,
    flex: 1,
  };

  // A row's leading half (§0.6: "Label at the leading edge in Archivo 15 muted — the detail
  // screen's own row label"). Archivo, not mono: §0.2 splits the two faces on content, and a
  // field's NAME is not a data figure however numeric its value turns out to be.
  const rowLabel: TextStyle = {
    fontFamily: fonts.sans,
    fontSize: 15,
    color: theme.fgMuted,
  };
  // A small word about a row, in the row's trailing slot — muted mono 11, the treatment a dive
  // number wears in §0.6's type table. Two say it: the cleared tag (`formFieldCleared`) and
  // the *New dive site* page's *from this dive* (`formFieldCaption`, issue #19). One definition,
  // so the two cannot come apart into two sizes of the same aside.
  const rowTag: TextStyle = {
    fontFamily: fonts.mono,
    fontSize: 11,
    color: theme.fgMuted,
  };
  // **A row on the form's hairline** — §0.5's 48 floor, the column's inset and the rule on the
  // row's top edge (`formField` below records why the top edge, and why no vertical padding).
  // Hoisted for the item page's actions (#58), which the board draws on the same line as the
  // field rows above them, so the two cannot drift into two hairlines. `satisfies` rather than a
  // `ViewStyle` annotation keeps the literal shape `formField` had, which unexpectedGraphics.test
  // hands to an `Image` as an ordinary style.
  const hairlineRow = {
    minHeight: 48,
    justifyContent: 'center',
    paddingHorizontal: CONTENT_INSET,
    borderTopWidth: 1,
    borderTopColor: theme.border,
  } satisfies ViewStyle;
  // The line a row's label and value share (`formFieldRow`), and the one a label shares with a mark or a
  // control alone (`formFieldLine`).
  const fieldRow: ViewStyle = {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  };
  // **A muted mono aside of a line or two** — mono 11.5 on a 16 line: what the app says about a
  // value it filled in (the *On this dive* set's Night caption, #63) and what an action on the
  // item page does (#58). One definition, two keys.
  const monoAside: TextStyle = {
    fontFamily: fonts.mono,
    fontSize: 11.5,
    lineHeight: 16,
    color: theme.fgMuted,
  };
  /**
   * **The dive detail's cards** — "Show on map" (issue #3) and §0.4's profile — share one frame:
   * a `surface` fill, radius 12, standing on the app's column with 14 beneath it before the next
   * thing begins (the canvas's `padding: 0 16 14` around each).
   *
   * They are the only filled things on the screen, and that is what the fill is for: the rows
   * below are facts on the screen's own ground, and a card is an object you can act on or read
   * as a whole. What each holds is its own business, so each composes this with its own inner
   * padding and layout.
   */
  const detailCardFrame: ViewStyle = {
    marginHorizontal: CONTENT_INSET,
    marginBottom: 14,
    borderRadius: 12,
    backgroundColor: theme.surface,
  };
  /**
   * **A card that holds a place** — a glyph, a line of words, and the coordinates muted under
   * them. Two controls draw one: *Show on map* (issue #3, `detailMapCard`) — `MapCard`, on the dive
   * detail and, since issue #21, a site's and a centre's pages too — and the *New dive site / New
   * dive centre* page's position card (issue #19, `newPlacePositionCard`; *Set position* since
   * #162), which the spec asks to look the same. Hoisted so they are one definition rather than two
   * that agree today; the canvas's 56 is the height it gives every such card.
   */
  const placeCard: ViewStyle = {
    ...detailCardFrame,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 56,
    paddingVertical: 12,
    paddingHorizontal: 16,
  };
  const placeCardText: ViewStyle = {
    flex: 1,
    gap: 2,
  };
  const placeCardTitle: TextStyle = {
    fontFamily: fonts['sans-medium'],
    fontSize: 15,
    color: theme.fg,
  };
  const placeCardMeta: TextStyle = {
    fontFamily: fonts.mono,
    fontSize: 11.5,
    color: theme.fgMuted,
  };
  // The ring and a control's word, side by side (`ActLabel`, #153); a pill takes a closer gap.
  const PILL_RING_GAP = 8;
  const actLabelRow: ViewStyle = {
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  };
  /**
   * **A 36 tall outlined pill inside §0.5's 48 dp box** — `mapAction`'s "small visible control,
   * generous hidden target", which the pill sweep in styles.test.ts holds every `XPill` to. The
   * site picker's *Near me* drew it first (issue #19, gone with #161), then the *New dive site*
   * page's *+ Add a name* (issue #31), which the canvas draws as the same pill, and the shared act
   * pill (`OutlinePill`, #5). Hoisted so they are one definition. Fully rounded with a hairline
   * outline; the label is a control's, in Archivo Medium.
   */
  const outlinePillBox: ViewStyle = {
    minHeight: 48,
    minWidth: 48,
    justifyContent: 'center',
  };
  const outlinePill: ViewStyle = {
    minHeight: 36,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: theme.border,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
  };
  const outlinePillLabel: TextStyle = {
    fontFamily: fonts['sans-medium'],
    fontSize: 13.5,
    color: theme.fg,
  };
  /**
   * A dive's number as a label above its site (§0.6's table: "Plex Mono 11, muted, above the
   * site name — a label, not a headline"). One definition because two places say it: the dive
   * row, and since issue #3 the dive detail's hero, which the canvas draws as that row at detail
   * scale.
   */
  const diveNumberLabel: TextStyle = {
    fontFamily: fonts.mono,
    fontSize: 11,
    color: theme.fgMuted,
    letterSpacing: 0.4,
  };

  // The same row label in **full ink**, for the two kinds of row in Settings that are not settings:
  // a certification's name, and a hub row's name (§3's "account & sync" row, before #163 made
  // every section one). §0.6: "Ink versus muted ink is the
  // only lever", which it already spends this way twice (`detailActionLabel` over
  // `detailBackLabel`, the dive tag's ink over a trip's muted one). "Units" and "Dives before
  // Ponor" are fixed words naming a setting and are muted; these two are not.
  //
  // `flexShrink: 1` for the reason `formFieldLabel` records: §0.5's "Czech runs 20–30 %
  // longer", and a long label must wrap rather than truncate.
  /**
   * A row's second line on Settings — §0.6's row metadata, which is what both of this
   * screen's lists put there: "Plex Mono 11.5 · time · duration · rating, middot-separated".
   * Mono because it is almost entirely figures (§0.6: "Figures in mono, names in sans"),
   * which is also why it is not `captionText` — that is a sentence in Archivo explaining what
   * a row does, and this is data about the row.
   *
   * Leading, under the name, in the slot §0.6 gives a field's second line — not trailing in
   * the value column, where a two-cylinder summary would wrap into a two-word-wide ribbon
   * beside a name that had been squeezed to make room for it.
   *
   * **One definition, two callers** (M3b, when §3's certification wallet became the second
   * list of the diver's own rows on this screen). It was the cylinder summary's own object
   * literal; a second copy for the wallet would have been §4.1's defining defect in the one
   * place this file's own header warns about it.
   */
  const settingsRowMeta: TextStyle = {
    fontFamily: fonts.mono,
    fontSize: 11.5,
    color: theme.fgMuted,
    lineHeight: 17,
  };

  /**
   * A sentence standing where a section's rows would be — "you have none yet", or "they could
   * not be read", which are different sentences and must not be confused (the `error` field on
   * `useCertifications` exists for exactly that).
   *
   * `captionBlock`'s treatment — a sentence under a heading, leading, no box — without the top
   * padding it does not need here, since there is no row above it for it to clear.
   */
  const settingsSectionNote: ViewStyle = {
    paddingHorizontal: CONTENT_INSET,
  };

  const settingsRowInk: TextStyle = {
    ...rowLabel,
    color: theme.fg,
    flexShrink: 1,
  };
  // The same words in the muted ink, for what on a Settings list is there but not in use: the
  // *Retired · n* fold and the retired items it opens onto (#58). One definition, two keys.
  const settingsRowMuted: TextStyle = {
    ...settingsRowInk,
    color: theme.fgMuted,
  };

  // A row's trailing half, in the two faces §0.2 splits on content — "Figures in mono, names
  // in sans" (§0.6). Which one a given field takes is decided EXPLICITLY at each call site,
  // on both screens (`Field.mono` on the detail, `FormField`'s own `mono` prop on the form),
  // never inferred from the value's type or from the keyboard the field asks for: a new field
  // must not be able to pick up the wrong face silently.
  const rowValue: TextStyle = {
    textAlign: 'right',
    fontSize: 15,
    color: theme.fg,
  };
  const rowValueMono: TextStyle = {
    ...rowValue,
    fontFamily: fonts.mono,
    fontVariant: ['tabular-nums'],
  };
  const rowValueSans: TextStyle = {
    ...rowValue,
    fontFamily: fonts.sans,
  };
  /**
   * The same slot in muted ink — a row's value column while it is **not yet an answer**.
   *
   * **A placeholder and an answer must not look alike** (M1f's rule), and §0.6 leaves exactly
   * one lever for saying so: "ink versus muted ink is the only lever". Two rows on Settings
   * need it and each is a different flavour of "no answer yet" — the location row before the
   * permission has been read, and an export row while its file is being prepared — so it is
   * one definition here rather than the same three properties written twice.
   */
  // The value half of a catalogue fact row: it may shrink, takes the width the label leaves, and
  // wraps onto more lines, still right-aligned (`rowValue`'s own `textAlign`).
  const factValueFill: TextStyle = { flex: 1, flexShrink: 1 };
  const rowValueSansMuted: TextStyle = {
    ...rowValueSans,
    color: theme.fgMuted,
  };

  // The form's inset is `CONTENT_INSET` at the top of this function, like every other screen's
  // — see that constant for why there is only one number now. What is still the FORM's own
  // decision, and is why this note stays here, is *which node carries it*: every row-level
  // child of the ScrollView (each field, each group header, the heading row) rather than the
  // ScrollView's own contentContainer. That is what makes a field's hairline and its focus
  // fill span the full width the way a dive row's do — §0.6, "a hairline on each row's top
  // edge, the same rule dive rows follow" — which they now do at the same width as well as by
  // the same rule.

  // What a field puts UNDER its label/value row — the option chips, the notes box, and §2.3's
  // autocomplete list, which §0.6 positions there — owns the clearance
  // between itself and the NEXT row's hairline. The row above it deliberately has no vertical
  // padding of its own: it is `minHeight: 48` with its input stretched to match, so the row IS
  // the tap target (§0.5), and padding there would leave the input short of the floor while
  // the row itself met it.
  const FIELD_EXTRA_CLEARANCE = 12;

  /** Between a carried value's return mark and the value (#156): the mark reads as the value's, not
   * the label's, on a place row, a typed row and a cylinder alike. */
  const CARRIED_MARK_GAP = 8;

  // **How far the focused field's card stands in from the screen edge** (2026-11-14, the
  // design canvas: a white card 8 in from each side, radius 12). The card's own padding is the
  // same 8, so its contents land on `CONTENT_INSET` exactly — focusing a field draws the card
  // around the label and value without moving either a point, which is the one property a focus
  // treatment must have on a row the diver's thumb is already on.
  const FOCUS_CARD_INSET = 8;

  // The suggestion row's name — Archivo Medium 16 in full ink, the canvas's own treatment and
  // the weight a dive row gives a site. One definition, because the picker's rows and its *Selected*
  // card and the two directories' rows (#182) wear it too.
  const suggestionName: TextStyle = {
    fontFamily: fonts['sans-medium'],
    fontSize: 16,
    lineHeight: 20,
    color: theme.fg,
  };
  // The muted line under such a name — what the diver has done there, or where the place lives
  // ("4 dives · last 18 kvě 2026", "community · HR", "on this phone only"). Mono 11.5 muted, a
  // dive row's own metadata treatment (§0.6's type table). One definition for the form's
  // suggestion rows, the picker's rows, the two directories' rows (#182) and the form's Site and
  // Centre caption, so lines of one kind cannot drift into several sizes.
  const nameMeta: TextStyle = {
    fontFamily: fonts.mono,
    fontSize: 11.5,
    color: theme.fgMuted,
  };

  // **How wide a line of prose is allowed to get** (M1l, the owner: *"the text lines should
  // not go for full width"*). The first-run screen is the only place in Ponor that sets running
  // prose at all — every other screen is rows, labels and figures — and left to the column it
  // ran edge to edge, which at 402 pt is a line long enough that the eye loses its place
  // returning to the left margin. This is the typographic measure that stops it.
  //
  // **A max, and in points**, which is what makes it a measure rather than a layout: a narrower
  // phone simply uses the width it has and nothing overflows, while a tablet — where the empty
  // logbook renders full-bleed, before the wide layout's split — keeps a readable column
  // instead of a 900 pt line. A percentage would do the opposite of both.
  //
  // **Not hand-inserted line breaks**, which is the version this rules out: §0.5 has Czech
  // running 20–30 % longer, so a break placed to look right in English lands mid-phrase in
  // Czech, and the same is true of every language i18next adds after it (§4).
  const PROSE_MEASURE = 320;

  // The rating's two geometries on the form, named rather than typed into three styles,
  // because a third value is *derived* from the difference between them — see
  // `formRatingRow`, which cancels the leading slack this pair creates. Written as constants
  // so that changing the dot or the target moves the row's own offset with them; two literals
  // and a hand-computed `-15` are the same rule in two places, which is §4.1's defect.
  const RATING_DOT_FIELD_SIZE = 18;
  const RATING_TARGET_SIZE = 48;

  // One unit of the RMV sparkline's height (`rmvSparkCell`/`rmvSparkBar` far below, and
  // `RMV_SPARK_STEPS` at the top of this file for why a bar is drawn in units at all). Named
  // for the same reason the pair above it is: the track's height is `RMV_SPARK_STEPS` of
  // these, and a track written as its own number is one edit from clipping the tallest bar.
  const RMV_SPARK_CELL = 3;

  // A scrolling column of §0.6 rows — the dive form, and now Settings, which is the same
  // grammar asking about the app instead of about a dive. One definition rather than two,
  // so the two screens cannot drift on how far their first row sits from the heading above
  // it. `paddingTop: 4` is the trim `formScrollContent` already recorded (a back control's
  // or heading's own 48 dp floor leaves ~17 px of slack, and a second 20 on top read as a
  // gap nothing asked for); `paddingBottom` clears the form's fixed footer, and on Settings
  // is simply the room a last row wants above the tab bar.
  // What a tab label is made of, minus its ink. Two bars now render one — the device's
  // native one and the browser's JS one (`(tabs)/_layout.tsx` and `_layout.web.tsx`) — and
  // they take their colour through different mechanisms: the native bar wants the resting
  // ink baked into the style, while the JS navigator supplies it as a tint prop and would
  // be overridden by a `color` here (see `webTabBarLabel` below). The face and the size are
  // the same rule either way, so they are written once and the two keys differ only in the
  // one thing that genuinely differs.
  const tabBarLabelType: TextStyle = {
    fontFamily: fonts['sans-medium'],
    fontSize: 11,
  };

  // The app's ground, under two names. One definition rather than two literals, the same
  // reasoning `noticeBanner` above records: `screen` and `wideScreen` are the roots of every
  // screen in the app, they must paint the same ground and fill the same way, and each says
  // at its own definition what makes it a distinct name (what the call site adds on top,
  // §4.1's "a deliberate near-duplicate names its siblings").
  //
  // **There were three until M1k**: the Dives screen had a `divesScreen` of its own, whose
  // entire reason for existing was that its call site composed NO top inset — the pinned bar
  // under it spent that clearance instead. The bar is gone and that screen's root now
  // composes exactly what the other five compose, so the third name had nothing left to
  // distinguish it and was deleted rather than left as a second spelling of `screen`.
  const screenGround: ViewStyle = { flex: 1, backgroundColor: theme.bg };

  // A list with the thing it opens beside it: the Dives list and the admin area's, each at its width.
  const listColumn: ViewStyle = {
    borderRightWidth: 1,
    borderRightColor: theme.border,
  };

  /**
   * **The page's one measure** (#143, §0.6): 640 in the middle of any pane wider than that, and the
   * whole width of a narrower one, so a phone never sees it. It goes on what a screen's root HOLDS
   * and never on the root, and on a scroll view's content and never on the scroll view: the page
   * stays as wide as its pane, so a wheel beside the column still scrolls it.
   * `pageColumnParity.test.ts` reads every screen for it. A style with a margin of its own cannot
   * wear it (100 % and a margin overflow) and stands in a `pageColumn` view instead.
   */
  const pageColumn: ViewStyle = { width: '100%', maxWidth: PAGE_COLUMN, alignSelf: 'center' };

  const rowScroll: ViewStyle = { flex: 1 };
  // **The shared part only, and the bottom is deliberately not in it** (M1h). This carried
  // `paddingBottom: 40` while it served both the form and Settings, and one number could
  // never have been right for both: the form's scroll is a SIBLING ABOVE `formFooter`, which
  // spends `insets.bottom + 24` itself, so 40 there is internal spacing and the device's edge
  // is somebody else's problem; Settings' scroll is the last child of its root and runs to the
  // bottom of the display, where 40 is 43 pt short of what a screen under the tab bar reports
  // and the last row scrolls under the glass. The top and the gap ARE one rule — the two
  // screens are the same column of §0.6 rows — so they stay here, and each alias states what
  // it meets at its own end (`formScrollContent`, `settingsContent` below).
  const rowScrollContent: ViewStyle = {
    ...pageColumn,
    // `SCREEN_HEADING_TOP` above, not a 4 of its own: what this padding actually decides is
    // where the screen's title sits under the safe area, and the Dives list has to land on
    // the same line without sharing this style.
    paddingTop: SCREEN_HEADING_TOP,
    gap: 20,
  };
  // **The same column for a `FlatList` of rows, with no `gap`** (#169, #182). Each row is a child of a
  // list's content, so a gap there falls between every row and lifts its hairline off the row above.
  const rowListContent: ViewStyle = { ...pageColumn, paddingTop: SCREEN_HEADING_TOP };

  // **The two definitions the catalogue's four screens share** (M3c wrote them for a centre's
  // page and directory; M3f gave a site's the same pair and hoisted them here rather than
  // copying them). Everything else those screens use is already a shared row type; these two are
  // the only shapes they invented, so a second copy of either is the drift §4.1 opens with — and
  // an invisible one, since two pages differing by a point of padding is not something a gate
  // could catch.
  //
  // The summary line under a catalogue row's name — `formatSiteSummary`'s "3 dives · deepest
  // 18.2 m · 18–24 °C", the same sentence the Map tab's own sheet carries about a place, and the
  // directory's count line. `divesSummary`/`mapSummary`/`mapSheetSummary`'s treatment: a muted
  // mono line of figures hanging under a title, which §0.6 refuses to give a second size or ink
  // to. It carries no trailing cap, unlike the two header lines, because nothing floats over
  // these screens — the cap is a clearance from a capsule, and a screen with no capsule has
  // nothing to clear.
  //
  // **No colour, and the `deepest` in it is why that is a rule**: an aggregate over the dives at
  // a place is a claim no single band is true of (§0.6's own argument for the Dives header, and
  // §10 has now ruled it three times).
  const catalogueSummaryGap = 8;
  const catalogueSummary: TextStyle = {
    fontFamily: fonts.mono,
    fontSize: 11.5,
    color: theme.fgMuted,
    paddingHorizontal: CONTENT_INSET,
    paddingBottom: catalogueSummaryGap,
  };
  /** A text style without its own side inset, for a place already inside a column. */
  const omitPaddingHorizontal = ({ paddingHorizontal: _inset, ...rest }: TextStyle): TextStyle => rest;
  // A place's description, first under its page's own lines (#31) — the canvas's 16/23 paragraph
  // in full ink, a new value recorded in §0.6. Newlines are the diver's own and no line cap is
  // set: the text is theirs to read whole.
  const catalogueDescription: TextStyle = {
    fontFamily: fonts.sans,
    fontSize: 16,
    lineHeight: 23,
    color: theme.fg,
    paddingHorizontal: CONTENT_INSET,
    paddingTop: 4,
    paddingBottom: 16,
  };
  // A named group on any of the four — a centre page's *Contact* and *Services*, a site page's
  // *The site*, either page's own dives (`PlaceDivesSection`), and a directory's own heading. `settingsSectionTitle`'s composition of `clusterLabel`, which is
  // §0.6's one treatment for a group header wherever it appears. **`paddingTop` where
  // `settingsSectionTitle` has none, and it was found by looking.** On Settings a section heading
  // always follows a row, so the row's own hairline and height give it air; here the first
  // heading lands directly under the muted summary line, and at 4 pt apart the two read as one
  // block rather than as a figure and the structure beneath it.
  const catalogueSectionTitle: TextStyle = {
    ...clusterLabel,
    paddingHorizontal: CONTENT_INSET,
    paddingTop: 12,
    paddingBottom: 8,
  };

  // **One place in either directory** (#182): the board's row for #93's strip 8, at least 56 with
  // the second line 3 under the name. The picker's row (`pickerRow`) is the taller 64, because it
  // carries a figure or a glyph beside the name.
  const directoryRow: ViewStyle = { ...hairlineRow, minHeight: 56, gap: 3, paddingVertical: 10 };

  // **One line of the site and centre picker** (issue #19): the canvas's 64 tall row with the
  // hairline on its top edge, the name over its meta leading and a figure or a glyph trailing — the
  // inline suggestion row's design (`formSuggestion`) at the height the canvas gives a list you
  // scroll rather than glance at. Hoisted (#161) because the list's short action rows are the same
  // row at 48.
  const pickerRowShape: ViewStyle = {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: CONTENT_INSET,
    borderTopWidth: 1,
    borderTopColor: theme.border,
  };

  return StyleSheet.create({
    // Every screen's root: the app's ground, and the flex that lets its content fill.
    //
    // **`paddingTop` is deliberately absent**, and composed in at the call site from
    // `screenTopInset(insets.top)` — see that function for why the top clearance is read off
    // the device rather than written here. A static number here would be a second answer to
    // the question that function owns, and it was: 48, which is inside the safe area on an
    // island phone. Absent rather than floored at the app's minimum, so a root that forgets
    // to compose it lands its content under the clock instead of quietly looking a little
    // tight — the failure is the visible kind.
    screen: screenGround,
    pageColumn,
    // M1c task 11, DESIGN.md §0.6 rev 5: the Dives screen's search field used to live here
    // — a bordered/filled box at the TOP of the screen (`searchInput`, `searchBarCollapse`,
    // `searchBarHidden`; `git log` has them) — until it moved to a floating capsule at the
    // BOTTOM, beside the "+". Its replacement is `searchCapsuleGlass`/`searchCapsulePlain`/
    // `searchCapsuleInput` below, plus `floatingRow`/`floatingRowHidden` further down for
    // the positioning/collapse the old wrapper styles used to own. Removed rather than kept
    // alongside the new ones: nothing references them any more, and the top-of-screen shape
    // they describe (hairline border, no shadow) is the opposite of what rev 5 actually
    // asks for now.
    // SearchCapsule.tsx's own root when the device has Liquid Glass
    // (`isLiquidGlassAvailable()` — expo-glass-effect) — `capsuleShape` above, undecorated:
    // GlassView supplies its own translucent material natively, so adding a
    // `backgroundColor` here would paint over it.
    searchCapsuleGlass: {
      ...searchCapsuleShape,
    },
    // SearchCapsule.tsx's root everywhere else — every pre-26 iPhone and all of Android,
    // "the common case, [which] must look deliberate rather than degraded" (DESIGN.md
    // §0.6). Same `capsuleShape` as the glass version above, plus the one thing GlassView
    // was supplying natively: an opaque fill, so this reads as a deliberate flat capsule
    // rather than a glass capsule that failed to render.
    searchCapsulePlain: {
      ...searchCapsuleShape,
      backgroundColor: theme.surface,
    },
    // ActionCapsule.tsx's two materials, chosen exactly as the search capsule's pair above
    // is (`isLiquidGlassAvailable()`, never a static platform check) and for the same
    // reason: real Liquid Glass where the OS has it, and everywhere else the identical
    // shape in an opaque `surface` fill, which "must look deliberate rather than degraded"
    // (§0.6). The glass variant carries no fill, since GlassView supplies its own material.
    actionCapsuleGlass: {
      ...actionCapsuleShape,
    },
    actionCapsulePlain: {
      ...actionCapsuleShape,
      backgroundColor: theme.surface,
    },
    // One glyph's tap target inside the action capsule — 48 x 48, §0.5's floor as a real
    // box rather than `hitSlop`. The capsule exists to hold these and nothing else, so the
    // target can simply BE the size it needs, and two of them side by side are what give the
    // capsule its width. `clearFieldControl` below is the same answer for the same question
    // one screen over; the form's clear used to reach the floor through slop instead, and
    // that style records at length what an invisible target cost when it did.
    //
    // A square, not a circle: the ink is the glyph, and a rounded fill behind it would be a
    // second object competing with the capsule that already surrounds it.
    capsuleGlyph: {
      width: CAPSULE_GLYPH,
      height: CAPSULE_GLYPH,
      alignItems: 'center',
      justifyContent: 'center',
    },
    // **What a glyph that reports a state is drawn in** (M3e). The Map tab's capsule stopped
    // being a row of triggers when §3's layers became a filter: each glyph is now a switch, and
    // §0.1 leaves exactly one lever for "this one is chosen" — `selectedFill`'s inverted ink,
    // the same pair the form's option chips and **the map's own selected mark** already use. That last one is why it is inversion here rather than a
    // muted/full ink pair: the capsule is this map's legend, and a switched-on glyph and a
    // selected mark being drawn the same way is the point rather than a coincidence.
    //
    // It is a pill inside the 48 dp box rather than the box itself, which is the note above
    // answered rather than contradicted: a square fill would meet the capsule's rounded ends
    // with corners, and the 4 dp it is inset by is `ACTION_CAPSULE_PADDING` — the same air the
    // capsule already keeps at its own ends. The box stays 48 and stays the tap target.
    capsuleGlyphInk: {
      width: CAPSULE_GLYPH - ACTION_CAPSULE_PADDING * 2,
      height: CAPSULE_GLYPH - ACTION_CAPSULE_PADDING * 2,
      borderRadius: (CAPSULE_GLYPH - ACTION_CAPSULE_PADDING * 2) / 2,
      alignItems: 'center',
      justifyContent: 'center',
    },
    capsuleGlyphInkSelected: selectedFill,
    // The hairline between two glyphs in one capsule. Without it the capsule reads as one
    // control with two decorations rather than as two buttons — a real risk now that the
    // `+` has given up the 60 dp circle that used to say "this is the button" on its own
    // (§3: "the `+` ... stops being big"). `border`, the same hairline every seam in the
    // app is drawn in, and short of the capsule's full height so it separates without
    // cutting the shape in two.
    capsuleDivider: {
      width: CAPSULE_DIVIDER,
      height: 20,
      backgroundColor: theme.border,
    },
    // The capsule's TextInput. No border, background, or minHeight of its own — unlike the
    // old top-of-screen `searchInput` this replaces, all three now belong to whichever of
    // `searchCapsuleGlass`/`searchCapsulePlain` above contains it. `fontFamily: fonts.sans`
    // and `color`/size carried over unchanged from that field's own (already
    // review-settled) text treatment: DESIGN.md §0.2 draws the type split on content, not
    // on the box around it, and this is still typed UI text, not data.
    searchCapsuleInput: {
      flex: 1,
      padding: 0,
      fontFamily: fonts.sans,
      fontSize: 12.5,
      color: theme.fg,
    },
    // The Dives list's contentContainer, and it is **empty on purpose** — a record of two
    // absences rather than a style with nothing to say. Neither may quietly come back.
    //
    // **No `paddingTop`, and M1k is the second arrangement to need that said.** The capsule
    // floats over this list again (`capsuleFloat` below) — but it floats BESIDE the
    // large title, in the space a five-letter heading leaves empty at the trailing edge, not
    // above it. So there is still nothing overhead for the first row to clear. It carried 60
    // — the capsule's 48 plus the gap under it — the first time the capsule floated, when it
    // sat over the top of the content rather than beside its first line; a list that took
    // that back would open with a 60 px hole above its title and would push the title down
    // by exactly the height this arrangement exists to give back.
    //
    // **No `paddingBottom`:** composed at the call site from `screenBottomInset(insets.bottom)`
    // (M1h). It was 24, described here as "a last row's breathing room above the tab bar" —
    // which is exactly the claim it could not keep: a screen inside `(tabs)` reports 83, so
    // the last dive row ended 59 pt INSIDE the bar and scrolled under the Liquid Glass with
    // its site name cut mid-word and its duration line lost entirely. Seen on the device,
    // once the logbook had enough dives to scroll; the branch that shows it is the one every
    // returning diver sees, and nothing in 1400 tests could.
    listContent: pageColumn,
    // DivesScreen's wide (tablet) layout (DESIGN.md §3, useWideLayout.ts). Replaces `screen`
    // as the outer wrapper only on that branch — `flexDirection: 'row'` is the one thing it
    // adds. It carries no top inset: the list column and the detail pane's own `screen` each
    // compose theirs from `screenTopInset`, one per column, so a padding here would stack a
    // second one over the detail pane (see `wideListColumn`).
    wideScreen: { ...screenGround, flexDirection: 'row' },
    // Fixed-width list column (task brief: "the list sits at a fixed column width"). Wide
    // enough for a row's number/site/depth to read comfortably without crowding the detail
    // pane out — the same width iPad split views commonly give a master column.
    //
    // **No `paddingTop`**, and composed at the call site from `screenTopInset(insets.top)`
    // exactly as `screen` next door is — the column is this layout's list root, so it asks
    // the device the same question every other root asks (M1k; the pinned bar it used to
    // begin with asked it instead, and before that the column carried the app's flat 48).
    // The two columns line up by construction rather than by two numbers happening to agree:
    // this one and the `DiveDetailScreen` in the pane beside it ask one function, so an
    // iPad's 24 pt inset floors to 48 on both sides and any future device moves both.
    wideListColumn: { ...listColumn, width: LIST_WIDTH },
    // The same column in a window that is not wide: the list is the page. And the dive over it, when
    // the window stopped being wide with one open (#143): over, not instead, so the list is still
    // laid out underneath and keeps its place.
    listAlone: { flex: 1 },
    diveOverList: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
    // The detail pane beside it. No padding of its own: the embedded DiveDetailScreen
    // supplies its own root (`screen`, plus the `screenTopInset` it composes in) regardless
    // of whether it's routed to full-screen or embedded here, so this column just has to get
    // out of the way and let that happen — adding padding here too would stack a second top
    // inset under the first and misalign the detail content against the list beside it.
    wideDetailColumn: {
      flex: 1,
    },
    // The root layout's row (#143): the rail, when the window has one, and the pages in the rest.
    windowRow: { ...screenGround, flexDirection: 'row' },
    windowPages: { flex: 1 },
    // ── The two rails: the app's own (`AppRail`, #143) and the admin area's (`AdminRail`, #56), which
    // draw one column in one hand. Grey steps and ink only: §0.1 spends colour on depth, so the
    // selected row is a step off the ground, never a hue. Their clearances are the device's and
    // are composed at the call site, as `screen`'s top is.
    rail: {
      width: RAIL_WIDTH,
      borderRightWidth: 1,
      borderRightColor: theme.border,
      paddingHorizontal: 12,
      backgroundColor: theme.bg,
      // What is wider than a rail on its way to the glyphs is cut by it, and never lies over the page.
      overflow: 'hidden',
    },
    // The window between 600 and 1,099, and the rail folded by hand: glyphs alone, each on a 48 square.
    railNarrow: { width: RAIL_NARROW_WIDTH, paddingHorizontal: 11 },
    // The app's name, in the line the page's own title stands in beside it.
    railBrand: {
      minHeight: 48,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingLeft: 12,
      marginBottom: 12,
    },
    railBrandLow: { marginBottom: 4 },
    // A window with no room for the whole rail beside a page: the glyphs' width is kept for it and the
    // rail lies over the page when it opens, above the sheets' own scrim.
    railPlace: { width: RAIL_NARROW_WIDTH },
    railOver: { position: 'absolute', left: 0, top: 0, bottom: 0, zIndex: 2 },
    railScrim: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, zIndex: 1, backgroundColor: theme.scrim },
    railScrimPress: { flex: 1 },
    // The fold alone, and while the rail is moving: at the rail's right edge, which
    // is the middle of it once it is folded, so the glyph rides the edge to its place.
    railBrandNarrow: { justifyContent: 'flex-end', paddingLeft: 0 },
    railTitleMoving: { position: 'absolute', left: 12 },
    // §0.5's 48 floor, where the canvas draws 44.
    railFold: { width: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
    // The rows scroll and *New dive* does not: in a low window both are still there to press.
    railScroll: { flex: 1 },
    railRowNarrow: { justifyContent: 'center', paddingHorizontal: 0 },
    railNewDiveNarrow: { paddingHorizontal: 0 },
    // The plus over the words it trades places with.
    railNewDivePlus: { position: 'absolute' },
    // ── The admin area (#56), web only: rail 220 · list 360 · item in the rest, each scrolling on
    // its own. Top clearance is composed at the call site, as `screen`'s.
    adminScreen: { ...screenGround, flexDirection: 'row' },
    adminRail: { paddingBottom: 20, justifyContent: 'space-between' },
    railHead: { paddingHorizontal: 12, paddingTop: 8, paddingBottom: 18, gap: 2 },
    railTitle: {
      fontFamily: fonts['sans-bold'],
      fontSize: 16,
      letterSpacing: -0.2,
      color: theme.fg,
    },
    adminRailKicker: clusterLabel,
    railRows: { gap: 4 },
    // §0.5's 48 dp floor, where the board draws 44.
    railRow: {
      minHeight: 48,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      paddingHorizontal: 12,
      borderRadius: 12,
    },
    railRowSelected: { backgroundColor: theme.surface },
    // `flexShrink`: at a large text size a word wraps and its row grows (§0.5), inside the rail's width.
    railRowLabel: {
      flexShrink: 1,
      fontFamily: fonts.sans,
      fontSize: 15,
      color: theme.fgMuted,
    },
    railRowLabelSelected: {
      flexShrink: 1,
      fontFamily: fonts['sans-medium'],
      fontSize: 15,
      color: theme.fg,
    },
    adminRailRowCount: {
      marginLeft: 'auto',
      fontFamily: fonts.mono,
      fontSize: 11.5,
      color: theme.fgMuted,
    },
    adminRailBack: { gap: 10 },
    adminRailBackLabel: {
      fontFamily: fonts.sans,
      fontSize: 14,
      color: theme.fgMuted,
    },
    adminList: { ...listColumn, width: 360 },
    adminItem: { flex: 1 },
    adminActionBar: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
      padding: 12,
      borderTopWidth: 1,
      borderTopColor: theme.border,
      backgroundColor: theme.bg,
    },
    adminDialogScrim: {
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: theme.scrim,
    },
    adminDialog: {
      width: 500,
      maxWidth: '90%',
      borderRadius: 16,
      backgroundColor: theme.sheet,
      padding: 24,
      gap: 14,
    },
    adminDialogTitle: {
      fontFamily: fonts['sans-semibold'],
      fontSize: 19,
      lineHeight: 24,
      letterSpacing: -0.3,
      color: theme.fg,
    },
    adminDialogText: {
      fontFamily: fonts.sans,
      fontSize: 14.5,
      lineHeight: 21,
      color: theme.fg,
    },
    adminDialogActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, paddingTop: 4 },
    // A mark on a list row: a quiet outlined pill, words not colour (*Listed word*, *Trusted*…).
    adminPill: {
      alignSelf: 'flex-start',
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 999,
      paddingHorizontal: 8,
      paddingVertical: 2,
    },
    adminPillText: {
      fontFamily: fonts.mono,
      fontSize: 10.5,
      color: theme.fgMuted,
    },
    // The gate's page and the one-line state messages: a centred sentence, as `messageText`.
    adminGate: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32, gap: 12 },
    adminGateTitle: {
      fontFamily: fonts['sans-semibold'],
      fontSize: 20,
      color: theme.fg,
      textAlign: 'center',
    },
    // The board's line note: one state message at the top of a pane, in words, no hue.
    adminLine: {
      fontFamily: fonts.sans,
      fontSize: 14,
      lineHeight: 20,
      color: theme.fg,
    },
    adminLineBox: {
      alignItems: 'flex-start',
      gap: 12,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 10,
      paddingVertical: 10,
      paddingHorizontal: 14,
    },
    // ── The admin area's lists and panes (#56): the list column's head, chips and rows, and a
    // pane's header, field rows and map. Grey steps and ink only (§0.1).
    adminListHead: { paddingHorizontal: 16, paddingTop: 20, paddingBottom: 12, gap: 4 },
    adminListTitle: {
      fontFamily: fonts['sans-semibold'],
      fontSize: 20,
      letterSpacing: -0.3,
      color: theme.fg,
    },
    adminListSub: { fontFamily: fonts.mono, fontSize: 11.5, color: theme.fgMuted },
    // Places' kind and status chips share one row, wrapping; no rule between the groups (the board draws one, but
    // the status chips wrap to their own line, which separates them — DESIGN.md §0.6).
    adminChipGroup: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    adminChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingTop: 8 },
    // §0.5's 48 dp floor, where the board draws 32.
    adminChip: {
      minHeight: 48,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 12,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: theme.border,
    },
    adminChipSelected: { backgroundColor: theme.fg, borderColor: theme.fg },
    adminChipLabel: { fontFamily: fonts['sans-medium'], fontSize: 13, color: theme.fg },
    adminChipLabelSelected: { color: theme.bg },
    adminChipCount: { fontFamily: fonts.mono, fontSize: 11, color: theme.fgMuted },
    adminChipCountSelected: { color: theme.bg },
    // The divers list's threshold stepper: a bordered − number + box between two quiet phrases.
    adminStepperRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, paddingTop: 8 },
    adminStepperBox: {
      flexDirection: 'row',
      alignItems: 'center',
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 10,
    },
    adminStepperButton: { minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
    adminStepperGlyph: { fontFamily: fonts.sans, fontSize: 18, color: theme.fg },
    adminStepperValue: { minWidth: 28, textAlign: 'center', fontFamily: fonts.mono, fontSize: 14, color: theme.fg },
    adminStepperText: { fontFamily: fonts.sans, fontSize: 14, color: theme.fgMuted },
    adminRow: {
      minHeight: 48,
      paddingHorizontal: 16,
      paddingVertical: 12,
      gap: 2,
      borderTopWidth: 1,
      borderTopColor: theme.border,
    },
    adminRowSelected: { backgroundColor: theme.surface },
    adminRowKicker: { fontFamily: fonts.mono, fontSize: 11, color: theme.fgMuted },
    // The order the Places list is in, under its chips: small mono muted letters, as the board draws it.
    adminOrderLine: { fontFamily: fonts.mono, fontSize: 11, letterSpacing: 0.6, color: theme.fgMuted, paddingTop: 8 },
    adminRowName: { fontFamily: fonts['sans-medium'], fontSize: 16, color: theme.fg },
    adminRowSub: { fontFamily: fonts.sans, fontSize: 13, color: theme.fgMuted },
    // A diver's page lists what they added (#56): rows inside the pane's own 24 padding, a mono kicker, the
    // name, a mono sub and, for a row that opens, the › at the right; the label carries its total beside it.
    adminMiniRow: {
      flexDirection: 'row',
      minHeight: 48,
      alignItems: 'center',
      gap: 12,
      paddingVertical: 9,
      borderTopWidth: 1,
      borderTopColor: theme.border,
    },
    adminMiniRowText: { flex: 1, minWidth: 0, gap: 2 },
    adminMiniRowSub: { fontFamily: fonts.mono, fontSize: 11.5, color: theme.fgMuted },
    adminClusterCount: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
    adminClusterTotal: { fontFamily: fonts.mono, fontSize: 12, color: theme.fgMuted },
    adminShowAll: { alignSelf: 'flex-start' },
    // A review as its page draws it (#43): who and when, the words, and one mono line of facts whose depth
    // takes its band. `adminReviewCard` is the surface it stands on in the admin area.
    reviewBody: { gap: 6 },
    reviewSigned: { flexShrink: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 8 },
    reviewName: { fontFamily: fonts['sans-medium'], fontSize: 15, lineHeight: 20, color: theme.fg },
    reviewRated: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 8 },
    reviewMeta: { fontFamily: fonts.mono, fontSize: 12, lineHeight: 17, color: theme.fgMuted },
    reviewDepth: { fontFamily: fonts['mono-medium'] },
    reviewWords: { fontFamily: fonts.sans, fontSize: 15, lineHeight: 21, color: theme.fg },
    reviewUpdated: { fontFamily: fonts.mono, fontSize: 12, lineHeight: 17, color: theme.fg },
    reviewUpdate: { gap: 6, marginTop: 6 },
    // A review as a row of a page (#43, strips 2, 7 and 8 of board b43): on the row hairline, its writer a
    // press to their page and the ⋯ at the trailing edge. The line is 20 tall: the name is §0.5's 48 by slop
    // (`REVIEW_LINE_HIT_SLOP`), and the ⋯'s own box stands in the row's padding.
    reviewItem: { paddingHorizontal: CONTENT_INSET, paddingVertical: 14, borderTopWidth: 1, borderTopColor: theme.border },
    reviewItemHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
    // No gap in the two that end in a ›: the mark brings its own (`RowMark`).
    reviewWriter: { flexShrink: 1, flexDirection: 'row', alignItems: 'center' },
    reviewPlaceRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    reviewItemMore: { marginVertical: -14, marginRight: -12 },
    // On a diver's own page the place leads the row, and the whole line opens it.
    reviewPlaceName: { flexShrink: 1 },
    // Under a centre's reviews: what the number of dives is, and that nobody checks it.
    reviewNote: { ...monoAside, paddingHorizontal: CONTENT_INSET, paddingVertical: 12, borderTopWidth: 1, borderTopColor: theme.border },
    // Without words: two lines, the dots at the trailing edge of the first.
    reviewStarRow: { paddingHorizontal: CONTENT_INSET, paddingVertical: 14, gap: 4, borderTopWidth: 1, borderTopColor: theme.border },
    reviewSent: { fontFamily: fonts.mono, fontSize: 12, lineHeight: 17, color: theme.fg, paddingTop: 6 },
    // The reader's own among the others (strip 7): in the dark theme an ink frame and an ink label, in the
    // light one a plain card, which white already sets apart (the owner's pick).
    reviewOwnBox: { borderTopWidth: 1, borderTopColor: theme.border, paddingHorizontal: CONTENT_INSET, paddingTop: 12, paddingBottom: 14 },
    reviewOwn: { backgroundColor: theme.surface, borderRadius: 8, padding: 14, gap: 6 },
    reviewOwnFramed: { borderWidth: 1.5, borderColor: theme.fg, padding: 12.5 },
    reviewOwnLabel: { alignSelf: 'flex-start', fontFamily: fonts['sans-semibold'], fontSize: 15, lineHeight: 20, color: theme.fg },
    reviewOwnLabelInked: {
      fontSize: 12,
      lineHeight: 16,
      color: theme.bg,
      backgroundColor: theme.fg,
      borderRadius: 4,
      overflow: 'hidden',
      paddingHorizontal: 7,
      paddingVertical: 2,
    },
    // What could not be loaded, and the pill that asks again.
    reviewFailed: { paddingHorizontal: CONTENT_INSET, paddingVertical: 14, gap: 10, alignItems: 'flex-start', borderTopWidth: 1, borderTopColor: theme.border },
    // *Blocked divers*: who, and *Unblock* at the trailing edge.
    blockedRow: {
      minHeight: 56,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 12,
      paddingHorizontal: CONTENT_INSET,
      paddingVertical: 8,
      borderTopWidth: 1,
      borderTopColor: theme.border,
    },
    blockedWho: { flexShrink: 1 },
    blockedLine: { ...captionText, paddingHorizontal: CONTENT_INSET, paddingBottom: 14 },
    // A rating as a fact row ends: the dots and the average, how many divers under them.
    ratingFigure: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    ratingFigureText: { fontFamily: fonts.mono, fontSize: 15, color: theme.fg },
    // *Water by month*: the strip's cells with a figure where *Best months* has its bar.
    monthStripHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
    // Under the labels beside it, which a glyph leads: no drawing says *by month*.
    monthStripLabelUnled: { flexShrink: 1, paddingLeft: 34 },
    waterMonthCells: { flexDirection: 'row', gap: 4 },
    waterMonthCell: { flex: 1, alignItems: 'center', gap: 5 },
    monthStripFigure: { fontFamily: fonts.mono, fontSize: 12, lineHeight: 16, color: theme.fgMuted },
    monthStripFigureOn: { color: theme.fg },
    adminReviewCard: { backgroundColor: theme.surface, borderRadius: 8, padding: 16 },
    adminUpdateActs: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
    adminRowPills: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingTop: 4 },
    adminPane: { flex: 1 },
    adminPaneBody: { paddingHorizontal: 24, paddingTop: 24, paddingBottom: 24, gap: 14 },
    adminHeadKicker: clusterLabel,
    adminHeadTitle: {
      fontFamily: fonts['sans-bold'],
      fontSize: 24,
      lineHeight: 30,
      letterSpacing: -0.4,
      color: theme.fg,
    },
    adminHeadLine: { fontFamily: fonts.sans, fontSize: 13.5, lineHeight: 19, color: theme.fgMuted },
    adminCluster: { ...clusterLabel, paddingTop: 10 },
    adminMap: {
      height: 220,
      borderRadius: 12,
      overflow: 'hidden',
      borderWidth: 1,
      borderColor: theme.border,
    },
    // The placing pane's big map: the pin stands in its middle (`placePositionPin`), the readout in a corner.
    adminPlacingMap: {
      height: 470,
      borderRadius: 12,
      overflow: 'hidden',
      borderWidth: 1,
      borderColor: theme.border,
    },
    adminReadout: {
      position: 'absolute',
      left: 12,
      top: 12,
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: 8,
      backgroundColor: theme.surface,
      borderWidth: 1,
      borderColor: theme.border,
    },
    adminReadoutText: { fontFamily: fonts.mono, fontSize: 12.5, color: theme.fg },
    adminPlacingActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    // The place editor (#56): fields two to a row where they fit, a cell never narrower than a field can read.
    adminEditorRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 16 },
    adminEditorCell: { flex: 1, minWidth: 260 },
    adminEditorMapCard: { position: 'relative' },
    adminEditorMove: {
      position: 'absolute',
      left: 12,
      bottom: 12,
      minHeight: 48,
      paddingHorizontal: 12,
      borderRadius: 10,
      justifyContent: 'center',
      backgroundColor: theme.surface,
      borderWidth: 1,
      borderColor: theme.border,
    },
    adminEditorMoveLabel: { fontFamily: fonts['sans-medium'], fontSize: 14, color: theme.fg },
    adminEditorPosition: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
    adminEditorRaw: { gap: 2, paddingVertical: 6 },
    adminFieldRow: {
      flexDirection: 'row',
      alignItems: 'baseline',
      gap: 12,
      paddingVertical: 10,
      borderTopWidth: 1,
      borderTopColor: theme.border,
    },
    adminFieldLabel: { width: 130, fontFamily: fonts.sans, fontSize: 13, color: theme.fgMuted },
    adminFieldValue: { flex: 1, fontFamily: fonts.sans, fontSize: 14.5, lineHeight: 21, color: theme.fg },
    adminFieldMono: { flex: 1, fontFamily: fonts.mono, fontSize: 13.5, color: theme.fg },
    // A suggestion's table: the value now (quiet) beside the suggested one, under a mono head.
    adminFieldNow: { flex: 1, fontFamily: fonts.sans, fontSize: 14.5, lineHeight: 21, color: theme.fgMuted },
    adminCompareHead: { flexDirection: 'row', gap: 12, paddingBottom: 8 },
    adminCompareHeadFirst: { ...clusterLabel, width: 130 },
    adminCompareHeadCell: { ...clusterLabel, flex: 1 },
    // A row of a list to pick from, as a field row that can be pressed: the floor's 48.
    adminPickRow: {
      minHeight: 48,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      borderTopWidth: 1,
      borderTopColor: theme.border,
    },
    adminRadio: {
      width: 20,
      height: 20,
      borderRadius: 999,
      borderWidth: 2,
      borderColor: theme.fg,
      alignItems: 'center',
      justifyContent: 'center',
    },
    adminRadioDot: { width: 10, height: 10, borderRadius: 999, backgroundColor: theme.fg },
    adminRadioOff: { borderColor: theme.border },
    adminTextAction: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 12 },
    // The turning ring (`BusyRing`): a box the arc turns in; nothing else of its own.
    busyRing: { flexShrink: 0 },
    // **The web app's start** (`StartPage`, #151, frame 5 of the canvas's strip 9): the mark's word,
    // and under it the ring beside *Opening your logbook…*, in the middle of the theme's ground.
    // The row is `AdminWaiting`'s, words and all: the same wait, said the same way.
    startPage: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 18,
      backgroundColor: theme.bg,
    },
    startMark: largeTitle,
    startRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    startText: { fontFamily: fonts.sans, fontSize: 15, color: theme.fgMuted },
    // **A control that cannot be pressed now** (#56, #151, #153): the screen's other buttons while
    // one act is on its way, and a button whose act is not possible yet (no name to save). Dimmed
    // rather than given a second colour for "not now" (§0.1). It is a control's style, so it carries
    // the 48 floor the control it dims has (§0.5) rather than leaving it to the base beside it.
    controlWaiting: { minHeight: 48, opacity: 0.35 },
    // **A control's word with the ring before it** while its own act is on its way (`ActLabel`): 10
    // apart in a button, 8 in a 36 pt pill. The row and the word may both shrink, so a long word at
    // a large text size wraps beside the ring instead of running out of the control.
    actLabelRow,
    actLabelRowInPill: { ...actLabelRow, gap: PILL_RING_GAP },
    actLabelWord: { flexShrink: 1 },
    // A read on its way (`AdminWaiting`): fills the pane or list, the ring and the pane's own
    // words a row in the middle, its top at a share of the height (the `top` prop).
    adminWaiting: { flex: 1 },
    adminWaitingRow: {
      position: 'absolute',
      left: 0,
      right: 0,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 12,
    },
    adminWaitingText: { fontFamily: fonts.sans, fontSize: 15, color: theme.fgMuted },
    // A search on its way inside a list: a small ring and the words, not a pane-filling wait.
    adminSearching: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    adminNearName: { flex: 1, fontFamily: fonts['sans-medium'], fontSize: 15, color: theme.fg },
    adminNearMeta: { fontFamily: fonts.mono, fontSize: 11.5, color: theme.fgMuted },
    adminNearDistance: { width: 56, textAlign: 'right', fontFamily: fonts.mono, fontSize: 12, color: theme.fgMuted },
    adminGreyed: { opacity: 0.55 },
    adminNoteLabel: { fontFamily: fonts.sans, fontSize: 13, color: theme.fgMuted },
    adminNoteInput: {
      minHeight: 88,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 10,
      padding: 12,
      fontFamily: fonts.sans,
      fontSize: 14.5,
      lineHeight: 21,
      color: theme.fg,
      textAlignVertical: 'top',
    },
    adminSearchInput: {
      minHeight: 44,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 10,
      padding: 12,
      fontFamily: fonts.sans,
      fontSize: 14.5,
      color: theme.fg,
    },
    adminNoteCount: { fontFamily: fonts.mono, fontSize: 11, color: theme.fgMuted, textAlign: 'right' },
    // Shared by every full-screen message state: the read error, and a
    // search that matched nothing.
    centerFill: {
      ...pageColumn,
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 32,
      gap: 12,
    },
    messageText: {
      fontFamily: fonts.sans,
      fontSize: 16,
      color: theme.fgMuted,
      textAlign: 'center',
    },
    // TripHeader — the Dives list's sticky section header (§3, restyled M1c task 2).
    // Opaque and scheme-background-coloured so scrolled content doesn't show through
    // while it sticks. No divider line or `gap` of its own any more: §0.6 doesn't call
    // for one, and the asymmetric padding below (a bigger gap above than below) plus
    // tripTitle's own small/uppercase/tracked/muted treatment is what now separates one
    // trip from the last trip's rows — de-emphasis over a heavy rule, the same idea
    // `capsuleShape` above leans on for the search field's own boundary (a shadow, not a
    // line); this row drops its border/gap entirely instead, since §0.6 never asked for
    // one back here.
    // `alignItems: 'baseline'` (was `flex-start`): tripTitle and tripDateRange are now
    // close enough in size (11.5 / 11) that aligning their text baselines reads as one
    // line, where flex-start's top-alignment used to leave dateRange looking to float
    // slightly high against the taller title.
    //
    // **The dates go under the name when they would leave it too little of the row** (#98), as a Settings
    // row's value does (`settingsValueRow`). At the largest text size one date takes most of the row, and
    // the name beside it broke letter by letter. On a phone the wrap decides on `tripTitle`'s basis, not
    // on the name's own width, so a long name beside a short date still wraps where it stands. A browser
    // also counts the name's longest word, and moves the dates sooner for a long one.
    tripHeader: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      columnGap: 12,
      alignItems: 'baseline',
      justifyContent: 'space-between',
      paddingTop: 20,
      paddingBottom: 7,
      paddingHorizontal: CONTENT_INSET,
      backgroundColor: theme.bg,
    },
    // DESIGN.md §0.6's "Trip header" row: Archivo SemiBold 11.5, uppercase, +0.13 em
    // (0.13 × 11.5 ≈ 1.5), muted — the same three-attribute "uppercase, tracked, muted"
    // formula the table's "Cluster label" row uses, read onto this row's own named
    // element. Before this task the header was 15px sans-semibold in full `fg` ink —
    // close enough to diveSite (16px sans-medium, also `fg`) that a trip's own heading
    // and the site name inside it read as the same visual class; every one of size,
    // case, tracking AND colour now differs, not just weight.
    // The basis bounds this Text, so a long name wraps within its box instead of running past
    // tripDateRange — this component's own docblock promises a second line rather than
    // truncating (Czech runs 20-30% longer; `Šenkýřův lom` is a real fixture). `flexShrink: 1`
    // is load-bearing too: RN's default is 0 (unlike web's 1), and at the largest text sizes the
    // scaled basis is wider than the row, so without it the name would run off the edge.
    // The basis is the least a name gets beside its dates before they move to a line of their own. It
    // holds the longest word the app itself puts here (`Nepojmenovaná lokalita`), and TripHeader
    // multiplies it by the text size. At the default size a phone moves only dates of two years, and only
    // on a 320 pt screen.
    tripTitle: {
      flexGrow: 1,
      flexShrink: 1,
      flexBasis: 130,
      fontFamily: fonts['sans-semibold'],
      fontSize: 11.5,
      color: theme.fgMuted,
      textTransform: 'uppercase',
      letterSpacing: 1.5,
    },
    // The trailing half of the same §0.6 row: "date range in mono, trailing" — mono
    // because a date range is the "timestamps" §0.2 reserves the face for, 11px (down
    // from 12) to sit closer to tripTitle's new, much smaller 11.5. Trailing on a line of its own as
    // well, and wrapping there when a large size makes even that too short.
    tripDateRange: {
      flexShrink: 1,
      marginLeft: 'auto',
      textAlign: 'right',
      fontFamily: fonts.mono,
      fontSize: 11,
      color: theme.fgMuted,
    },
    // EmptyState's outer wrapper: the scrolling teaching block, and the primary action pinned
    // under it in the bottom third of the screen (§0.5).
    //
    // **`paddingBottom` is deliberately absent**, and composed in at the call site from
    // `screenBottomInset(insets.bottom)` — the same shape, and the same reason, as `screen`
    // above carrying no `paddingTop`. It was a flat 48 until M1h, which is 35 pt short of
    // what an iPhone 17 Pro reports under the native tab bar, and that put "Log your first
    // dive" behind the Liquid Glass with its label unreadable (see `screenBottomInset`). A
    // number here would be a second answer to a question only the device can be asked, and
    // it would be the answer this component actually got. Its absence makes a caller that
    // forgets to compose one fail visibly — the button flush against the bottom edge —
    // instead of quietly sitting under a bar and still responding to taps.
    //
    // **A `justifyContent` of its own went with M1h's first-run rewrite** (it was `flex-end`
    // here): the wrap is now a scroll and a button, the scroll takes the slack (`flex: 1` on
    // `emptyStateScroll`), and it is `emptyStateContent` that decides where the teaching block
    // sits inside it. Left here, it would have been a second, contradicting answer to the same
    // question — and M1k, which moved that block, would have had to find both.
    // **`CONTENT_INSET`, matching `divesTitle` and `divesSummary` above it — one column.**
    // It was 20 from M0, when the only thing in here was a sentence and a button and there was
    // nothing above them to line up with. The first-run block put five more elements under a
    // title that sits at 16, so the wrap's own 20 became a **four-point step** between the
    // heading and everything it heads. Measured on the device at 3×, not eyeballed: the mark's
    // ink started at 20.00 pt and "0 dives" at ≈16.7. Centring had hidden it — a centred block
    // has no left edge to disagree with — and left-aligning is what made it visible, which is
    // the same "a design decision exposes a latent one" this screen has now produced twice.
    // This was the first of the two 20s to go; M1l took the other, so the step it fixed can no
    // longer be reintroduced anywhere. Still pinned next door as a relation to `divesTitle`,
    // because the rule is *the same column* and not *this number*.
    emptyStateWrap: {
      ...pageColumn,
      flex: 1,
      paddingHorizontal: CONTENT_INSET,
      gap: 16,
    },
    // **The teaching block scrolls; the action does not** (M1h). Everything above the button
    // — the mark, the label, the local-first line, the depth legend and its reason — is seven
    // elements deep, and on a 4.7" phone in Czech (§0.5: "Czech runs 20–30 % longer") they do
    // not all fit. A column that simply overflowed would push the mark off the top edge with
    // nothing to say it was there; a column that shrank would put the one control a first-run
    // diver has back into the region `screenBottomInset` was written to get it out of. So the
    // overflow goes somewhere reachable instead, and the button stays exactly where the device
    // says it may be, which is the guarantee that has already shipped broken once.
    emptyStateScroll: { flex: 1 },
    // **`flexGrow: 1` with `justifyContent: 'center'` is the pair that makes that work.**
    // Content shorter than the screen is centred in the space above the button, so the block
    // reads as the page rather than as something resting on the action. Content taller than
    // the screen makes the container taller than the frame, which leaves `justifyContent` no
    // free space to distribute — so it lays out from the top and every element stays
    // scrollable to. One property could not do both.
    //
    // **`center` rather than `flex-end`** (M1k, the owner's call: *"lets just move the content
    // a bit more up"*). It was `flex-end`, which pushed the whole teaching block down against
    // the button and left every point of slack in one hole between "0 dives" and the mark —
    // 264 pt of it on an iPhone 17 Pro, and 56 more once the title stopped sitting under a
    // pinned bar. The slack is split evenly now. What did NOT move is the button: it is a
    // sibling below this scroll, and its clearance is the device's (`screenBottomInset`, and
    // the `+ 24` EmptyState composes into it) — §0.5's thumb zone is that clearance's job and
    // was never this property's, whatever the sentence here used to claim.
    //
    // **Across the block, `flex-start` and not `center` — the owner's drawing, settled
    // against the build.** `alignItems` is the other axis from the two properties above, and
    // the two answers differ on purpose: the block is centred vertically in the space it has
    // and left-aligned horizontally. Every element of it begins at the same left edge — the
    // cluster label, the local-first paragraph, the legend's first bar and both reason lines.
    // That is the app's own rhythm rather than a preference: every other screen in Ponor hangs
    // its content off one column, and a centred column here would have been the single place
    // the eye has to find a new starting point. The first build centred it, which was the one
    // visible departure from the drawing.
    //
    // It also puts a load on `depthLegend` below: the moment this stops centring, a child sized
    // by its content is a child that has to claim the width itself, and the legend is six
    // `flex: 1` columns with nothing to divide. `styles.test.ts` pins the two as one relation
    // for that reason.
    emptyStateContent: {
      flexGrow: 1,
      justifyContent: 'center',
      alignItems: 'flex-start',
      gap: 16,
    },
    // **With the account offer the block sits at the top** (issue #24, the owner's call): the
    // button, the rule and the card take the bottom of the screen, and centring would leave the
    // scale's last line pressed against the button. Composed over `emptyStateContent`.
    emptyStateContentTop: {
      justifyContent: 'flex-start',
      paddingTop: 10,
    },
    // The primary and, for a guest, the rule and the offer card under it — one block outside the
    // scroll, so none of the three can scroll away.
    emptyStateFooter: {
      alignSelf: 'stretch',
    },
    // **With the offer, the same block scrolls, pinned to the bottom of the content** (review of
    // PR #52): `auto` takes whatever height the teaching block leaves, so where everything fits the
    // screen is the pinned one, and where it does not — a large text size, a small phone — the
    // block scrolls into reach instead of pushing the card's button under the tab bar.
    emptyStateFooterInScroll: {
      marginTop: 'auto',
    },
    // Two halves in a wide window (#143), in a measure of their own: 404 for the lesson, 64, and 392 for
    // the two ways in, with the column's inset on each side. A narrower pane takes it from the lesson.
    emptyStateWide: {
      width: '100%',
      maxWidth: EMPTY_TWO_HALVES,
      alignSelf: 'center',
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 64,
      paddingHorizontal: CONTENT_INSET,
      paddingTop: 20,
    },
    emptyStateTeach: { flex: 1, gap: 16, alignItems: 'flex-start' },
    emptyStateAct: { width: 392 },
    // The title over them, and over a wide logbook that has not been read yet, where the list will be.
    divesTitleWide: { maxWidth: EMPTY_TWO_HALVES },
    divesTitleList: { maxWidth: LIST_WIDTH, alignSelf: 'flex-start' },
    // **The mark, drawn once, monochrome — and the monochrome is §0.1 enforcing itself.**
    // §0.3 strokes this same shape in the depth gradient *on the app icon*, where the mark is
    // the only thing there is. On screen the identical gradient would be colour used as
    // **brand**, and §0.1 says colour encodes depth and nothing else: the only hue anywhere on
    // this screen is the legend below, and the legend is depth. Restoring the gradient here
    // would break the rule the screen exists to teach, six lines above the sentence that
    // teaches it — so it is written here rather than left to be inferred from a grey PNG.
    //
    // `tintColor` is what paints it, from `fg`, so one asset serves both themes and neither
    // gets a baked-in ink that goes invisible on the other ground. `opacity` is the "half
    // strength" the owner's drawing shows: the mark is the quietest thing on a screen whose
    // job is the legend, and `depthUnit` above already establishes opacity as this sheet's
    // lever for "quieter than the ink it is drawn in". `fgMuted` was the alternative and is
    // the wrong token — §0.2 gives it to "labels, units, metadata", and this is a graphic.
    //
    // **120 wide, and the height is the drawing's own proportion — tied, not guessed.**
    // `assets/images/mark-mono.png` is trimmed to its ink (scripts/build-icons.mjs), so 120
    // means the mark rather than the frame around it. mark.svg's 64×64 box leaves a fifth of
    // its height empty above the wave and a quarter below the profile; on an icon that
    // emptiness insets the mark from the tile's edge, and in a left-aligned column it is simply
    // a hole — the block runs on a 16 pt rhythm and the untrimmed mark sat 49 pt clear of the
    // label under it. Looked at on the simulator, then measured off the screenshot.
    //
    // **The height has to be stated, and that was established by rendering it.** A `width`
    // alone does not give React Native an aspect ratio to solve for: it takes the asset's
    // INTRINSIC height in points, so the trimmed 360×209 asset laid out as 120×209 and
    // `contain` letterboxed the mark inside it — a bigger hole than the one the trim closed.
    //
    // So the ratio is written here, which makes it the drawing's geometry in a second file, and
    // `markAsset.test.ts` closes that by requiring these two numbers to agree with the shipped
    // asset's own — §4.1's "derive, or tie", tied at test time because the asset is a build
    // artifact this sheet cannot read. The failure mode of a stale pair is benign in the
    // meantime: `contain` letterboxes, so the worst case is air, never a clipped mark.
    //
    // **`marginBottom` is clearance under the mark, on top of the block's own rhythm** (M1l,
    // the owner: *"the icon/logo should have a bit higher bottom padding"*). Every other gap in
    // this block is `emptyStateContent`'s 16, which is right between five text objects and too
    // tight under a 120 pt graphic — the mark reads as the first item of the list it heads
    // rather than as the thing the page opens with. Written here rather than as a bigger
    // container `gap`, which would have spread the same air between the legend and its caption
    // and broken the rhythm to fix a single seam.
    //
    // **It costs the button nothing.** `emptyStateContent` centres the block in the space above
    // a control whose clearance is the device's (`screenBottomInset`, and the `+ 24`
    // EmptyState composes into it), so this takes its air from the centring slack. On a screen
    // with no slack the container is already taller than its frame and this is 16 more points
    // to scroll — see `emptyStateScroll`.
    emptyStateMark: {
      width: 120,
      height: 70,
      resizeMode: 'contain',
      tintColor: theme.fg,
      opacity: 0.5,
      marginBottom: 16,
    },
    // §0.6's cluster-label treatment, third call site — "NOTHING LOGGED YET" over the
    // first-run block. Derived from the same `clusterLabel` the dive detail's and the form's
    // group headings take, rather than retyped at 10.5/uppercase/+0.14 em for a third time,
    // for the reason §0.6 gives when it introduced the shared definition: *Conditions* and
    // *Gas & cylinders* carried two treatments for one thing until they did not.
    emptyStateLabel: clusterLabel,
    // §1's promise, said to a diver. `PROSE_MEASURE` above is what stops it running the width
    // of the screen.
    emptyStateText: {
      fontFamily: fonts.sans,
      fontSize: 16,
      color: theme.fgMuted,
      maxWidth: PROSE_MEASURE,
    },
    // The two lines under the legend that give the rule its reason. Mono, because they are a
    // caption to a data legend and they carry the scale's own figures — §0.2 splits the faces
    // on content, and "red fades out by 6 m" is a reading, not a sentence about the app. Sized
    // at `tripDateRange`'s 11, which is this sheet's existing "small mono metadata", with a
    // line height because unlike a date range this one wraps — and `PROSE_MEASURE` above is
    // what decides where it wraps.
    emptyStateReason: {
      fontFamily: fonts.mono,
      fontSize: 11,
      lineHeight: 16,
      color: theme.fgMuted,
      maxWidth: PROSE_MEASURE,
    },
    // **The depth legend** (§0.6, M1h) — six bars in the six band colours, each under its own
    // range. The one place in Ponor where a depth colour appears without a depth beside it,
    // and the only thing a first-run screen can teach that the app then keeps using.
    //
    // `alignSelf: 'stretch'` because its parent aligns its children to one edge rather than
    // sizing them: a legend is a scale and has to span the column, or the six `flex: 1` bands
    // have nothing to divide and collapse to the width of their own labels. It was needed under
    // the centred first build for the same reason and is needed under `flex-start` for a
    // sharper one — `center` at least left the row a content width to be centred at.
    depthLegend: {
      alignSelf: 'stretch',
      flexDirection: 'row',
      gap: 4,
    },
    // One band's column. `flex: 1` on every one is what makes the six equal without anybody
    // computing a width from a screen size — and equal is the honest drawing: the bands are
    // not equal in metres (6, 6, 8, 10, 10, open) and a legend scaled to depth would give the
    // deepest band an infinite share.
    depthLegendBand: {
      flex: 1,
      gap: 6,
    },
    // The swatch. Colour is composed at the call site from `depthBandColor` (theme/depth.ts)
    // for the same reason `depthValue` above carries none: a depth colour depends on the band
    // as well as the scheme, so it cannot be precomputed into a scheme-only sheet.
    depthLegendBar: {
      height: 6,
      borderRadius: 3,
    },
    // The range beneath it. Mono with tabular figures because these are depths — the same face
    // and the same reason `depthValue` takes it — and muted, because the bar above is the part
    // that is meant to be looked at.
    //
    // Aligned to its own bar's LEADING edge rather than centred under it, with the rest of the
    // block (`emptyStateContent`). That is not only consistency: each label names the depth its
    // band STARTS at, so a number sitting where its colour starts reads as a ruler, where a
    // centred one floats between the boundary above it and the one below. The trailing edge is
    // ragged as a result — `40+ m` is wider than `0–6` — and that is the honest shape of a scale
    // whose bands are not equal.
    depthLegendLabel: {
      fontFamily: fonts.mono,
      fontSize: 10.5,
      fontVariant: ['tabular-nums'],
      color: theme.fgMuted,
    },
    // depthValue is the anchor of a dive row (§0.6): the value that actually differs
    // dive to dive, set apart from every other row element by size, weight and colour so
    // a column of dives reads as a column of aligned, colour-coded numbers. Colour is
    // intentionally absent here: depth colour depends on the depth, not just the
    // scheme, so the caller composes this with `{ color: depthColorOrNull(metres, scheme) }`.
    // `textAlign: 'right'` plus tabular figures is what lines a column of these up.
    depthValue: {
      fontFamily: fonts['mono-medium'],
      fontSize: 20,
      lineHeight: 22,
      fontVariant: ['tabular-nums'],
      letterSpacing: -0.4,
      textAlign: 'right',
    },
    // depthValue's counterpart on dive detail (§0.6: "20 px in a row, 34 px on dive
    // detail") — DepthValue's `variant="hero"` selects this instead.
    // 54 on 54 since #267 (board b267, strip 6): the one large coloured figure in the app.
    depthValueHero: {
      fontFamily: fonts['mono-medium'],
      fontSize: 54,
      lineHeight: 54,
      fontVariant: ['tabular-nums'],
      letterSpacing: -2.4,
    },
    // The unit from `formatDepthParts` (display.ts, DepthValue.tsx) styled quieter than
    // the number it qualifies — DepthValue reads `value`/`unit` as separate fields, never
    // by parsing a formatted string. No colour of its own: nested inside
    // depthValue/depthValueHero's Text, it inherits the band colour those carry and only
    // opacity sets it apart.
    depthUnit: {
      fontFamily: fonts.mono,
      fontSize: 11,
      opacity: 0.62,
    },
    // 13.5 since issue #3, the owner's design canvas ("heroDepth 34 / lh 36 · unit 13.5") — the
    // computed figures' size, so the hero's quiet half and the screen's derived values are one size.
    depthUnitHero: {
      fontFamily: fonts.mono,
      fontSize: 17,
      letterSpacing: 0,
      opacity: 0.62,
    },
    // The app's one button treatment (§0.1): inverted ink, monochrome. Used
    // both full-width (EmptyState's primary action) and, via `fab` below,
    // as the Dives screen's floating "+".
    action: {
      minHeight: 48,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 12,
      backgroundColor: theme.action,
      paddingHorizontal: 20,
    },
    actionLabel: {
      fontFamily: fonts['sans-bold'],
      fontSize: 16,
      color: theme.actionFg,
    },
    // **The region the capsule floats in** (M1k) — the large title and the list beneath it,
    // which on this screen are one object: the title is the list's `ListHeaderComponent`.
    // Nothing but `flex: 1`, and its whole job is to be a containing block whose TOP EDGE is
    // the title's own top edge, so `capsuleFloat` below can say `top: 0` and mean
    // "beside the title" rather than "this far down the screen".
    //
    // That is what makes the float survive the two notices (DivesScreen.tsx), which stay
    // pinned ABOVE this region: when one is showing it pushes the title down, and the capsule
    // goes with it instead of landing on the banner. The alternative — an absolute capsule
    // against the screen root, offset by `screenTopInset` — would have been a second answer
    // to a question the root's own padding already answers, and would sit on a notice.
    divesListArea: { flex: 1 },
    // **The search-and-`+` capsule floats beside the title** (DESIGN.md §0.6 and §10, the
    // owner's call, M1k — reversing the pinned bar this replaces). §3's note put the capsule
    // top-right when the tab bar landed; the bar it was pinned in cost the large title the
    // height every other screen's title has, which is what the owner saw comparing Dives
    // against Settings. So the capsule is an overlay again and the title takes the ordinary
    // heading position (`divesTitle` below, `SCREEN_HEADING_TOP` above).
    //
    // **At rest it covers nothing, and that is the acceptance test rather than a hope**: a
    // five-letter heading leaves the whole trailing half of its line empty, and the capsule
    // sits in it. A ROW that passes under it while scrolling is fine — the owner's own
    // reasoning, because you scroll on. A STICKY trip header is not, because it parks there
    // for a whole trip's scroll extent instead of passing beneath, and that is exactly how a
    // trip's trailing date range came to read `…16` twice (§10). Which is why the list this
    // floats over does not stick its headers any more (DivesScreen.tsx); the two decisions
    // are one decision and neither is safe alone.
    //
    // `top: 0` is the region's own top edge, not a distance from the display: see
    // `divesListArea` above. `right` is `CONTENT_INSET`, the app's one content column, so the
    // capsule's trailing edge lines up with the date ranges it floats near and with the title
    // beside it. This used to say "it is NOT `FORM_ROW_INSET`: that is the form's and Settings'
    // column" — there is no second column to be not, since M1l.
    //
    // No ground of its own: the capsule inside it draws its own material (`actionCapsuleGlass`
    // /`actionCapsulePlain`), and a fill here would put a second opaque shape behind a shape
    // that is deliberately glass. Nothing the list draws needs to be hidden by this wrapper —
    // the list is clipped by the screen root's own safe-area padding, which is what keeps
    // content out of the status bar now that there is no bar to do it.
    //
    // **Named for the rule rather than for its first screen** (M2n), which is the same
    // correction `CONTENT_INSET` and `disclosureChevron` each record. It was `divesCapsuleFloat`
    // while the Dives list was the only screen with a capsule beside its title; §3's Map tab now
    // floats its layer toggle in exactly this position, against exactly this kind of region, and
    // a second style holding the same three properties under a second name is §4.1's defining
    // defect. The two screens differ in what the capsule HOLDS and therefore in how far their
    // header text has to stop short of it (`DIVES_HEADER_TRAILING_INSET`,
    // `MAP_HEADER_TRAILING_INSET`) — not in where the capsule sits.
    capsuleFloat: {
      position: 'absolute',
      top: 0,
      right: CONTENT_INSET,
    },
    // The same capsule over a list that stands in the page's column (#143): the layer is as wide as
    // the page and takes no touch, and the capsule keeps its distance from the COLUMN's edge.
    capsuleLayer: { position: 'absolute', top: 0, left: 0, right: 0 },
    capsuleColumn: { ...pageColumn, alignItems: 'flex-end', paddingHorizontal: CONTENT_INSET },
    // The large title, and it is a **block in the list's own content** — the SectionList's
    // `ListHeaderComponent` — not a row in a bar above. That is the whole of the native
    // arrangement: it scrolls away with the logbook and nothing takes its place.
    //
    // `screenHeading` rather than `headingTitle`: nothing shares its line any more, so the
    // `flex: 1` that let it wrap beside a control would be a claim about a row it is not in.
    // The face, the size and the ink are unchanged and still shared with the form's and
    // Settings' own titles (§4.1: what a screen calls itself is one rule) — a native large
    // title is 34 pt bold, and taking that here would have split that rule three ways for
    // one screen.
    //
    // Same 16 dp column as the rows below and as `capsuleFloat`'s trailing edge, so the
    // title, the capsule and every trip title line up.
    //
    // **`paddingTop` is `SCREEN_HEADING_TOP`, and that is the owner's M1k call in one
    // property**: the list's content begins at the screen root's safe-area padding and this is
    // the whole of what sits above the first line, so "Dives" lands exactly where "Settings"
    // does. It used to be a 4 of its own under a bar that had already spent 56 pt, which is
    // the gap the owner found. `paddingBottom` separates the title from the first trip header,
    // which brings its own 20.
    //
    // **`paddingRight` is `DIVES_HEADER_TRAILING_INSET`, and it is what keeps the summary line
    // out from under the glass** (§0.6, M1m). The capsule floats at `top: 0` of the region this
    // title heads and reaches 48 pt down — past this title's own ~36 and into the line beneath
    // it — so the two objects overlap in the vertical and the clearance has to come out of the
    // horizontal. The header's text column stops at the capsule's leading edge; the summary
    // wraps to a second line under the capsule, which is what the owner's sheet draws.
    //
    // It sits BESIDE `paddingHorizontal` rather than replacing it, and that is not sloppiness:
    // Yoga resolves the edge-specific property over the axis one, so the left edge is still
    // `CONTENT_INSET` and still the app's one column — which is what the column sweep in
    // styles.test.ts reads, and what has to stay true of the title's own left edge.
    //
    // **M1l reserved the capsule's HEIGHT here instead** — `minHeight: CAPSULE_HEIGHT`, so the
    // line was pushed below the capsule rather than narrowed beside it — and rejected the width
    // with arithmetic: 257 pt of remaining room for a line already 255 pt long. The arithmetic
    // was right; the constraint it was handed was not. Nothing in §0.6 asks this line to fit on
    // one, and the sheet it came from wraps it. What the reserve actually cost, measured on the
    // device either side of this change, is **14 pt** of extra gap between "Dives" and the line
    // under it — the summary's ink started at 113.3 pt down the screen and starts at 99.3 now —
    // on the one screen whose title height the owner had just spent M1k measuring. See §10,
    // "Right arithmetic, wrong question".
    //
    // **The title is inside the cap too, and that is deliberate**: it is one column, not a
    // narrow line under a full-width one. Measured, "Dives" sets 50 pt wide at this heading's
    // 20 pt Archivo SemiBold and Czech's "Ponory" is one character more — neither is near the
    // ~253 pt this leaves on a 402 pt phone, so nothing wraps today. If a title ever did, it
    // would wrap to two lines beside the capsule and push the summary down with it, which is the
    // correct failure: §0.5 already says labels wrap rather than truncate, and a title running
    // under the glass is the defect this whole entry is about.
    divesTitle: {
      ...pageColumn,
      ...screenHeading,
      paddingHorizontal: CONTENT_INSET,
      paddingRight: DIVES_HEADER_TRAILING_INSET,
      paddingTop: SCREEN_HEADING_TOP,
      paddingBottom: 8,
    },
    // **The summary line under the title** (§0.6, M1l — the owner's sheet): `128 dives ·
    // 96 h 12 min · deepest 41.2 m`, the three figures §3 gives the Stats tab, said once at
    // the top of the logbook they describe. `formatLogbookSummary` (format/display.ts) owns
    // every word of it and `logbookStats` (domain/logbookStats.ts) owns the numbers.
    //
    // **It was `divesCount` and it existed on one branch only** (M1h): the empty logbook,
    // where it read "0 dives". That job is unchanged and is still the load-bearing one — the
    // line is the difference between a screen that has *read* the logbook and found nothing
    // and one that has not looked yet, which is the confusion §10's "a screen with no answer
    // must not state one" records costing a diver their whole list for a frame. An empty
    // logbook has no duration and no depth to report, so the same formatter still produces
    // exactly "0 dives" there. Renamed for the rule rather than for the first figure it
    // carried (§4.1).
    //
    // Mono because these are figures (§0.2), muted because the title above it is the heading,
    // and in `divesTitle`'s own 16 dp column so it hangs off the title rather than starting a
    // new margin.
    //
    // **No colour, and the depth in it is why that is a rule and not a default.** §0.1 has
    // colour encode depth and §0.6 makes a dive's depth the anchor of its row, drawn in its
    // band — but the depth here is an aggregate over a whole logbook, and one band colour
    // would be a claim about a set that no single band is true of. `fgMuted`, like the rest of
    // the line.
    // **The same trailing cap as the title above it** (M1m), because the cap is on the header's
    // COLUMN and not on one line of it. This is the line the cap exists for: it is the one that
    // grows with the logbook, and it is what was rendering behind the glass.
    //
    // **A third line is capped too, and that is accepted.** A summary long enough to need three
    // lines puts the third below the capsule, where the full width is actually free, and it will
    // still stop at `DIVES_HEADER_TRAILING_INSET` — a slightly short line where a longer one
    // would have fitted. That is invisible; a line running under the capsule is not, and buying
    // the second with a per-line rule would mean measuring text, which is neither a stylesheet's
    // job nor worth a layout pass for a case no logbook reaches (three lines needs ~68 characters
    // where the three-digit example is 40).
    divesSummary: {
      ...pageColumn,
      fontFamily: fonts.mono,
      fontSize: 11.5,
      color: theme.fgMuted,
      paddingHorizontal: CONTENT_INSET,
      paddingRight: DIVES_HEADER_TRAILING_INSET,
      paddingBottom: 8,
    },
    // **§7.5's quiet indicator** (M2h): `3 changes waiting to sync`, under the summary line,
    // drawn only while a signed-in device is holding something the account has not received.
    //
    // **It is the summary's own treatment and not a new one**, deliberately. §7 asks for an
    // indicator that is *quiet*, §0.1 rules out a hue for it, and §0.6 already has exactly one
    // vocabulary for a muted mono line of figures hanging under the title — inventing a second
    // size, weight or ink for one line would be new vocabulary for one control, which is the
    // argument §0.6 made about the "Up next" header (gone since #40) and makes about the `+` in
    // the capsule. Ink versus muted ink is the only lever there is, and this line is on the muted
    // side of it, below a summary that is already there: it can be read without being looked at,
    // which is what quiet means here.
    //
    // **Same trailing cap, same column** (`DIVES_HEADER_TRAILING_INSET`, M1m). The cap is on
    // the header's column rather than on one line of it, and this is a line of that column; a
    // pending count running under the floating capsule would be the same defect the cap was
    // added for.
    //
    // **It appears and disappears, and what that moves is the list and never the title.** The
    // whole header block is the SectionList's `ListHeaderComponent`, so the title and the
    // summary above this line keep the exact position §0.6 measures them at, and the rows below
    // shift by one line when a save arrives. That is the opposite way round from M1l's
    // mistake, which bought clearance out of vertical space above the title and made the title
    // itself look wrong.
    divesPending: {
      ...pageColumn,
      fontFamily: fonts.mono,
      fontSize: 11.5,
      color: theme.fgMuted,
      paddingHorizontal: CONTENT_INSET,
      paddingRight: DIVES_HEADER_TRAILING_INSET,
      paddingBottom: 8,
    },
    // ------------------------------------------------------------------------------------
    // The Map tab (MapScreen.tsx, components/DiveMap.tsx — DESIGN.md §3's Map bullet)
    // ------------------------------------------------------------------------------------
    //
    // **Everything here is monochrome, and on this screen that is a decision rather than a
    // default.** §0.1 spends every hue on depth; a map is made of colour, and the marks on it
    // are the app's. `DiveMap.tsx`'s own docblock carries the three arguments that settled it —
    // in short, §3's mark stands for a SET of dives at several depths (§0.6 already ruled that
    // an aggregate depth takes no band), and a mark at map scale has nowhere to put the number
    // that §0.1 requires beside every colour. So the depth palette appears on this screen only
    // where it appears on every other one: on the `DiveRow`s inside the site sheet.
    //
    // The region the capsule floats in — `divesListArea`'s sibling and the same one property,
    // for the same reason: its top edge is the title's top edge, so `capsuleFloat` can say
    // `top: 0` and mean "beside the title" rather than "this far down the display". Its own
    // definition rather than a shared one because what it contains differs (a list there, a
    // header block over a map here) and only the containing-block job is common; the shared
    // half is `capsuleFloat` itself.
    mapArea: { flex: 1 },
    // The `MapView` itself, filling what is left under the title block. No ground of its own:
    // the map paints the whole rectangle, and a `backgroundColor` here would only ever be seen
    // in the frame before it does.
    mapSurface: { flex: 1 },
    // The large title, in every respect the Dives title's twin apart from its trailing cap —
    // this screen's capsule counts its own glyphs (three since #160), and `MAP_HEADER_TRAILING_INSET`
    // is derived from that count rather than copied from the other screen's number. `screenHeading` is what a screen calls itself (§4.1, one rule); the
    // 16 dp column and `SCREEN_HEADING_TOP` are what put "Map" on exactly the line "Dives" and
    // "Settings" sit on.
    mapTitle: {
      ...screenHeading,
      paddingHorizontal: CONTENT_INSET,
      paddingRight: MAP_HEADER_TRAILING_INSET,
      paddingTop: SCREEN_HEADING_TOP,
      paddingBottom: 8,
    },
    // The line under it — which layer is showing and what is on it, e.g. `My dives · 3 sites ·
    // 7 of 24 pinned`. `divesSummary`'s treatment exactly (mono, muted, the header's own
    // column and cap), because it is the same object: a muted mono line of figures hanging
    // under a title. §0.6's argument against inventing a second size or ink for one line is
    // what makes that a rule rather than a convenience — and it is also how this screen says
    // which layer the toggle has selected, in words, since §0.1 leaves no hue to say it with.
    mapSummary: {
      fontFamily: fonts.mono,
      fontSize: 11.5,
      color: theme.fgMuted,
      paddingHorizontal: CONTENT_INSET,
      paddingRight: MAP_HEADER_TRAILING_INSET,
      paddingBottom: 8,
    },
    // Both lines on a map pointed at one place, whose capsule is a glyph narrower (#160).
    mapHeaderFocused: { paddingRight: FOCUSED_MAP_HEADER_TRAILING_INSET },
    // The same line's room when there is nothing to say in it (#158): what stands under it — a notice, a
    // focused map's *Directions*, the map — would otherwise rise into the capsule, which floats beside
    // the title.
    mapSummaryRoom: { height: 23 },
    // ── The map's marks (issue #84, the owner's pick D) ────────────────────────────────────
    //
    // **Ink only**, as everywhere else in Ponor (§0.1): `fg` and `surface`, one way round or the
    // other, and the label's two grey steps. The marks are small so the map stays readable, and
    // what tells the three kinds apart is shape first — a hollow dot, an ink pill with a figure, a
    // square with a shop — and the name beside each one second.
    //
    // A mark's name goes to its right or its left — `placeLabels` (domain/mapLabels.ts) says which,
    // or that there is no room for one at all.
    // **On iOS: the 22 pt box Apple Maps centres on the coordinate** (`MAP_PIN`), with the mark's
    // slot centred on it and the name beside it, both overflowing it (DiveMap.tsx, `MapMarkItem`).
    mapPin: {
      width: MAP_PIN,
      height: MAP_PIN,
    },
    mapPinSlot: {
      position: 'absolute',
      left: (MAP_PIN - MAP_MARK_SLOT) / 2,
      top: (MAP_PIN - MAP_MARK_SLOT) / 2,
      width: MAP_MARK_SLOT,
      height: MAP_MARK_SLOT,
      alignItems: 'center',
      justifyContent: 'center',
    },
    // The name's lane on iOS: out of the flow, level with the box, `MAP_LABEL_MAX` wide so the
    // pill inside can take its own width; `left` or `right` is set per mark. A name on the left
    // sits at the lane's far end, against the mark.
    mapLabelLane: {
      position: 'absolute',
      top: (MAP_PIN - MAP_LABEL_HEIGHT) / 2,
      width: MAP_LABEL_MAX,
      height: MAP_LABEL_HEIGHT,
      flexDirection: 'row',
    },
    mapLabelLaneLeft: {
      justifyContent: 'flex-end',
    },
    // **On Android: a row** — the mark's slot, its name, and an invisible copy of the name on the
    // far side (`mapLabelGhost`) so the mark is the row's centre for `anchor`.
    mapMarkRow: {
      flexDirection: 'row',
      alignItems: 'center',
    },
    mapMarkRowLeft: {
      flexDirection: 'row-reverse',
    },
    mapMarkSlot: {
      width: MAP_MARK_SLOT,
      height: MAP_MARK_SLOT,
      alignItems: 'center',
      justifyContent: 'center',
    },
    // The chosen mark's halo: `fg` at a sixth of its strength, a disc behind the grown mark. The
    // canvas's "selected" is size, a halo and an ink label — no hue, and no inverted fill, which
    // `action` (= `fg`) could not give the ink pill anyway.
    mapMarkHalo: {
      position: 'absolute',
      width: MAP_HALO_SIZE,
      height: MAP_HALO_SIZE,
      borderRadius: MAP_HALO_SIZE / 2,
      backgroundColor: theme.fg,
      opacity: 0.16,
    },
    // A community site: a small hollow dot with an ink pip — "a dive site is here", nothing more.
    mapDot: {
      width: MAP_DOT,
      height: MAP_DOT,
      borderRadius: MAP_DOT / 2,
      borderWidth: 2,
      borderColor: theme.fg,
      backgroundColor: theme.surface,
      alignItems: 'center',
      justifyContent: 'center',
    },
    mapDotChosen: {
      width: MAP_DOT * MAP_CHOSEN,
      height: MAP_DOT * MAP_CHOSEN,
      borderRadius: (MAP_DOT * MAP_CHOSEN) / 2,
    },
    // A community site still in review (#56, the admin's map only): hollow in the page's own
    // colour with a dashed ink edge — a place that is not published yet. Ink, never hue (§0.1).
    mapDotInReview: {
      backgroundColor: theme.bg,
      borderStyle: 'dashed',
    },
    mapDotPip: {
      width: 5,
      height: 5,
      borderRadius: 2.5,
      backgroundColor: theme.fg,
    },
    // The diver's own place: an ink pill carrying its dive count (§3: "badge = count per site"),
    // always the count, `1` included. The `surface` ring keeps it off the map's own ink.
    mapCount: {
      minWidth: MAP_COUNT,
      height: MAP_COUNT,
      borderRadius: MAP_COUNT / 2,
      paddingHorizontal: 5,
      borderWidth: 2,
      borderColor: theme.surface,
      backgroundColor: theme.fg,
      alignItems: 'center',
      justifyContent: 'center',
    },
    mapCountChosen: {
      minWidth: MAP_COUNT * MAP_CHOSEN,
      height: MAP_COUNT * MAP_CHOSEN,
      borderRadius: (MAP_COUNT * MAP_CHOSEN) / 2,
    },
    mapCountLabel: {
      fontFamily: fonts['mono-medium'],
      fontSize: 11,
      color: theme.surface,
    },
    mapCountLabelChosen: {
      fontSize: 13,
    },
    // A dive centre: a small square with the shop — a building, not a place in the water (§3: a
    // centre must never read as a site).
    mapSquare: {
      width: MAP_SQUARE,
      height: MAP_SQUARE,
      borderRadius: 5.5,
      borderWidth: 1.5,
      borderColor: theme.fg,
      backgroundColor: theme.surface,
      alignItems: 'center',
      justifyContent: 'center',
    },
    mapSquareChosen: {
      width: MAP_SQUARE * MAP_CHOSEN,
      height: MAP_SQUARE * MAP_CHOSEN,
      borderRadius: 7,
    },
    // A centre still in review (#56): hollow and dashed, as `mapDotInReview`.
    mapSquareInReview: {
      backgroundColor: theme.bg,
      borderStyle: 'dashed',
    },
    // A centre the diver has dived with, in the centre picker's map (#30): the square filled, as
    // the diver's own sites are the only solid round marks — a place you have been out-ranks the
    // rest in ink, never in colour (§0.1). `fg` inside a `surface` edge, the count pill's pairing.
    mapSquareDived: {
      backgroundColor: theme.fg,
      borderColor: theme.surface,
    },
    // **The dropped pin** (#30): `MAP_PIN_HEAD` and `MAP_PIN_HEIGHT` above say what it is. The
    // placing screen draws it over its map's centre; on the picker's map it hangs in
    // `mapDroppedPinFrame`, below.
    mapDroppedPin: {
      width: MAP_PIN_HEAD,
      height: MAP_PIN_HEIGHT,
      alignItems: 'center',
    },
    // **The pin's frame as a marker**: a square twice the pin's height, the pin at its top, so the
    // tip is the frame's centre. On iOS it is centred on the 22 pt box (`mapPin`), as every mark
    // is, and both are kept real views (`collapsable={false}`): Apple Maps sizes a marker from its
    // first subview, and React Native flattens a view that only lays out — on the simulator the box
    // was flattened away, the pin itself was measured, and its point drew 6 pt up and left of the
    // tapped spot. Kept, the point lands within half a point. Android draws the frame as it is.
    mapDroppedPinFrame: {
      position: 'absolute',
      left: MAP_PIN / 2 - MAP_PIN_HEIGHT,
      top: MAP_PIN / 2 - MAP_PIN_HEIGHT,
      width: 2 * MAP_PIN_HEIGHT,
      height: 2 * MAP_PIN_HEIGHT,
      alignItems: 'center',
    },
    mapDroppedPinFrameAndroid: {
      width: 2 * MAP_PIN_HEIGHT,
      height: 2 * MAP_PIN_HEIGHT,
      alignItems: 'center',
    },
    mapDroppedPinHead: {
      width: MAP_PIN_HEAD,
      height: MAP_PIN_HEAD,
      borderTopLeftRadius: MAP_PIN_HEAD / 2,
      borderTopRightRadius: MAP_PIN_HEAD / 2,
      borderBottomRightRadius: MAP_PIN_HEAD / 2,
      borderBottomLeftRadius: 0,
      borderWidth: 2,
      borderColor: theme.surface,
      backgroundColor: theme.fg,
      alignItems: 'center',
      justifyContent: 'center',
      transform: [{ rotate: '-45deg' }],
    },
    mapDroppedPinDot: {
      width: 9,
      height: 9,
      borderRadius: 4.5,
      backgroundColor: theme.surface,
    },
    // The name beside a mark: a muted pill (`mapLabel`, tokens.js) with a pointer at the mark.
    // Chosen, it turns to ink — the one inverted thing on the map, as a chosen chip is (§0.6).
    mapLabel: {
      maxWidth: MAP_LABEL_PILL_MAX,
      height: MAP_LABEL_HEIGHT,
      borderRadius: 6,
      paddingHorizontal: MAP_LABEL_PADDING,
      justifyContent: 'center',
      backgroundColor: theme.mapLabel,
    },
    mapLabelChosen: {
      backgroundColor: theme.action,
    },
    // Android's invisible copy of a name on a mark's far side, which keeps the row symmetric about
    // the mark so the mark is the row's centre (DiveMap.tsx, `MapMarkItem`). Never seen.
    mapLabelGhost: {
      opacity: 0,
    },
    mapLabelText: {
      fontFamily: fonts['sans-medium'],
      fontSize: 12.5,
      color: theme.mapLabelFg,
    },
    mapLabelTextChosen: {
      color: theme.actionFg,
    },
    // The pointer: a small square turned 45°, half under the pill's edge nearest the mark.
    mapLabelPointer: {
      position: 'absolute',
      top: MAP_LABEL_HEIGHT / 2 - 4,
      width: 8,
      height: 8,
      transform: [{ rotate: '45deg' }],
      backgroundColor: theme.mapLabel,
    },
    mapLabelPointerChosen: {
      backgroundColor: theme.action,
    },
    mapLabelPointerRight: {
      left: -3,
    },
    mapLabelPointerLeft: {
      right: -3,
    },
    // ── The filter's glyphs: each kind's own mark, small (issue #84) ──
    // Drawn in the capsule's ink, which inverts with the switch: the `On` styles are the same
    // shapes in `actionFg` on `action`, for a switch that is on.
    // Your sites' is the map's own pill (`mapCount`) with Ponor's mark in it, the Dives tab's
    // picture (#158): #84 drew a figure there, and it read as a count that matched nothing. On, the
    // pill is `actionFg` in an `action` ring, its mark `action`.
    mapKindMineOn: {
      backgroundColor: theme.actionFg,
      borderColor: theme.action,
    },
    // The mark's own proportions, 360 × 209 (`emptyMark`'s note says why both are stated).
    mapKindMark: {
      width: 14,
      height: (14 * 209) / 360,
      tintColor: theme.surface,
    },
    mapKindMarkOn: {
      tintColor: theme.action,
    },
    mapKindDot: {
      width: 15,
      height: 15,
      borderRadius: 7.5,
      borderWidth: 2,
      borderColor: theme.fg,
      backgroundColor: theme.surface,
      alignItems: 'center',
      justifyContent: 'center',
    },
    mapKindDotOn: {
      borderColor: theme.actionFg,
      backgroundColor: theme.action,
    },
    mapKindPip: {
      width: 5,
      height: 5,
      borderRadius: 2.5,
      backgroundColor: theme.fg,
    },
    mapKindPipOn: {
      backgroundColor: theme.actionFg,
    },
    mapKindSquare: {
      width: 18,
      height: 18,
      borderRadius: 5,
      borderWidth: 1.5,
      borderColor: theme.fg,
      alignItems: 'center',
      justifyContent: 'center',
    },
    mapKindSquareOn: {
      borderColor: theme.actionFg,
    },
    // ── The sheet of what the map shows (issue #113) ─────────────────────────────────────────
    // The ⋯ sheet's cards (`recordSheetAction`), 8 apart as the canvas spaces a sheet's parts. **A
    // kind that is on is the card in a 1.5 ink outline, and an off one's name is muted** — the
    // owner's pick on the board's round 2, after round 1's inverted card was too loud. The off card
    // carries the same border in its own fill, so the two are one size and nothing shifts on a press.
    mapLayerList: { gap: 8 },
    mapLayerRowOutlined: { borderWidth: 1.5, borderColor: theme.fg },
    mapLayerRowPlain: { borderWidth: 1.5, borderColor: theme.sheetItem },
    mapLayerNameOff: { color: theme.fgMuted },
    // The kind's mark in a box the width of the widest (the count pill), so the names line up.
    mapLayerGlyph: { width: 28, alignItems: 'center' },
    // **The sheet a tapped mark opens** (§3: "tapping a site shows your dives there with a
    // depth/temp summary"), anchored over the bottom of the map.
    //
    // **Absolute rather than a sibling below the map**, so the map keeps its size when a site
    // is selected: a map that resized under the diver's finger would move every other mark away
    // from the one they were aiming at. `maxHeight` in per cent rather than points because what
    // it is protecting is the map, not the list — the sheet may never take more than half the
    // surface it is describing, on a phone or on an iPad.
    //
    // `surface` with the app's own hairline and a rounded top: the same card `noticeBanner`
    // above is, at the scale of a panel. Rounded at the top only, since the bottom runs off the
    // screen edge behind the tab bar.
    // Where the sheet stands: the whole of the map's region, and it takes no touch of its own.
    mapSheetPlace: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
    mapSheet: {
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: 0,
      maxHeight: '50%',
      backgroundColor: theme.surface,
      borderTopWidth: 1,
      borderTopColor: theme.border,
      borderTopLeftRadius: 16,
      borderTopRightRadius: 16,
    },
    // The same sheet beside the rail (#143): a card in the corner, as wide as the list of dives it
    // holds, with the map in sight on every side of it.
    mapCardPlace: {
      left: MAP_CARD_INSET,
      right: 'auto',
      bottom: MAP_CARD_INSET,
      width: LIST_WIDTH,
      // Under the map's own head, its title and its count: in a low window the card gives way to them.
      top: 72,
      justifyContent: 'flex-end',
    },
    mapCard: {
      position: 'relative',
      maxHeight: 420,
      flexShrink: 1,
      overflow: 'hidden',
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 16,
    },
    // Its title row: the site's name, and the way out at the trailing edge. `space-between`
    // rather than `marginLeft: 'auto'` on the control, because both children are always drawn
    // here — unlike the dive detail's bar, whose back control disappears in the wide layout.
    mapSheetHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 12,
      paddingHorizontal: CONTENT_INSET,
    },
    // The site's name. `headingTitle` rather than `screenHeading`: it shares its line with the
    // close control, so it has to be free to wrap rather than squeeze that control off the row
    // — §0.5's "Czech runs 20–30 % longer", the same answer `tripTitle` gives.
    mapSheetTitle: headingTitle,
    // **The way out of the sheet, in the app's one treatment for a way out** (§0.6: "Leaving a
    // screen has one treatment everywhere" — mono, muted, small, and it must never compete with
    // the content beside it). `backControl`'s own definition, so this cannot become a third
    // spelling of the dive detail's back and the form's `‹ Cancel`. No `paddingHorizontal` of
    // its own: the row above already sets the column, and a second inset would push the
    // control's 48 dp box off the screen's trailing edge.
    mapSheetClose: backControl,
    mapSheetCloseLabel: backControlLabel,
    // §3's "depth/temp summary" — `formatSiteSummary` (format/display.ts) owns every word.
    // `divesSummary`'s treatment for the same reason it is used above: one vocabulary for a
    // muted mono line of figures under a heading. **No colour**, and the `deepest` in it is
    // why that is a rule: an aggregate over the dives at a place is a claim no single band is
    // true of (§0.6, the Dives header's own argument).
    mapSheetSummary: {
      fontFamily: fonts.mono,
      fontSize: 11.5,
      color: theme.fgMuted,
      paddingHorizontal: CONTENT_INSET,
      paddingBottom: 8,
    },
    // What the catalogue knows about the place, under the figures of the diver's own dives there —
    // `formatSiteGlance`. Archivo rather than mono: §0.2 splits the two faces on content, and
    // "Croatia · 34 m · Boat" is a list of names with one figure in it rather than a line of figures.
    // With no figures above it the line takes their place and their face (#158, the board's).
    mapSheetFacts: {
      fontFamily: fonts.sans,
      fontSize: 14,
      color: theme.fgMuted,
      paddingHorizontal: CONTENT_INSET,
      paddingBottom: 12,
    },
    // The first lines of what a place is (#158), in the description's own measure
    // (`catalogueDescription`). Margins rather than padding: text cut at three lines shows a sliver of
    // the fourth in its own padding. It gives way before the way to the page does, at large text sizes.
    mapSheetText: {
      fontFamily: fonts.sans,
      fontSize: 15,
      lineHeight: 21,
      color: theme.fg,
      flexShrink: 1,
      marginHorizontal: CONTENT_INSET,
      marginTop: 2,
      marginBottom: 6,
    },
    // **What the Map tab says when a filter the diver switched on could not be read, and there
    // is still a map to draw** (M3e). `noticeBanner`'s shape, the same card the reorder, the
    // settings read and the sync failure already use, rather than an eleventh copy of ten
    // properties — this is the same kind of object: a sentence about something that failed,
    // sitting above content that did not.
    //
    // It exists because the filter created a state modes never had. A mode drew one population,
    // so a failed read meant an empty screen and the sentence could simply *be* the screen
    // (`centerFill`/`messageText`, still what happens when nothing at all can be drawn). With
    // three filters at once the catalogue can fail while the diver's own dives are on the map,
    // and a screen that reported nothing would quietly show fewer marks than were asked for.
    mapNotice: noticeBanner,
    mapNoticeText: noticeBannerText,
    // **The first download failed, and *Try again*** (#106, `CatalogueDownloadNotice`): the Map's card with
    // an act in it, on the Map, in the two directories, on the page of what the diver added (#150), on the
    // search page that opens them and on the picker's pages. `Leading` is the gap above it where nothing else brings one: a title with no count under it, a
    // search field, a row.
    downloadNotice: noticeWithAct,
    downloadNoticeLeading: { marginTop: 8 },
    downloadNoticeText: noticeBannerText,
    // **A focused map's *Directions*** (issue #21), in the app's one column, directly under the summary
    // line. The ways into the two catalogue directories shared this row from M3c and M3f until #160,
    // which gave the map its height back: they stand on the search page now.
    mapDirectionsRow: {
      flexDirection: 'row',
      paddingHorizontal: CONTENT_INSET,
      paddingBottom: 8,
    },
    // §0.5's 48 dp floor on the Pressable, centred around a visually smaller pill — the "small
    // visible control, generous hidden target" split `dayStripAction` already
    // makes, and the reason the pill is nested rather than being the Pressable itself.
    mapPillBox: mapAction,
    // The pill and its label: `actionPill`/`actionPillLabel` at the top of this function, the
    // same quiet bordered control §0.6 gives the day strip. One definition
    // under a name that says where it is placed — a second set of pill properties for one screen
    // is the drift §4.1 is about.
    // A row since #5, so the line-size › or ↗ can follow the words (`MapPill`'s `mark`).
    mapPill: { ...actionPill, flexDirection: 'row', alignItems: 'center' },
    mapPillLabel: actionPillLabel,
    // **What a place's sheet offers about its place** (M3f; every sheet's since #158): the way to its
    // page, and a new dive there (#157), drawn only where the catalogue knows the place the sheet is
    // about. The same pill as `mapDirectionsRow`'s, one screen region down, in the sheet's own card
    // rather than under the header.
    //
    // A row, so the pills hug their words at the leading edge: a lone pill as the sheet's direct child
    // was stretched, and `mapAction`'s centring drew it in the middle of a card whose every other line
    // is left-aligned. **It wraps**: two pills at a large text size, or in Czech, are wider than a small
    // phone, and the second goes under the first rather than out of the sheet.
    //
    // The inset is the row's because `mapSheet` sets no column of its own (`mapSheetHeader`,
    // `mapSheetSummary` and `mapSheetFacts` all pad by `CONTENT_INSET`), less the 4 between a pill and
    // the edge of its 48 dp box, so the pill itself stands on the column.
    mapSheetActions: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: CONTENT_INSET - 4 },
    // The dive rows inside the sheet. Its bottom padding is composed at the call site from
    // `sheetBottomInset` (this module's own owner of "how far above the bottom edge content
    // may end"), because the sheet's own bottom edge is the display's and the tab bar is in
    // front of it — the exact defect that constant was written for, arriving on a second
    // screen.
    mapSheetList: {},
    // ------------------------------------------------------------------------------------
    // The Stats tab (StatsScreen.tsx — DESIGN.md §3's Stats bullet, M3a; the canvas's screen 13
    // since #4)
    // ------------------------------------------------------------------------------------
    //
    // **Two vocabularies, one per kind of figure.** M3a built this screen as a column of §0.6's
    // rows under cluster labels, reading `formField`, `formFieldRow` and `formFieldLabel` exactly
    // as Settings does, to a brief of "do not invent a card". #4 retired that brief: the owner's
    // canvas draws the logbook's figures as tiles, so the keys from `statsLine` down are this
    // screen's own (DESIGN.md §0.6 lists them, §10 records the change). The Gas group kept the
    // rows — a tile is one figure about the period, a Gas row one about the last dives with gas —
    // so the keys from here to `rmvSparkCell` (the scroll, the title, the Gas group's heading and
    // figure, the captions every sentence on the screen shares, and the sparkline) are M3a's and
    // M3d's, unchanged.
    //
    // **Colour on the band bars and nowhere else** (§0.1). Every figure on this screen is an
    // aggregate over a set of dives, and no single depth band is true of a set (§10 has ruled it
    // for M1l's summary line and M2n's map pins), so the Deepest and Avg depth tiles stay ink: the
    // deepest dive is a real depth, but its tile is about the period, beside `Dives` and
    // `Underwater`, and colouring it would make hue mean "this one happens to be a depth". A band
    // bar is different — every dive it counts is in its band — so it takes the band's colour,
    // composed onto `statsBandCell` at the call site (`DepthBandChart`).
    statsScroll: rowScroll,
    // **`rowScrollContent`'s gap without its `paddingTop`, and that is not a tidy-up.** This
    // screen has branches that draw no scroll at all — a failed read, and a read that has not
    // answered — so the title cannot take its top clearance from a container only one branch
    // renders, or it would sit 4 pt higher on the other two. `statsHeading` below carries
    // `SCREEN_HEADING_TOP` itself, exactly as `divesTitle` and `mapTitle` do for the same
    // reason, and this must therefore not add it a second time. The `gap` is the shared half
    // and is the same 20 the form and Settings space their groups by.
    //
    // `paddingBottom` is composed at the call site from `screenBottomInset(insets.bottom)`, the
    // same near-duplicate `settingsContent` names above: this ScrollView is its root's only
    // child, so it runs to the bottom of the display and its last row scrolls under the tab
    // bar's Liquid Glass without it.
    statsContent: { ...pageColumn, gap: 20 },
    // Two columns (#143): 536 for the tiles and the bands, as the board draws them at the page's full
    // 924, and in the same proportion under it.
    statsWide: { maxWidth: STATS_TWO_COLUMNS },
    statsColumns: { flexDirection: 'row', gap: 16 },
    statsLeft: { flexGrow: 536, flexBasis: 0 },
    statsRight: { flexGrow: STATS_TWO_COLUMNS - 536 - 16, flexBasis: 0, paddingTop: 8, gap: 20 },
    // With no countries above it the gas starts where they would have.
    statsGasAlone: { paddingTop: 24 },
    // The large title. `settingsHeading`'s twin apart from that top padding, and deliberately
    // its own key rather than a shared one: what makes them alike is that neither screen floats
    // a capsule beside its title, so neither needs a trailing cap — a fact about what each
    // screen contains, not one rule two screens obey (`divesTitle` and `mapTitle` differ from
    // both, and from each other, for exactly that reason). `screenHeading` is the shared half,
    // and with `SCREEN_HEADING_TOP` it is what puts "Stats" on the same line as "Dives", "Map"
    // and "Settings".
    statsHeading: {
      ...pageColumn,
      ...screenHeading,
      paddingHorizontal: CONTENT_INSET,
      paddingTop: SCREEN_HEADING_TOP,
    },
    // A group of counters — §0.6's cluster label, the same treatment *Conditions* and *Gas &
    // cylinders* wear on the form and the detail and *Certifications* wears on Settings.
    // Identical to `settingsSectionTitle`, and its own key for the reason that one is: the
    // padding belongs to a block heading, and a shared key would assert that restyling one
    // screen's groups must move the other's.
    statsSectionTitle: {
      ...clusterLabel,
      paddingHorizontal: CONTENT_INSET,
      paddingBottom: 8,
    },
    // A counter's figure, in the row's trailing slot — `rowValueMono`, i.e. §0.6's "figures in
    // mono... with tabular figures", which is what makes a column of totals line up on the
    // decimal point. Only the Gas rows use it now (the tiles above have their own figure
    // style). Every value on this screen is a figure, so unlike the detail and the form
    // there is no sans-faced sibling to choose between at the call site: there is nothing here
    // a diver typed.
    //
    // `flexShrink: 1` so a long value (Czech's own longer spelling of "down from 16.1 l/min")
    // gives way rather than pushing its label off the row — §0.5.
    statsValue: {
      ...rowValueMono,
      flexShrink: 1,
    },
    // A figure with nothing behind it, and the caption that explains one when the reason is
    // structural rather than a diver's omission. `captionBlock`/`captionText` at the top of
    // this function — the same sentence-under-a-row treatment Settings and the account screen
    // already share, rather than a fourth definition of muted Archivo.
    statsCaption: captionBlock,
    statsCaptionText: captionText,
    // **§3's RMV, as a shape beside its number** (M3d — `RmvSparkline`, components/
    // RmvSparkline.tsx). One bar per dive in the window the figure is averaged over, oldest at
    // the leading edge, in the middle of the row the label and the figure already occupy.
    //
    // **Not a card and not a panel**: these three keys add a shape to `formFieldRow`, the row
    // the Gas group is built from (the screen's tiles are #4's, for the figures about a period;
    // the RMV is about the last dives with gas, and stays a row), and nothing about the row
    // changes when they are drawn — `rmvSparkline`'s height is `RMV_SPARK_STEPS` cells whatever
    // the data, so the row's 48 dp floor is never what is holding it open and a logbook that
    // gains its first gas dive does not move the rows beneath it.
    //
    // `marginStart: 'auto'` is what puts the shape **against the figure** rather than adrift
    // in the middle of the row: `formFieldRow` is `space-between`, so with three children the
    // free space would otherwise fall on both sides of this one. An auto margin takes that
    // space before `justifyContent` can, leaving the row's own 12 pt gap between the last bar
    // and the number it is the shape of.
    rmvSparkline: {
      flexDirection: 'row',
      alignItems: 'flex-end',
      gap: 3,
      marginStart: 'auto',
    },
    // One dive's bar: a fixed-height track its cells stack up from the bottom of, so every bar
    // shares a baseline and a short one is short rather than merely low. The track is the
    // tallest bar by construction (`RMV_SPARK_STEPS` cells), never a rounded number typed
    // beside them — a track and a ladder that disagreed would clip the tallest bar or float
    // it, and this is the same tie `ratingDotField` makes between a dot's size and its radius.
    rmvSparkBar: {
      height: RMV_SPARK_STEPS * RMV_SPARK_CELL,
      justifyContent: 'flex-end',
    },
    // The unit a bar is drawn in. **Monochrome, and `fgMuted` specifically** — §0.1 spends
    // colour on depth and an RMV is not a depth at all, so there is no band this could borrow
    // even if an aggregate were allowed one (§10 has ruled that twice: M1l's summary line and
    // M2n's map pins). Muted rather than `fg` for the reason §0.6 gives a row's metadata that
    // ink: the figure is what the row is for, and the shape is beside it.
    //
    // Square, with no radius and no gap between cells, so a bar reads as one bar: the cells
    // are how its height is expressed, not something a diver is meant to count.
    rmvSparkCell: {
      width: 5,
      height: RMV_SPARK_CELL,
      backgroundColor: theme.fgMuted,
    },
    // **The Stats tab's year-by-year screen** (#4): a line under the title, year chips, tiles, a
    // count per depth band and a country list. Built from the tokens and shared definitions
    // above; the measures are the design board's *New values to tokenise*.
    //
    // The line under the title (the currency, and the refresher): mono, muted, 5 under the
    // title as the board sets it. Sentences under a figure keep `statsCaption`'s treatment
    // instead.
    statsLine: {
      fontFamily: fonts.mono,
      fontSize: 11.5,
      color: theme.fgMuted,
      paddingHorizontal: CONTENT_INSET,
      paddingTop: 5,
    },
    // The year chips. A chip is the 48 dp target (§0.5) around a 36 pill — the day strip's
    // split — so `statsChip` is the pressable and `statsChipPill` the thing seen. The pill is
    // `valuePill`'s shape, `surface` at rest and `selectedFill` when chosen; the label is
    // `actionPillLabel`, `selectedInk` when chosen. The row starts 8 below the line (the
    // board's header padding).
    // The chip row: *All time* pinned at the content column's leading edge, the years in a
    // sideways scroll beside it (board b4: "All time never scrolls away"). The scroll starts the
    // chips' own gap (8) after All time, so a year passes out of sight there — clipped on the
    // ground, never sliding under the pinned chip — and runs on to the screen's edge; scrolled
    // to the end, the oldest year rests on the column's trailing inset.
    statsChipRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingLeft: CONTENT_INSET,
      paddingTop: 8,
    },
    statsChipYears: { flex: 1, marginLeft: 8 },
    statsChipYearsContent: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingRight: CONTENT_INSET,
    },
    statsChip: {
      minHeight: 48,
      minWidth: 48,
      justifyContent: 'center',
    },
    statsChipPill: {
      minHeight: 36,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 14,
      borderRadius: 999,
      backgroundColor: theme.surface,
    },
    statsChipPillChosen: selectedFill,
    statsChipLabel: actionPillLabel,
    statsChipLabelChosen: selectedInk,
    // The tiles: rows of equal cards on `surface`, the figure in mono and its unit beside it in
    // the sans face. Ink, not depth colour — a tile's depth is an aggregate (§0.1, §10).
    statsTiles: {
      gap: 12,
      paddingHorizontal: CONTENT_INSET,
      paddingTop: 8,
    },
    statsTileRow: {
      flexDirection: 'row',
      gap: 12,
    },
    statsTile: {
      flex: 1,
      backgroundColor: theme.surface,
      borderRadius: 12,
      padding: 16,
      gap: 6,
    },
    statsTileLabel: {
      fontFamily: fonts.mono,
      fontSize: 10.5,
      color: theme.fgMuted,
      textTransform: 'uppercase',
      letterSpacing: 1.5,
    },
    statsTileFigure: {
      fontFamily: fonts['mono-medium'],
      fontSize: 20,
      fontVariant: ['tabular-nums'],
      color: theme.fg,
    },
    statsTileUnit: {
      fontFamily: fonts.sans,
      fontSize: 13.5,
      color: theme.fgMuted,
    },
    // A band's row: range, bar, count. The bar is `BAND_BAR_STEPS` equal cells in a track; a
    // painted one takes the band's colour composed at the call site (`DepthLegend`'s rule — the
    // colour depends on the band as well as the scheme), the rest stay clear. The first and last
    // painted cells round the bar's ends.
    statsBandRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      paddingHorizontal: CONTENT_INSET,
      paddingVertical: 6,
    },
    statsBandLabel: {
      minWidth: 58,
      fontFamily: fonts.mono,
      fontSize: 11.5,
      color: theme.fgMuted,
    },
    statsBandTrack: {
      flex: 1,
      flexDirection: 'row',
      height: 8,
    },
    statsBandCell: {
      flex: 1,
      height: 8,
    },
    statsBandCellFirst: {
      borderTopStartRadius: 999,
      borderBottomStartRadius: 999,
    },
    statsBandCellLast: {
      borderTopEndRadius: 999,
      borderBottomEndRadius: 999,
    },
    statsBandCount: {
      minWidth: 26,
      textAlign: 'right',
      fontFamily: fonts.mono,
      fontSize: 11.5,
      fontVariant: ['tabular-nums'],
      color: theme.fg,
    },
    // A country's row: the name in the sans face, its dive count in mono, and what follows
    // smaller and muted. `hairlineRow`'s 48 floor and top rule, as the Gas rows below it have —
    // the list is rows on the column's hairlines, not cards.
    statsCountryRow: {
      ...hairlineRow,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 12,
      paddingVertical: 12,
    },
    // The rule that closes the list when a caption follows it (the dives with no country), so
    // the sentence sits under the list rather than inside its last row.
    statsCountryRule: {
      borderTopWidth: hairlineRow.borderTopWidth,
      borderTopColor: hairlineRow.borderTopColor,
    },
    statsCountryName: {
      flexShrink: 1,
      fontFamily: fonts.sans,
      fontSize: 15,
      color: theme.fg,
    },
    // `flexShrink: 1` and right-aligned so that at a large text size, or in Czech's longer
    // "68 ponorů · nejhlubší 41,2 m", the figure wraps inside its own block rather than taking
    // the row and leaving the name no room (§0.5: labels wrap, never vanish).
    statsCountryCount: {
      flexShrink: 1,
      textAlign: 'right',
      fontFamily: fonts.mono,
      fontSize: 15,
      fontVariant: ['tabular-nums'],
      color: theme.fg,
    },
    statsCountryRest: {
      fontFamily: fonts.mono,
      fontSize: 11.5,
      color: theme.fgMuted,
    },
    // `statsSectionTitle`'s label with the clearances this screen's sections take: 18 above and
    // 8 below the bands, 24 above and 6 below the countries.
    statsSectionLabel: {
      ...clusterLabel,
      paddingHorizontal: CONTENT_INSET,
      paddingTop: 18,
      paddingBottom: 8,
    },
    statsSectionLabelCountries: {
      ...clusterLabel,
      paddingHorizontal: CONTENT_INSET,
      paddingTop: 24,
      paddingBottom: 6,
    },
    // ------------------------------------------------------------------------------------
    // The search screen (SearchScreen.tsx — DESIGN.md §3, measured off iOS 26 Messages)
    // ------------------------------------------------------------------------------------
    // The dock the field sits in, at the BOTTOM of the screen, where the keyboard rises. It
    // mirrors the Dives screen's own top row turned the other way up — the same 12 dp gap
    // between the field and the capsule beside it — because it is the same pair of objects: a
    // capsule that fills the width and a capsule sized by its glyphs. Its own 24 dp either
    // side is what that row carried while it floated; the Dives capsule has since moved into
    // the dive list's own 16 dp column, and this screen has no list of rows to line up with. It
    // is IN FLOW rather than absolutely positioned, which is what lets `KeyboardAvoidingView`
    // lift it; `paddingBottom` is composed in at the call site from `insets.bottom`, the one
    // value a scheme-only sheet cannot know (the same composition `formFooter` already
    // makes).
    searchDock: {
      ...pageColumn,
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 24,
      paddingTop: 12,
      gap: 12,
    },
    // The results list's contentContainer. No top padding: nothing floats over this list —
    // the dock is a sibling below it, in flow — so the first result starts at the top of the
    // screen's own inset. A little at the bottom so the last row is not flush against the
    // dock's hairline-free edge.
    searchResults: {
      ...pageColumn,
      paddingBottom: 12,
    },
    // A heading over what was found, *SITES · 38* (#165), and *Browse* over the two lists (#160): the
    // picker's own (`pickerGroupTitle`). The places under it are `PlaceRow`s, the picker's as well.
    searchGroupTitle: {
      ...clusterLabel,
      paddingHorizontal: CONTENT_INSET,
      paddingTop: 16,
      paddingBottom: 8,
    },
    // **The two lists the page offers while nothing is typed** (#160), each name in ink with its count
    // muted before the ›. The picker's short row (`pickerActionRowShort`) and a region's count
    // (`regionRowCount`), one of each and no new value.
    searchBrowseRow: { ...pickerRowShape, minHeight: 48 },
    searchBrowseName: { ...suggestionName, flex: 1 },
    searchBrowseCount: {
      fontFamily: fonts.mono,
      fontSize: 12,
      fontVariant: ['tabular-nums'],
      color: theme.fgMuted,
    },
    // **A group's heading with an act beside it**: *Only yours · 5* and *Share all* on the page of what the
    // diver added (#126). The pill stands at the row's end and goes under the heading when a large text size
    // leaves no room for both; its 48 pt box sits on the rows' hairline as the heading's own 8 does. A sentence
    // about the act, why it is quiet, stands between the heading and the first row.
    searchGroupHead: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingTop: 6,
    },
    searchGroupAct: { paddingHorizontal: CONTENT_INSET },
    searchGroupWhy: { ...captionText, color: theme.fg, paddingHorizontal: CONTENT_INSET, paddingBottom: 10 },
    // The sentence under the rows: what the page searches, or what is missing from it meanwhile. The
    // picker's own (`pickerNote`, `pickerNoteText`).
    searchNote: captionBlock,
    searchNoteText: captionText,
    // DiveRow (§3: "row = number, site, depth · time chips, rating"). §0.5's tap-target
    // floor applies to the row as a whole, not just its icon-sized controls, hence
    // minHeight here rather than on some inner element.
    // `borderTopWidth`/`borderTopColor` (§0.6: "Chrome the type scale does not cover" —
    // "set on each row's top edge, not its bottom") are what stop a list of these from
    // reading as "one undifferentiated column." The edge is not interchangeable, and M1c
    // task 7 originally shipped this on the BOTTOM edge — the owner caught it in the
    // running app (M1c closing fixes) as a missing hairline under every trip header, with
    // a stray one appearing a row later than it should: a bottom edge draws row N's line
    // AFTER row N, so the header touched its first row with nothing under it, and the
    // line that should have read as "under the header" instead showed up between that
    // first row and whatever came next. Top fixes that: row N's own top edge draws the
    // line BEFORE it, so the hairline sits directly under whatever precedes the row — a
    // TripHeader, or (DayStrip.tsx) a DayStrip on a hand-orderable day, since that strip
    // carries no border of its own and the first row after it supplies the seam instead.
    // Every row still carries this same style regardless of position (this is one shared
    // StyleSheet entry, not computed per-row), so the group's LAST row draws a line above
    // itself exactly like every other row — there is simply nothing below it to draw one
    // against, and the next group's header/strip has no border either. That is what
    // closes a trip group on whitespace rather than a rule, per §0.6's own account, with
    // nothing extra needed from DivesScreen.tsx, which renders every row (plain or
    // mid-reorder) through this one style either way.
    diveRow: {
      minHeight: 48,
      justifyContent: 'center',
      gap: 6,
      paddingVertical: 10,
      paddingHorizontal: CONTENT_INSET,
      borderTopWidth: 1,
      borderTopColor: theme.border,
    },
    // The dive that stands open beside the list (#143): a step off the ground, as the rail's open tab.
    diveRowSelected: { backgroundColor: theme.surface },
    // `alignItems: 'flex-end'` is what lines depthValue up against the site name's own
    // baseline (§0.6) rather than the row's midline — diveRowMain's last line is the
    // site, so aligning both children's trailing edge puts the depth beside it rather
    // than beside the smaller dive-number label above it.
    diveRowTop: {
      flexDirection: 'row',
      alignItems: 'flex-end',
      justifyContent: 'space-between',
      gap: 12,
    },
    // Holds the dive number and site name stacked (§0.6: "above the site name"),
    // `flex: 1` so it takes the row's full width apart from what depthValue needs.
    diveRowMain: {
      flex: 1,
      gap: 2,
    },
    // M1c closing fixes, Important #4: no `gap` any more — DESIGN.md §0.6 specifies this
    // line as "middot-separated", and DiveRow.tsx now bakes a literal ` · ` between its
    // chips (matching heroSubline's own join elsewhere), so the separation is the
    // separator's own spacing, not a second, uncoordinated flex gap stacked on top of it.
    diveRowBottom: {
      flexDirection: 'row',
      alignItems: 'center',
    },
    // What an unfinished dive is missing (#40), under the row's lines: a small `surface` chip
    // with a pencil and the words, in ink. It says what is left to fill in, not what is wrong,
    // so it takes no hue (§0.1 — colour encodes depth and nothing else) and no border; the
    // row's own Pressable is the only control, the tag is not one. `marginTop` 3 on top of the
    // row's gap, so it sits a little apart from the metadata line above.
    diveMissingTag: {
      flexDirection: 'row',
      alignSelf: 'flex-start',
      alignItems: 'center',
      gap: 6,
      backgroundColor: theme.surface,
      borderRadius: 6,
      paddingTop: 5,
      paddingRight: 10,
      paddingBottom: 5,
      paddingLeft: 8,
      marginTop: 3,
    },
    diveMissingTagOnSurface: { backgroundColor: theme.bg },
    diveMissingTagText: {
      fontFamily: fonts['mono-medium'],
      fontSize: 11.5,
      lineHeight: 16,
      color: theme.fg,
    },
    // A label above the site name, not a headline (§0.6) — muted and small, so it
    // never competes with depthValue below for the row's one moment of emphasis.
    diveNumber: diveNumberLabel,
    diveSite: {
      flex: 1,
      fontFamily: fonts['sans-medium'],
      fontSize: 16,
      color: theme.fg,
      lineHeight: 20,
    },
    // The row's one line of text: the time and the duration, and the date before them where no header
    // states it (`metaText`, DiveRow.tsx). The middot before the rating wears it too.
    diveChip: {
      fontFamily: fonts.mono,
      fontSize: 11.5,
      color: theme.fgMuted,
      // Task 6 review, Important #1: pinned to `PROFILE_SPARK_HEIGHT` explicitly, rather than
      // left to whatever line box the platform's own font metrics produce for 11.5 pt type —
      // see that constant's own docblock for what happened while this was unset.
      lineHeight: PROFILE_SPARK_HEIGHT,
      // Whole-branch review, Important #2: RN's default `flexShrink` is 0, so a full metadata
      // line — a date, a time and a duration, which is what every screen but `DivesScreen`
      // shows — took its intrinsic width whatever else was in the row, and `diveSparkline` below
      // was left with nothing. This chip is the half that should give way: it truncates a figure
      // a diver can still read the rest of, where the shape beside it would simply cease to
      // exist. Paired with `numberOfLines={1}` in DiveRow.tsx, or shrinking alone would wrap it
      // onto a second line and grow the row — `profileReadout` further down carries the same
      // pairing and the same argument for why neither half works without the other.
      flexShrink: 1,
    },
    // Task 6's row sparkline (`ProfileSparkline`, components/ProfileSparkline.tsx) — the shape
    // sits AFTER whatever text/rating chips this row already has, at the trailing edge of
    // `diveRowBottom`'s flex row. It takes whatever the row has left (`flexGrow`) rather than a
    // fixed width: the metadata chips it follows are short and variable, and a guessed constant
    // would draw in less of the row than is actually free. `marginStart` keeps it off the chip
    // or the dots immediately before it; there is nothing to keep it off when it is the row's
    // ONLY child (a dive with a series but no other metadata — see DiveRow.tsx).
    //
    // **Whole-branch review, Important #2: this was `flex: 1`, and "whatever the row has left"
    // is not what that says.** RN's `flex: 1` is `flexBasis: 0` with a grow factor, so the shape
    // is sized from the SURPLUS after every sibling has taken its intrinsic width — and a
    // fully-logged, rated dive on a small phone leaves little: a date, a time range (the time in
    // alone since #10) and a duration at 11.5 pt mono, a middot, and five rating dots. With the range
    // they overran a 320 pt screen's content column. The shape then rendered 0 pt wide and the chip
    // beside it wrapped onto a second line, growing the row this file pinned `diveChip.lineHeight` to
    // keep still.
    //
    // So: a real basis it cannot be squeezed below (`flexShrink: 0`), and `diveChip` above
    // shrinks instead. 40 pt is a floor for a SHAPE — a dive's silhouette, not its detail, which
    // is §0.4's own division of labour between this and the number beside it.
    //
    // **The 40 was chosen, and since #10 it is measured.** It is one point per bucket at
    // `SPARK_BUCKETS`, the width below which the downsampling stops buying anything. On a 375 pt
    // phone the shape still reads at 40. What did not was the chip beside it, which lost the whole
    // duration, so the row says less instead (`timeChip`, DiveRow.tsx): the longest line there is,
    // `28. 12. 2026 · 11:20 · 103 min`, five dots and these 40 points take 327 pt at the default text
    // size, inside a 360 pt screen's content column. On a 320 pt one a dated line with a time and a
    // duration is still cut beside both the dots and the shape, the shortest by two characters; beside
    // one of the two it fits.
    diveSparkline: {
      flexGrow: 1,
      flexShrink: 0,
      flexBasis: 40,
      height: PROFILE_SPARK_HEIGHT,
      marginStart: 8,
    },
    // The row of rating dots (M1c task 7, §0.6: "Rating marks are drawn, not typed") — a
    // container now, not a Text style, since a rating is RATING_MAX small `View` circles
    // rather than a glyph string. `gap` alone spaces them; the dots supply their own size.
    diveRating: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
    },
    // One rating mark, filled or outlined — always this exact size, which is the whole
    // point: `●`/`○` render at different sizes in almost every typeface (DESIGN.md §0.6),
    // so a rating built from those glyphs looks broken. Every dot, filled or not, carries
    // this style; `ratingDotFilled` below only ever adds a fill on top of it, never
    // changing width/height, so a "3 of 5" rating can never read as anything but five
    // identical circles. `theme.fg`, not a depth colour (§0.1: colour encodes depth and
    // nothing else — this is chrome, not data).
    ratingDot: {
      width: 7,
      height: 7,
      borderRadius: 3.5,
      borderWidth: 1,
      borderColor: theme.fg,
    },
    ratingDotFilled: {
      backgroundColor: theme.fg,
    },
    // The same mark at the size a thumb picks rather than the size an eye reads (M1h): the
    // dive form's rating is five *controls*, and a 7 px circle inside a 48 dp target reads as
    // five specks scattered across a row. Everything except the geometry is `ratingDot`'s,
    // deliberately — same border, same ink, and `ratingDotFilled` above composes on top of
    // this one unchanged, which is what keeps §0.6's actual rule ("draw both as circles of
    // one diameter, filled or outlined") true of the row and the form at once. A second
    // *filled* style per size is what would break it, so there isn't one.
    ratingDotField: {
      width: RATING_DOT_FIELD_SIZE,
      height: RATING_DOT_FIELD_SIZE,
      borderRadius: RATING_DOT_FIELD_SIZE / 2,
      borderWidth: 1,
      borderColor: theme.fg,
    },
    // §0.5's floor around one rating dot: "Tap targets never below 48 dp." Each dot is its
    // own control — tapping the third gives a rating of three — so the floor applies to each
    // of them and not to the row they sit in, which is the same reading that put `minHeight:
    // 48` on `formChip` rather than on `formChipRow`.
    ratingTarget: {
      width: RATING_TARGET_SIZE,
      height: RATING_TARGET_SIZE,
      // Centred, and it stays centred: the dot is what a diver aims at, so the slack around
      // it has to sit on both sides — `flex-start` would put every dot on the leading edge of
      // its own target and hand the 30 dp to its right to the WRONG dot, so a thumb landing
      // just left of the third circle would set a rating of two. What the centring costs is
      // 15 dp of leading indent for the first dot, and that is `formRatingRow`'s to give back.
      alignItems: 'center',
      justifyContent: 'center',
    },
    // ReorderControls (§2.5: hand-order same-day dives with no entry time). M1c task 6
    // (DESIGN.md §0.6) moved the arrows OUT of a separate column beside the row — the
    // old `reorderRow`/`reorderRowContent`/`reorderButtonColumn` trio this replaces,
    // whose taller two-button stack forced the whole row to grow to fit it — and INTO
    // the exact slot DepthValue occupies (DiveRow.tsx's `depthSlot` prop). `reorderArrows`
    // is that slot's content: just the two buttons side by side, sized to fit beside a
    // site name rather than to dictate the row's own height.
    //
    // It is also what supplies the room `ARROW_HIT_SLOP` (ReorderControls.tsx) needs. A
    // touch is delivered only to a view whose every ANCESTOR contains the point too, so
    // slop reaching outside this box does nothing at all: with this row sized to its 26 dp
    // children and sitting flush against `diveRowTop`'s trailing edge, the arrows' real
    // target was about 37 x 41, not the 48 x 48 both their comments claimed. `minHeight`
    // plus `paddingHorizontal` put that slack INSIDE this view, where it counts; the 14 dp
    // gap keeps the two buttons' slop from meeting, so a tap just to the right of the up
    // arrow still moves the dive up rather than landing on the down arrow drawn over it.
    reorderArrows: {
      minHeight: 48,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 14,
      paddingHorizontal: 7,
    },
    // 34 x 26 (task brief's Constraints), not the 48 x 48 box this used to be: at 48 x 48
    // PER button, two of them beside a row made that row roughly 1.5x taller than its
    // untimed-free neighbours — the exact problem this task exists to fix. The 48 dp
    // tap-target floor (§0.5) still applies, but via `hitSlop` (ReorderControls.tsx's
    // `ARROW_HIT_SLOP`) rather than the visible box, so the touch target can stay
    // generous without the row growing to fit it.
    reorderButton: {
      width: 34,
      height: 26,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 6,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surface,
    },
    // Dimmed via opacity rather than a second colour token: the button at
    // the top/bottom edge of its day is genuinely disabled, not merely
    // de-emphasised, and opacity says so without inventing a new colour
    // meaning for `depthValue`'s "colour is depth, and depth alone" rule to
    // have to make an exception for.
    reorderButtonDisabled: {
      opacity: 0.35,
    },
    // M1c closing fixes, Important #2: '▲'/'▼' used to be rendered as typed `Text` glyphs,
    // and the review read the cmap tables of both bundled fonts (Archivo, IBM Plex Mono —
    // theme/fonts.ts) directly: neither contains those two code points, so the arrows
    // rendered as tofu (a missing-glyph box) or nothing, device-dependent. §0.6 already
    // banned exactly this shape of bug for rating marks — "`●` and `○` are different sizes
    // in almost every typeface... draw both as circles" (task 7, `ratingDot` above) — and
    // the fix here is the same idea applied to a triangle instead of a circle: zero
    // width/height plus one coloured border edge, the other two transparent, is the
    // standard way to draw a triangle with no image and no path-drawing library. `theme.fg`
    // is the only real colour either style carries — monochrome chrome, never a depth
    // colour (§0.1) — and `'transparent'` is a rendering value, not a design colour, so it
    // is not a token: there is no brand meaning for "invisible" to encode. Composed
    // directly onto the Pressable in ReorderControls.tsx (no separate Text), so
    // `reorderButtonDisabled`'s opacity above still dims the whole button, arrow included,
    // exactly as it dimmed the old glyph.
    reorderArrowUp: {
      width: 0,
      height: 0,
      borderLeftWidth: 5,
      borderRightWidth: 5,
      borderBottomWidth: 7,
      borderLeftColor: 'transparent',
      borderRightColor: 'transparent',
      borderBottomColor: theme.fg,
    },
    reorderArrowDown: {
      width: 0,
      height: 0,
      borderLeftWidth: 5,
      borderRightWidth: 5,
      borderTopWidth: 7,
      borderLeftColor: 'transparent',
      borderRightColor: 'transparent',
      borderTopColor: theme.fg,
    },
    // DivesScreen.tsx applies this to every row that is NOT part of the one active
    // reorder day, once some day is active — §0.6: "Entering the mode dims the rest ...
    // so row heights do not change." Opacity again, not a second colour token: dimming
    // everything else is what makes the one interactive day read as the thing currently
    // being edited, the same "state via presence, not another colour" idea
    // `reorderButtonDisabled` above already uses.
    reorderDimmed: {
      opacity: 0.32,
    },
    // DayStrip (§0.6: "Hand-ordering lives on a day strip, not a row") — see that
    // component's own docblock for why a trip header can't carry this instead. A row of
    // its own, above the day's dives it belongs to. No background at rest:
    // `dayStripActive` below adds `theme.surface` only once the mode is on, so the strip
    // stays quiet until it actually matters — mirroring how `reorderButtonDisabled`
    // shows its own state through presence rather than a second colour.
    // The top border is the same §0.6 rule `diveRow` above already follows — "set on each
    // row's TOP edge, not its bottom", because a top edge is what puts a line under the
    // trip header. This strip is a row of the list like any other and had been the one
    // exception, so a trip whose first entry is a strip drew its header flush against it
    // and showed a rule only below the strip (reported on the running app). With the first
    // dive row's own top border underneath, the strip ends up ruled on both sides, which
    // is what §0.6's figure shows.
    dayStrip: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 12,
      paddingHorizontal: CONTENT_INSET,
      paddingVertical: 6,
      borderTopWidth: 1,
      borderTopColor: theme.border,
    },
    dayStripActive: {
      backgroundColor: theme.surface,
    },
    // The rule from §2.5, stated so a diver who later adds a time and watches the
    // control vanish knows why (DayStrip.tsx's own docblock has the full account).
    // Mono, not sans: §0.2 reserves Plex Mono for data figures, and a
    // count-and-condition sentence like "2 dives, no times" is exactly that — the same
    // call `tripDateRange`/`diveChip` above already make for a date range or a duration.
    dayStripText: {
      flex: 1,
      fontFamily: fonts.mono,
      fontSize: 11.5,
      color: theme.fgMuted,
    },
    // This component's own 48 dp floor (§0.5) sits on the action alone, not on
    // `dayStrip` above: the strip's overall height stays compact (`paddingVertical: 6`,
    // mirroring `tripHeader`'s own asymmetric, whitespace-led spacing) without shrinking
    // the one thing on it a diver actually taps.
    dayStripAction: {
      minHeight: 48,
      minWidth: 48,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 4,
    },
    // The pill itself (M1c task 7, §0.6: "Chrome the type scale does not cover" — "a
    // bordered pill in tracked uppercase... small, quiet, unmistakably pressable"), nested
    // INSIDE `dayStripAction` above rather than replacing it: the 48 dp touch target stays
    // on the Pressable, centred (`dayStripAction`'s own `alignItems`/`justifyContent`)
    // around this visually smaller box, the same "small visible control, generous hidden
    // target" split `reorderButton`'s own hitSlop already uses elsewhere in this file.
    dayStripActionPill: actionPill,
    // Archivo, not mono: §0.2 draws the type split on content, not on volume — this is a
    // UI control label ("Reorder"/"Done"), the same category as `actionLabel`, not a data
    // figure. Small, muted and uppercase+tracked is what reads as "quiet control" rather
    // than the plain, full-ink 14 px label this used to be. Shared via `actionPillLabel` at
    // the top of this function (M1d task 7).
    dayStripActionLabel: actionPillLabel,
    // The banner DivesScreen shows when a reorder request could not fully
    // take effect (db/dives.ts's `applied: false` — see ReorderControls.tsx's
    // `applyReorder`). Pressable so a diver can dismiss it before the next
    // attempt; §0.5's floor still applies since it is itself a tap target.
    // Shares its shape with `settingsNotice` below via `noticeBanner` (this function's own
    // top) rather than a second copy of the same ten properties.
    reorderNotice: noticeBanner,
    reorderNoticeText: noticeBannerText,
    // The banner DivesScreen shows when useDives()'s settings read fails (Review task 7,
    // Important #3) — a display-preference failure that must not blank the logbook, but
    // must not fail silently either. The identical shape `reorderNotice` above uses (same
    // `noticeBanner`) but not a Pressable: it tracks a live query's error state rather than
    // a one-off action outcome, so it has no natural "this attempt is done" moment to
    // dismiss — it clears itself once the settings read next succeeds.
    settingsNotice: noticeBanner,
    settingsNoticeText: noticeBannerText,
    // The banner DivesScreen shows when a sync the diver **asked for** — pull-to-refresh,
    // §7.5 — could not run. The same `noticeBanner` shape again, and Pressable like
    // `reorderNotice` rather than standing like `settingsNotice`, because it reports one
    // attempt rather than a condition: the diver made a gesture, it failed, and the notice is
    // finished the moment they have read it.
    //
    // **There is no style here for an automatic cycle failing, and there must not be.** §1
    // makes a sync failure something the logbook survives rather than something the app
    // reports, and the pending line under the title (`divesPending` above) already says the
    // only true thing there is to say about it — the account has not got these yet. A banner
    // that appeared by itself every time a boat lost signal would be that same fact, said
    // alarmingly, over and over.
    syncNotice: noticeBanner,
    syncNoticeText: noticeBannerText,
    // A notice with an act of its own under its words (#216, *Share the file*).
    syncNoticeWithAct: noticeWithAct,
    // The press that puts such a notice away: the whole card, inside its hairline, under the words and the
    // act. The card is never shorter than its pill's box, and the floor says so.
    noticePress: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, minHeight: 48, borderRadius: 11 },
    noticeAct: { flexDirection: 'row' },
    // DiveDetailScreen's hero (§0.6, M1c task 5; re-cut to the owner's design canvas, issue #3):
    // the dive number on a line of its own, the site under it, `date · time in · centre` in mono
    // under that, and the 34 px depth anchor (DepthValue's `variant="hero"`) at the trailing edge.
    // It is a dive row read at detail scale, and the canvas made that literal — the number sits
    // above the site exactly as `diveNumber` puts it in a row, in that same style.
    //
    // **The depth stands on the block's last line since #267**, where the canvas had hung it from the first: at 54 it
    // is as tall as the name's two lines, and stands beside them rather than over them.
    //
    // **No rule beneath it, and no top padding** (canvas: `0 / 16 / 18`). The rule used to close
    // the hero as a banner over a column of clusters; the canvas closes it on whitespace and lets
    // the first card or cluster label begin the facts, and with every row now carrying its own
    // hairline a second line here would land as a double one. The top padding was already only 4
    // because `detailBack`'s 48 pt floor holds the label above it off the title (M1d); the canvas
    // spends that floor the same way and adds nothing to it.
    detailHero: {
      flexDirection: 'row',
      alignItems: 'flex-end',
      gap: 16,
      paddingHorizontal: CONTENT_INSET,
      paddingBottom: 18,
    },
    detailHeroUnderPicture: { paddingTop: 14 },
    // Under each other, at the leading edge: a name with a word too long for what the depth leaves it
    // (`format/diveHead.ts`).
    detailHeroStacked: { flexDirection: 'column', alignItems: 'flex-start', gap: 8 },
    // Not `flex: 0`, which is no height at all in a browser.
    detailHeroMainStacked: { flexGrow: 0, flexBasis: 'auto' },
    // The number, the site and the sub-line stacked, `flex: 1` so the column takes the hero's
    // width apart from what the depth needs — the role `diveRowMain` plays in a row. The canvas's
    // 5 between the three lines is a `gap` rather than three margins, so a hero with no number
    // line loses the line and its gap together.
    detailHeroMain: {
      flex: 1,
      gap: 5,
    },
    // `diveNumber` itself: "a label above the site name, not a headline" (§0.6's table), and the
    // same label in the row the diver tapped to get here.
    detailHeroNumber: diveNumberLabel,
    // 28 on 30 since #267 (board b267, strip 6), where the canvas had 20: under a picture, or on a page
    // without one, the place's name and the depth are what the page is known by.
    detailHeroSite: {
      fontFamily: fonts['sans-bold'],
      fontSize: 28,
      lineHeight: 30,
      letterSpacing: -0.7,
      color: theme.fg,
    },
    detailHeroSub: {
      fontFamily: fonts.mono,
      fontSize: 11.5,
      color: theme.fgMuted,
    },
    // "Show on map" (issue #3): a position as a card the diver can press — on the dive detail in
    // place of the GPS row that used to state the two numbers in Site & centre (the site's position
    // since #39), and since issue #21 on a site's and a centre's pages too (`MapCard`, one
    // component on all three). The map glyph, the words, and the coordinates muted beneath them;
    // the canvas's 56 is the height it gives every card that holds a place — this one and the
    // new-place page's position card.
    //
    // **No chevron, where the canvas draws one** (§0.6: the chevron is spent on in-place
    // disclosure and "never on navigation"). The words say what a press does, and a card is
    // already the thing on this screen that is pressed rather than read.
    detailMapCard: placeCard,
    detailMapCardText: placeCardText,
    detailMapCardTitle: placeCardTitle,
    detailMapCardMeta: placeCardMeta,
    // *Fill in what's missing* (#40): `FillInCard`, the same card as *Show on map* above — the
    // glyph, the words, and what is missing muted beneath them — so it shares `placeCard`'s frame.
    detailFillCard: placeCard,
    detailFillCardText: placeCardText,
    detailFillCardTitle: placeCardTitle,
    detailFillCardMeta: placeCardMeta,
    // DiveDetailScreen's scroll content (§3's clusters: date & time, site & centre, depth &
    // duration, conditions, gas & cylinders, equipment & people, notes). A plain ScrollView, not
    // a SectionList: this is one fixed dive's worth of content, not a long reflowing collection.
    //
    // **No horizontal padding, and no gap** (issue #3). Every child carries the column itself —
    // a row its padding, a card its margin, a cluster's label its own — because the canvas runs
    // each row's hairline to the screen's real edges, the way a dive row's and a form field's
    // already run (§0.6). A padded column here would cut every one of those lines 16 short. The
    // 48 at the bottom is a scroll's run-out, and is the one thing this style still says.
    detailContent: {
      paddingBottom: 48,
    },
    // Two columns (#143): the page is as wide as both, and each is the one column's groups with the
    // one column's own insets, so a row's hairline runs its column and stops.
    detailWide: { maxWidth: DIVE_TWO_COLUMNS },
    detailColumns: { flexDirection: 'row', gap: 16 },
    detailColumn: { flex: 1 },
    // A cluster's label and the air around it (issue #3, the canvas's `22 / 16 / 6`). The 22 is
    // what separates one cluster's last row from the next cluster — there is no rule between
    // them, since the last row of a group carries no line beneath it (§0.6) — and the 6 holds the
    // label just off the hairline of the cluster's own first row.
    //
    // A wrapper rather than padding on the label itself, so the label stays `clusterLabel` and
    // nothing else: the form's group headers wear the same text style beside a chevron, where
    // padding would push them off that row's centre (FormGroup.test.tsx pins the two as one).
    detailClusterHeader: {
      paddingTop: 22,
      paddingBottom: 6,
      paddingHorizontal: CONTENT_INSET,
    },
    // The first cluster only, which begins right under the hero or a card — both of which already
    // close on their own 18 or 14 — so the cluster's 22 would stack on top of it. Applied ON TOP
    // of `detailClusterHeader`, so the two cannot drift apart on anything but this.
    detailClusterHeaderFirst: {
      paddingTop: 0,
    },
    // DESIGN.md §0.6 table's "Cluster label" row — `clusterLabel` itself, the one definition the
    // form's group headers and the first-run screen read too.
    detailClusterTitle: clusterLabel,
    // ------------------------------------------------------------------------------------
    // §0.4's depth profile (`DepthProfile`, components/DepthProfile.tsx)
    // ------------------------------------------------------------------------------------
    // **A card since issue #3** (the canvas's screen 14: `surface`, radius 12, padding 16 / 16 /
    // 12). It was a cluster drawn on the screen's own ground — a label, then a drawing instead of
    // rows — and the canvas makes it the same object as the map card above it: the two things on
    // the screen that are read as a whole rather than line by line. `detailCardFrame` is that
    // shared frame; the 12 at the foot is shorter than the 16 at the head because the time axis
    // under the plot is itself a line of small type with its own air.
    profileCard: {
      ...detailCardFrame,
      gap: 10,
      paddingTop: 16,
      paddingHorizontal: 16,
      paddingBottom: 12,
    },
    // The label with the sample count and interval trailing it (spec §3). `baseline`, not
    // `center`: two different type sizes reading as one line only line up on the type's own
    // baseline, and the count is the smaller of the two.
    profileHeader: {
      flexDirection: 'row',
      alignItems: 'baseline',
      gap: 8,
    },
    // `clusterLabel` itself, carrying no margin of its own — this header is a flex row and
    // `profileCard`'s gap is what separates it from the plot, which is the same reason
    // `clusterLabel` above deliberately carries none.
    profileTitle: clusterLabel,
    // "222 samples · 10 s" — mono, muted and a shade smaller than the label it trails, so it
    // reads as the label's footnote rather than as a second heading. `flexShrink` because
    // Czech's own words for these are longer (§0.5) and the count must give way before the
    // name of the thing does.
    //
    // Paired with `numberOfLines={1}` in DepthProfile.tsx (whole-branch review, Minor #4), the
    // same pairing `profileReadout` below spells out at length: shrinking alone only turns an
    // overflow into a wrap, and a caption that wraps grows this baseline-aligned header and
    // pushes the plot down the screen.
    profileMeta: {
      fontFamily: fonts.mono,
      fontSize: 10,
      lineHeight: PROFILE_AXIS_LINE_HEIGHT,
      color: theme.fgMuted,
      flexShrink: 1,
    },
    /**
     * **The scrub readout** (profile spec §5): the depth and the gas at the position under the
     * diver's finger, stated over the plot rather than in a tooltip beside it — a tooltip is
     * covered by the finger that summons it and clips at both edges of the chart.
     *
     * **Each figure gets an equal share of the row, and that is the whole point of the
     * `flex: 1` below.** §5 requires the readout never to shift the layout as it changes, and a
     * row of two intrinsically-sized items does exactly that: `0.1 m` and `24.3 m` are not the
     * same width even in mono, so the gas figure beside them would slide left and right under a
     * dragging finger. Fixed slots mean only the glyphs inside them ever change.
     *
     * **Review round 2, Finding 1: a fixed slot still has to survive its OWN worst content.**
     * RN's default `flexShrink` is 0, not web's 1 (`profileMeta`, one block above, is where
     * this file first says so) — so without it, Czech's `Spotřeba` beside an imperial `0.71 cu
     * ft/min` overflows this half of the row and collides with its neighbour: two "fixed"
     * figures can still fight each other for space neither was given. `flexShrink: 1` on the
     * figure and on each of its two `Text`s below — the one property `profileMeta` already
     * leans on, not a new mechanism — lets that content give way instead. Shrinking alone only
     * trades one defect for another: a `Text` with nowhere to grow WRAPS rather than overflows,
     * which grows the row exactly when a diver drags from the em dash to a figure — so the
     * component also pins `numberOfLines={1}` on both `Text`s, turning that wrap into a
     * mid-line truncation. Either guard alone still shifts the layout; only both together keep
     * the promise the paragraph above makes.
     */
    profileReadout: {
      flexDirection: 'row',
      alignItems: 'baseline',
      gap: 12,
    },
    profileReadoutFigure: {
      flex: 1,
      flexShrink: 1,
      flexDirection: 'row',
      alignItems: 'baseline',
      gap: 6,
    },
    // The label reads as the figure's footnote, exactly as the card's own caption does beside
    // its title — same face, same size, same muted ink, so the readout sits inside the card's
    // typography instead of introducing a third voice.
    //
    // `flexShrink: 1` — see this card's own `profileReadout` docblock, above (Review round 2,
    // Finding 1). Paired with `numberOfLines={1}` on the component's `Text`, or shrinking alone
    // would just wrap this onto a second line rather than overflow.
    profileReadoutLabel: {
      fontFamily: fonts.mono,
      fontSize: 10,
      lineHeight: PROFILE_AXIS_LINE_HEIGHT,
      color: theme.fgMuted,
      flexShrink: 1,
    },
    // The figure itself is the one thing on this card a diver is reading rather than looking
    // at, so it carries full ink and the medium weight §0.2 gives a data figure — a step up
    // from the axis labels, which are furniture.
    //
    // `flexShrink: 1`, same reason and the same `numberOfLines={1}` pairing as the label above
    // — this is the half whose content actually changes as a diver drags, so it is the half
    // that would visibly grow the row without both guards in place together.
    profileReadoutValue: {
      fontFamily: fonts['mono-medium'],
      fontSize: 13,
      lineHeight: PROFILE_AXIS_LINE_HEIGHT,
      color: theme.fg,
      flexShrink: 1,
    },
    // The depth axis and the plot, side by side, and **nothing to the plot's right** — the
    // consumption ceiling used to be a third column here and was removed (owner's call,
    // 2026-09-10; see the gas-trace paragraph in `DepthProfile`'s own docblock). A column that
    // sizes to its own text decides the chart's width, so that one made the same dive draw
    // narrower in Czech imperial than in English metric, and made a dive with no gas draw wider
    // than the dive above it. The depth column that remains is the same width in either unit
    // system (`0 m`…`30 m` against `0 ft`…`98 ft`), which is what makes the chart's width a
    // constant rather than a consequence.
    //
    // `flex-start` so the axis column hangs from the plot's top edge rather than stretching to
    // the taller child (the plot column, which also carries the time axis under it).
    profilePlotRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 6,
    },
    // The plot takes whatever the content column has left — the drawing stretches to fill it
    // (see `PLOT_WIDTH` in the component), so this is the only place the chart's real width
    // is decided and it is decided by the layout rather than by a number.
    profilePlot: {
      flex: 1,
    },
    /**
     * The depth axis's labels, spread over **the band the curve is actually drawn in** so each
     * sits on its gridline.
     *
     * That band is the plot's height less its inset at both ends (`PROFILE_PLOT_INSET_Y`), not
     * the plot's height — which is the whole of the whole-branch review's Important #1. The
     * drawing insets both vertical scales so an edge stroke is not half-clipped, and this
     * column spread its labels over the full 140 for a while afterwards: the two outer labels
     * came out 3 pt off their own lines in OPPOSITE directions, so the axis sheared by 6 pt end
     * to end. Half the error the paragraph below already calls unacceptable, per label — and
     * the paragraph below is the one promising this column lands each label exactly.
     *
     * **One line taller than that band, pushed down by the inset less half a line**, which is
     * what turns `space-between` from approximately right into exactly right: with N labels of
     * height `lh` in a container of `B + lh`, the gaps come to `(B − (N−1)·lh) / (N−1)`, so
     * label i's centre lands at `inset + i · B / (N−1)` once the offset is applied — precisely
     * where `yDepth` draws `depthAxis`'s i-th tick. Without the half-line every label sits half
     * a line below its own line, which at this type size is a third of the gap between two of
     * them; without the inset the ends of the axis shear against the middle.
     *
     * `flex-end` so the figures align on their right edge against the plot, the way a chart's
     * axis reads; `marginTop` is one of the keys `unexpectedGraphics` permits, but this one is
     * in the sheet regardless, because it is composition rather than device geometry.
     */
    profileDepthAxis: {
      height: PROFILE_PLOT_HEIGHT - 2 * PROFILE_PLOT_INSET_Y + PROFILE_AXIS_LINE_HEIGHT,
      marginTop: PROFILE_PLOT_INSET_Y - PROFILE_AXIS_LINE_HEIGHT / 2,
      justifyContent: 'space-between',
      alignItems: 'flex-end',
    },
    profileAxisLabel: {
      fontFamily: fonts.mono,
      fontSize: 10,
      lineHeight: PROFILE_AXIS_LINE_HEIGHT,
      color: theme.fgMuted,
    },
    // Start, midpoint and end (spec §3). The two ends align to the plot's own edges rather
    // than centring on them — a centred "0 min" would hang off the left of the chart — and the
    // midpoint centres, which is what `space-between` gives for exactly three children.
    profileTimeAxis: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      marginTop: 4,
    },
    /**
     * **One row, one height, a hairline on its top edge** (issue #3, the owner's design canvas:
     * `detailRow.minHeight 48 · pad 12 / 16`).
     *
     * The rows used to be lines of type 10 apart inside a cluster, ruled only between clusters.
     * The canvas gives every row the form's grammar instead — §0.6 already calls the form "the
     * dive detail you can type into", and the two screens now draw one row the same way: the
     * label at the leading edge, the value trailing, 48 tall, the hairline on the row's **top**
     * edge (so the first row of a cluster draws the line under its label, and the last row of a
     * cluster has none beneath it), running to the screen's real edges with the column held by
     * the row's own padding.
     *
     * `center` because a row is now taller than its line, and a line left at the top of a box
     * reads as a row that failed to render. A value that wraps (a long course name, a name in
     * Czech) grows the row past 48 and is centred against its label, which is how a settings list
     * reads one too.
     *
     * A row that opens a page (a paired *Site* or *Centre*) is this same row, as a `Pressable`:
     * 48 is §0.5's floor, so it needs nothing added. A taller variant for those rows was tried and
     * dropped on the owner's call — on the device it read as uneven spacing, not as a cue; since
     * #5 what says "this opens a page" is the › after the value (`detailRowMark`, DESIGN.md §0.6).
     */
    detailRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      gap: 12,
      minHeight: 48,
      paddingVertical: 12,
      paddingHorizontal: CONTENT_INSET,
      borderTopWidth: 1,
      borderTopColor: theme.border,
    },
    // A row's value and the › after it (#5), as one trailing child of `detailRow` — a third child of
    // its space-between would sit mid-row and take the value with it. At least the mark's 24 tall and
    // centred on the row, the value centred in it as an unmarked row's is.
    detailValueEnd: {
      flexDirection: 'row',
      alignItems: 'center',
      flexShrink: 1,
    },
    // The › itself: a 24 box (the row's content height) at the group's top, so it holds to the first
    // line of a value that wraps; 10 after the value (`pageMark`'s own margin; the group has no gap).
    detailRowMark: {
      height: 24,
      alignSelf: 'flex-start',
      justifyContent: 'center',
    },
    detailLabel: rowLabel,
    // Data figures — depths, pressures, durations, timestamps (§0.2) — read through this
    // one; free text and categorical labels (a site name, a buddy, "wet") read through
    // detailValueText below instead. DiveDetailScreen.tsx picks explicitly per field
    // rather than inferring it, so a new field can't silently pick up the wrong one.
    // `rowValueMono`/`rowValueSans` are this function's own shared pair, so the form's typed
    // values (`formFieldInput`/`formFieldInputMono`) are the same two faces at the same size
    // rather than a second, independently-chosen treatment for identical content.
    detailValue: {
      ...rowValueMono,
      flexShrink: 1,
    },
    // The dive detail's conditions as tiles (issue #6, the canvas's whole *Dive detail*): three to
    // a row on the content column, each a `surface` card holding the drawing, the value and the
    // field's name in the cluster label's small caps. Read-only, so no border: a tile here is a
    // fact, not a control, and only the form's tiles carry the chip's edge.
    conditionTileGrid: {
      gap: 8,
      paddingHorizontal: CONTENT_INSET,
      paddingBottom: 12,
    },
    conditionTileRow: {
      flexDirection: 'row',
      gap: 8,
    },
    conditionTile: {
      flex: 1,
      gap: 8,
      padding: 12,
      borderRadius: 12,
      backgroundColor: theme.surface,
    },
    // The empty slot of a short row, carrying the tile's padding: it counts toward a tile's width
    // under `flex: 1`, so without it a short row's tiles come out wider (seen on the simulator).
    conditionTileSpacer: {
      flex: 1,
      padding: 12,
    },
    // The drawing's room on a tile whose value has none, so the words sit at the same height.
    conditionTileIconSpace: {
      width: 40,
      height: 40,
    },
    conditionTileWords: {
      gap: 2,
    },
    conditionTileValue: {
      fontFamily: fonts['sans-medium'],
      fontSize: 15,
      lineHeight: 19,
      color: theme.fg,
    },
    conditionTileExtra: {
      fontFamily: fonts.mono,
      fontSize: 13,
      color: theme.fgMuted,
    },
    conditionTileLabel: {
      ...clusterLabel,
      fontSize: 10,
      letterSpacing: 1,
    },
    // The figure glyph itself (issue #6, the canvas's 24 on the depth rows): its size, and the
    // rows' own label ink, so the drawing never reads louder than the word beside it (§0.6).
    // `DepthGlyph` (components/ConditionIcon.tsx) is its one reader.
    figureGlyph: {
      width: 24,
      height: 24,
      color: rowLabel.color,
    },
    // The site page's mark glyphs (#93, the board's 22): size, and the full ink the board draws them in.
    // `MarkGlyph` (components/ConditionIcon.tsx) is its one reader.
    markGlyph: {
      width: 22,
      height: 22,
      color: theme.fg,
    },
    // A figure glyph before a depth row's label (issue #6): the glyph and the label as one unit.
    detailLabelLed: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      flexShrink: 1,
    },
    // A computed row's label and the ⓘ after it (#46): the cue that the whole row opens its working.
    detailLabelInfo: {
      flexDirection: 'row',
      alignItems: 'flex-start', // on a wrapped label, the mark stays on its first line
      gap: 7,
      flexShrink: 1,
    },
    detailValueText: {
      ...rowValueSans,
      flexShrink: 1,
    },
    // Computed-value marking (§0.6: "the rule is derived or entered, with no exception for
    // arithmetic simple enough to do in your head ... anything in src/domain/derived.ts is
    // marked" — used pressure included, same as every other value that module computes).
    //
    // M1c task 7 replaced the original 6 px outlined square (a decorative View absolutely
    // positioned against the LABEL) with a muted `=` immediately before the VALUE: the
    // owner had approved the square in a mockup, then read it in the running app as a
    // broken glyph rather than a mark — DESIGN.md §10, "a symbol that needs a legend has
    // already failed." An equals sign needs no legend; it says what the value IS.
    //
    // `detailValueWrap` is the row's value slot now — a small flex row holding an optional
    // mark (`detailValueMark`, below) ahead of the value's own unchanged `Text`. The mark
    // is its own sibling node, never concatenated into the value's own string: `Row` keeps
    // rendering `{value}` exactly as `formatX()` returned it, so every formatter and every
    // exact-string test elsewhere in this codebase keeps seeing the real value untouched.
    // Because the value is the LAST thing in a computed row (`detailRow`'s own
    // `justifyContent: 'space-between'`), its own `textAlign: 'right'` still lands its right
    // edge flush with every other row's, whether or not a mark precedes it — the mark only
    // ever adds space to its OWN left, never touches the value's own box.
    detailValueWrap: {
      flexDirection: 'row',
      alignItems: 'baseline',
      flexShrink: 1,
    },
    // The mark itself. A fixed `width` — not sized to the glyph — is what keeps it a true
    // "slot": the value's own position depends only on the value's own text, never on
    // however wide "=" happens to render in a given font, so a column of values reads the
    // same whether a given row carries a mark or not (§0.6's own "give the mark a
    // fixed-width slot rather than letting it push digits around").
    //
    // **14 wide, the mark flush left in it** (issue #3, the canvas's `computed.slot`). It was 12
    // with the glyph pushed right and a 3 pt margin after it — 15 in all, landing the mark against
    // the value. The canvas leaves the air on the value's side of the glyph instead, so `=` reads
    // as a prefix standing in a column of its own rather than as part of the figure.
    detailValueMark: {
      width: 14,
      fontFamily: fonts.mono,
      fontSize: 13.5,
      color: theme.fgMuted,
    },
    // DESIGN.md §0.6 table's "Computed value" row: Plex Mono 13.5 (down from detailValue's
    // 15), muted ink. Composed onto `detailValue` (`[detailValue, detailValueComputed]`),
    // never standalone: every computed field on this screen is a mono data figure, so this
    // only ever needs to override size and colour, not the mono family, tabular figures, or
    // right alignment `detailValue` already supplies.
    detailValueComputed: {
      fontSize: 13.5,
      color: theme.fgMuted,
    },
    // A value with a caption under it (*assumed*, #44): the value's own line, then the caption
    // flush right beneath it, in a column that shrinks like the value wrap it holds.
    detailValueStack: {
      alignItems: 'flex-end',
      flexShrink: 1,
    },
    detailValueCaption: {
      fontFamily: fonts.mono,
      fontSize: 11,
      color: theme.fgMuted,
      textAlign: 'right',
    },
    // A value that is a placeholder or an assumption rather than a reading (*Not specified*, an
    // assumed cylinder): the sans value in muted ink, composed onto `detailValueText`.
    detailValueMuted: {
      color: theme.fgMuted,
    },
    // One cylinder's title within Gas & cylinders, when the dive has any. A heading between rows
    // rather than a row: it says which cylinder the rows beneath it describe, so it sits on the
    // column with the canvas's cluster rhythm above it and the first row's hairline under it.
    detailTankTitle: {
      fontFamily: fonts['sans-medium'],
      fontSize: 14,
      color: theme.fg,
      paddingTop: 14,
      paddingBottom: 6,
      paddingHorizontal: CONTENT_INSET,
    },
    // The diver's own words, as a block rather than a row — notes have no label beside them and
    // run as long as they run — with the same hairline and column a row has.
    detailNotes: {
      fontFamily: fonts.sans,
      fontSize: 15,
      color: theme.fg,
      lineHeight: 22,
      paddingVertical: 12,
      paddingHorizontal: CONTENT_INSET,
      borderTopWidth: 1,
      borderTopColor: theme.border,
    },
    // The ScrollView itself, below the top bar: `screen` supplies the flex, background and
    // status-bar clearance for both, and this lets the scroll take the remaining height.
    detailScroll: {
      flex: 1,
    },
    // DiveDetailScreen's own back control (review task 7, Important #1): _layout.tsx sets
    // headerShown: false app-wide, so the screen supplies its own, pinned above the ScrollView.
    // `minHeight: 48` is §0.5's tap-target floor, and with the safe-area inset above it this is
    // the canvas's `backBar.height 96 (48 status pad + 48 target)` — the device supplies the
    // first half (`screenTopInset`) rather than a constant. Wayfinding, so a plain muted label
    // rather than filled ink. `CONTENT_INSET` matches `detailHero` directly beneath it (M1d).
    detailBack: {
      ...backControl,
      paddingHorizontal: CONTENT_INSET,
    },
    // The top bar (M1d task 7): the way out at its leading edge, the dive's own actions at its
    // trailing edge. A row of peers rather than stacked controls, all chrome above the hero.
    detailTopBar: {
      ...pageColumn,
      flexDirection: 'row',
      alignItems: 'center',
    },
    // *Edit* and ⋯ as one group at the trailing edge (issue #3, the canvas: "Edit and ⋯ both 48
    // boxes, trailing"). `marginLeft: 'auto'` keeps the group trailing whether or not the back
    // control is drawn — it is not on the wide layout. The trailing margin is the column less 8,
    // the canvas's own: ⋯ is a glyph centred in a 48 box, so a box on the column would leave its
    // ink 16 inboard of the right edge every value shares, and the 8 halves that.
    detailTopActions: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      marginLeft: 'auto',
      marginRight: CONTENT_INSET - 8,
    },
    // *Edit*: a 48 box grown to its label, with the canvas's 6 of air either side inside it.
    detailAction: {
      minWidth: 48,
      minHeight: 48,
      paddingHorizontal: 6,
      alignItems: 'center',
      justifyContent: 'center',
    },
    // Full ink where `detailBackLabel` below is muted — §0.6: "Ink versus muted ink is the
    // only lever". Wayfinding stays muted; the thing a diver came here to DO reads as the
    // brighter of the two, without becoming the filled `action` button, which on this screen
    // would compete with the hero it sits directly above.
    detailActionLabel: {
      ...backControlLabel,
      color: theme.fg,
    },
    // ⋯, the way into the record's own actions (issue #3). A 48 box holding the glyph.
    detailMore: {
      width: 48,
      height: 48,
      alignItems: 'center',
      justifyContent: 'center',
    },
    // **The glyph is drawn, not typed** — §0.6's rule for every mark whose size a typeface would
    // decide: `⋯` and `…` sit at a different height and width in every face, and the canvas's three
    // dots are 3.4 across on 6 centres. Three filled circles in ink, the dots' 2.6 gaps the space
    // between them.
    detailMoreDots: {
      flexDirection: 'row',
      gap: 2.6,
    },
    detailMoreDot: {
      width: 3.4,
      height: 3.4,
      borderRadius: 1.7,
      backgroundColor: theme.fg,
    },
    // A delete that failed, said plainly (§10: "A local save failure is shown to the diver").
    // The `noticeBanner` every other screen's failure wears, standing on the column, at the top
    // of the content: the sheet that asked has closed by the time the write fails, and the end of
    // a long scroll is the one place the diver is certainly not looking.
    detailDeleteError: {
      ...noticeBanner,
      marginBottom: 14,
    },
    detailDeleteErrorText: noticeBannerText,
    /**
     * **The record's own actions, in a sheet behind ⋯** (issue #3, the canvas: "recordActions
     * sheet: 8 inset, radius 22 · destructive last, hairline above, never coloured").
     *
     * Deleting a dive used to be a muted label at the end of the content. The canvas moves it
     * behind ⋯ for the reason it gives itself: the palette cannot warn you — colour is spent on
     * depth (§0.1) — so the one act that removes something is made to take two deliberate presses
     * and then the platform's own confirmation, and is never a stray tap at the end of a scroll.
     *
     * The scrim dims the screen in `scrim`, a translucent ink; the sheet stands on `sheet`, 8 in
     * from three edges with the canvas's radius 22; each action is a `sheetItem` card 64 tall. The
     * destructive action is never coloured — its label is ink and the confirmation's red is the
     * platform's (`platform/confirmDestructive.ts`) — and sits last, under a hairline once there
     * is anything above it to separate it from (`recordSheetDivider`). Since #25 there is, while
     * a dive has no profile: *Add profile from a file*. The canvas's original two are still not
     * drawn — *Duplicate as new dive* was cut in M1e (§10) and *Export this dive · UDDF* is on
     * §9's shelf — so a dive that has a profile shows Delete alone, with no hairline.
     */
    recordSheetScrim: {
      flex: 1,
      backgroundColor: theme.scrim,
    },
    recordSheet: {
      position: 'absolute',
      left: 8,
      right: 8,
      bottom: 8,
      borderRadius: 22,
      backgroundColor: theme.sheet,
      paddingTop: 8,
      paddingHorizontal: 8,
      paddingBottom: 10,
    },
    // Which dive the sheet is about — the number in the cluster label's voice and the site and
    // date muted beside it — because a sheet that deletes "this dive" should say which one.
    recordSheetHeader: {
      flexDirection: 'row',
      alignItems: 'baseline',
      gap: 8,
      paddingTop: 14,
      paddingHorizontal: 12,
      paddingBottom: 10,
    },
    recordSheetTitle: clusterLabel,
    recordSheetMeta: {
      fontFamily: fonts.mono,
      fontSize: 11.5,
      color: theme.fgMuted,
      flexShrink: 1,
    },
    recordSheetAction: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 14,
      minHeight: 64,
      paddingVertical: 12,
      paddingHorizontal: 16,
      borderRadius: 14,
      backgroundColor: theme.sheetItem,
    },
    recordSheetActionText: {
      flex: 1,
      gap: 2,
    },
    recordSheetActionLabel: {
      fontFamily: fonts['sans-medium'],
      fontSize: 16,
      color: theme.fg,
    },
    // What the action costs, under its name: the canvas's "asks to confirm · cannot be undone".
    recordSheetActionMeta: {
      fontFamily: fonts.mono,
      fontSize: 11.5,
      color: theme.fgMuted,
    },
    // The hairline above the destructive act, drawn only when an action stands above it. #25's
    // board draws it 2 off the cards and 10 in from their ends, in `border`, the hairline
    // every seam in the app is drawn in. The canvas spaces the sheet's parts 8 apart; the cards
    // here have no gap of their own, so those 8 sit in this rule's vertical margin on either side.
    recordSheetDivider: {
      height: StyleSheet.hairlineWidth,
      marginVertical: 8 + 2,
      marginHorizontal: 10,
      backgroundColor: theme.border,
    },
    // The way out of the sheet, in the app's one treatment for leaving (§0.6: mono, muted, small)
    // at the canvas's 52 — a full-width target under the actions, where the thumb already is. The
    // actions' radius, so held it fills (`border`, #5) as one of the sheet's cards.
    recordSheetCancel: {
      minHeight: 52,
      marginTop: 4,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 14,
    },
    recordSheetCancelLabel: {
      fontFamily: fonts.mono,
      fontSize: 13.5,
      color: theme.fgMuted,
    },
    // Issue #54: the confirmation sheet, an iOS action sheet on the board — the ⋯ sheet's scrim
    // and 8 inset (`recordSheet`), two separate rounded groups 8 apart: a muted mono line over a
    // hairline and one 17 action, then *Cancel* (17, semibold). `bottom` is set in the component
    // from the safe area, so the sheet clears the home indicator.
    confirmSheetScrim: {
      flex: 1,
      backgroundColor: theme.scrim,
    },
    // The same sheet in a window with the rail (`useSheetCard`, #143): 400 wide, in the middle of the window, its
    // own height deciding where its edges fall.
    sheetCard: {
      width: SHEET_CARD,
      left: '50%',
      right: 'auto',
      bottom: '50%',
      transform: [{ translateX: -SHEET_CARD / 2 }, { translateY: '50%' }],
    },
    confirmSheet: {
      position: 'absolute',
      left: 8,
      right: 8,
      gap: 8,
    },
    confirmSheetGroup: {
      borderRadius: 14,
      backgroundColor: theme.sheet,
      overflow: 'hidden',
    },
    confirmSheetLine: {
      fontFamily: fonts.mono,
      fontSize: 11.5,
      color: theme.fgMuted,
      textAlign: 'center',
      paddingVertical: 14,
      paddingHorizontal: 16,
    },
    confirmSheetDivider: {
      height: StyleSheet.hairlineWidth,
      backgroundColor: theme.border,
    },
    confirmSheetRow: {
      minHeight: 56,
      alignItems: 'center',
      justifyContent: 'center',
    },
    confirmSheetActionLabel: {
      fontFamily: fonts['sans-medium'],
      fontSize: 17,
      color: theme.fg,
    },
    confirmSheetCancelLabel: {
      fontFamily: fonts['sans-semibold'],
      fontSize: 17,
      color: theme.fg,
    },
    // Issue #46: the sheet a field's ⓘ opens — the ⋯ sheet's ground and shape (`recordSheet`),
    // with the board's type. The body scrolls past 70 % of the screen (`infoSheetBody`'s
    // `maxHeight` is set from the window where it is drawn).
    infoSheetBody: {
      flexGrow: 0,
    },
    infoHead: {
      flexDirection: 'row',
      alignItems: 'baseline',
      justifyContent: 'space-between',
      gap: 12,
      paddingTop: 14,
      paddingHorizontal: 12,
    },
    infoTitle: {
      fontFamily: fonts['sans-semibold'],
      fontSize: 20,
      lineHeight: 24,
      letterSpacing: -0.4,
      color: theme.fg,
      flexShrink: 1,
    },
    infoValue: {
      flexDirection: 'row',
      alignItems: 'baseline',
    },
    infoValueText: {
      fontFamily: fonts.mono,
      fontSize: 15,
      color: theme.fgMuted,
      fontVariant: ['tabular-nums'],
    },
    infoText: {
      fontFamily: fonts.sans,
      fontSize: 15,
      lineHeight: 21,
      color: theme.fg,
    },
    infoItalic: {
      fontFamily: fonts['sans-italic'],
      // iOS picks a face by family, weight and style, and Archivo's italic shares the family
      // "Archivo" with its regular face, so the name alone came back upright (found on the
      // simulator). Android addresses the italic's own file, where a style would slant it twice.
      ...(Platform.OS === 'ios' ? { fontStyle: 'italic' as const } : {}),
    },
    infoLead: {
      paddingTop: 8,
      paddingHorizontal: 12,
    },
    infoPart: {
      paddingTop: 12,
      paddingHorizontal: 12,
      gap: 4,
    },
    infoHeading: {
      fontFamily: fonts.mono,
      fontSize: 10.5,
      letterSpacing: 1.5,
      textTransform: 'uppercase',
      color: theme.fgMuted,
    },
    infoSteps: {
      paddingTop: 10,
      paddingHorizontal: 12,
    },
    infoStep: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 12,
      paddingVertical: 6,
    },
    infoStepBadge: {
      width: 96,
      height: 30,
      borderRadius: 15,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: theme.sheetItem,
    },
    infoStepBadgeChosen: {
      backgroundColor: theme.action,
    },
    infoStepLabel: {
      fontFamily: fonts['sans-medium'],
      fontSize: 11,
      letterSpacing: 1,
      textTransform: 'uppercase',
      color: theme.fg,
    },
    infoStepLabelChosen: {
      fontFamily: fonts['sans-medium'],
      fontSize: 11,
      letterSpacing: 1,
      textTransform: 'uppercase',
      color: theme.actionFg,
    },
    infoStepText: {
      flex: 1,
      paddingTop: 5,
      fontFamily: fonts.sans,
      fontSize: 14,
      lineHeight: 19,
      color: theme.fg,
    },
    infoCard: {
      marginTop: 12,
      marginHorizontal: 4,
      paddingTop: 12,
      paddingHorizontal: 14,
      paddingBottom: 14,
      borderRadius: 14,
      backgroundColor: theme.sheetItem,
      gap: 8,
    },
    infoLine: {
      flexDirection: 'row',
      alignItems: 'baseline',
      gap: 12,
    },
    infoLineFigure: {
      width: 82,
      textAlign: 'right',
      fontFamily: fonts.mono,
      fontSize: 15,
      color: theme.fg,
      fontVariant: ['tabular-nums'],
    },
    infoLineNote: {
      flex: 1,
      fontFamily: fonts.mono,
      fontSize: 11.5,
      lineHeight: 16,
      color: theme.fgMuted,
    },
    infoResult: {
      marginTop: 2,
      paddingTop: 10,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: theme.border,
      fontFamily: fonts.mono,
      fontSize: 15,
      color: theme.fg,
      fontVariant: ['tabular-nums'],
    },
    infoNote: {
      paddingTop: 12,
      paddingHorizontal: 12,
      fontFamily: fonts.mono,
      fontSize: 11.5,
      lineHeight: 16,
      color: theme.fgMuted,
    },
    infoClose: {
      minHeight: 52,
      marginTop: 10,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 14,
    },
    // M1c task 7 (§0.6: "Chrome the type scale does not cover"): mono, muted and small — a way
    // out, not a heading — so it never competes with the hero it sits above.
    detailBackLabel: backControlLabel,
    // The dive-entry form (DESIGN.md §2.2, M1d task 4) — DiveFormScreen.tsx's own
    // ScrollView content, and since Settings arrived, `rowScroll`/`rowScrollContent` at the
    // top of this function rather than a private pair (see there; the `gap` separates the
    // core strip from the six collapsible groups below it, and `paddingBottom` keeps the
    // last group clear of `formFooter`'s own fixed height).
    //
    // **No horizontal padding of its own** (M1d design pass, §0.6): every row-level
    // child carries `CONTENT_INSET` instead, so a field's hairline and its focus fill reach
    // the screen's real edges the way a dive row's do — at the same inset as a dive row's,
    // since M1l.
    formScroll: rowScroll,
    // **`paddingBottom` is a constant here, and that is the correct answer rather than the
    // unconverted one** — the near-duplicate `settingsContent` names below, and the reason
    // the two stopped sharing a number (§4.1). This scroll never reaches the bottom of the
    // display: `formFooter` is a sibling below it, in flow, and that footer composes
    // `insets.bottom + 24` from the device. So the scroll's frame ends at the footer's top
    // edge, nothing the device puts at the bottom is in front of it, and 40 is what it has
    // always been — the gap between the last group and the footer's hairline. Reading the
    // safe area here would spend the tab bar's height a second time, in the one place it is
    // already spent. The certification editor has the identical arrangement and the same answer.
    formScrollContent: { ...rowScrollContent, paddingBottom: 40 },
    // The core strip (§2.2, as M1i shrank it: "date, site and centre — what identifies the dive
    // rather than what measures it" — always visible, never behind a group).
    //
    // It carries nothing of its own now, and that is the point rather than an oversight: its
    // three rows separate themselves, each with its own top hairline and its own 48 dp height
    // (§0.6), exactly as the dive list's rows do — a `gap` here would push each hairline off
    // the row it belongs to and leave it floating in whitespace. The wrapper stays because
    // §2.2 names this strip as a thing, and because DiveFormScreen.test.tsx pins the
    // heading row OUT of it, and every measurement with it.
    formCoreStrip: {},
    // The form's header row: the heading alone. It is not part of `formCoreStrip` above, which
    // §2.2 fixes as date, site and centre — that strip says which dive this is.
    //
    // `headingRow` at the top of this function is the shape, and this is its one caller.
    formHeadingRow: {
      ...headingRow,
      paddingHorizontal: CONTENT_INSET,
    },
    // `screenHeading`: nothing shares the line, so no `flex: 1` (see `headingTitle`).
    formHeading: screenHeading,
    // **The line that says what the return marks below it mean** (§0.6, M1h): the drawn mark
    // itself, then `Carried from #127 — clear any of them`.
    //
    // It is the mark's legend, and that is why it exists rather than being a nicety. §0.6's
    // standing test is "a symbol that needs a legend has already failed" — the computed-value
    // square is the precedent — and a bare `↵` down the side of a form is exactly the symbol
    // that would need one. Stating it **once, in the same view as the marks it describes**, is
    // the difference between a legend a diver has to carry and a sentence they read as the
    // form opens: the marks below are on screen while the sentence is, and nothing has to be
    // remembered for the next dive.
    //
    // It sits between the heading row and the core strip, so `formScrollContent`'s own `gap`
    // spaces it; it carries no margin of its own. `CONTENT_INSET` puts it in the same column
    // every field's label starts in.
    formCarriedNote: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: CONTENT_INSET,
    },
    // Muted mono 11 — the same treatment `formFieldCleared` gives the cleared tag and the §0.6
    // type table gives a dive number, because this is the same kind of thing: metadata about
    // the form, not a heading and not a value. `flexShrink` so the Czech translation of a
    // sentence this long wraps rather than pushing the mark off the row (§0.5).
    formCarriedNoteText: {
      fontFamily: fonts.mono,
      fontSize: 11,
      color: theme.fgMuted,
      flexShrink: 1,
    },
    // ── The *Fill in* page (#40, the spec's strip 3) ────────────────────────────────────────
    // `DiveFormScreen` with `mode="fill"`: the form's own rows, in two clusters. Only the three
    // things the page adds to the form need a style; every row in it is the form's, and the heading
    // is the form's own (`formHeadingRow` / `formHeading`). The page is one block in the scroll, so
    // the spacing below is the board's (*Unfinished dives*, strip 3) rather than the scroll's `gap`.
    //
    // The line naming the dive — date · time in · centre · site or depth — 6 under the heading and
    // 6 over what follows, in the muted mono the dive's own page gives the same facts under its hero
    // (`detailHeroSub`'s 11.5, where both boards draw 12.5), on the column every label starts in.
    fillDiveLine: {
      ...monoAside,
      paddingTop: 6,
      paddingBottom: 6,
      paddingHorizontal: CONTENT_INSET,
    },
    // A cluster's label — *Missing*, *You usually add* — over its rows: §0.6's cluster label, the
    // dive detail's (`detailClusterTitle`), with the detail's 22 of air above it and the board's 10
    // between it and its first row's hairline.
    fillClusterHeader: {
      paddingTop: 22,
      paddingBottom: 10,
      paddingHorizontal: CONTENT_INSET,
    },
    fillClusterTitle: clusterLabel,
    // *Open the full form*, and muted under it *every field of this dive*: a text row on the form's
    // hairline, 22 below the last cluster, ending in the fold mark (#5), since it opens the rest of
    // the form in place rather than going anywhere — the label in ink, what it does under it in the
    // muted aside, at the board's 12 / 16 with 2 between the lines.
    fillFullForm: {
      ...hairlineRow,
      marginTop: 22,
      paddingVertical: 12,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
    },
    fillFullFormText: { flex: 1, gap: 2 },
    fillFullFormTitle: {
      ...rowLabel,
      color: theme.fg,
    },
    fillFullFormNote: monoAside,
    // ── The *Add profile* page (#25, the spec's strip 2) ───────────────────────────────────
    // The *Fill in* page's chrome over a page that only reads: `formBack`, `formHeadingRow`, the
    // muted mono line naming the dive (`fillDiveLine`), the profile card, the cluster labels
    // (`fillClusterHeader`), the form's rows on its hairline and the inverted save bar
    // (`formFooter` / `action`). What it adds is below.
    //
    // A measured value in a row's trailing slot: the computer's figure in ink (`detailValue`)
    // and, under a changed one, what the diver had (`changeValueYours`). A column, so the two
    // read as one value and its footnote, trailing as every row's value does.
    changeValue: {
      flexShrink: 1,
      alignItems: 'flex-end',
      gap: 2,
    },
    // *yours: 25 m* — mono 11 muted under the value: the `rowTag` treatment, because it is the
    // same kind of aside about a row, set flush with the value above it.
    changeValueYours: {
      ...rowTag,
      textAlign: 'right',
    },
    // **The other-day notice** (strip 5): *This file is from 28 Nov 2026, the dive from …*. A
    // `surface` card, radius 12, with an ink info glyph 20 leading the sentence — no border, no
    // hue (§0.1): the one lever is the card and the ink. On the column from the outside; its
    // padding is a distance inside the card.
    profileNotice: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 10,
      marginTop: 8,
      marginHorizontal: CONTENT_INSET,
      paddingHorizontal: 14,
      paddingVertical: 12,
      borderRadius: 12,
      backgroundColor: theme.surface,
    },
    profileNoticeText: {
      flex: 1,
      fontFamily: fonts.sans,
      fontSize: 14,
      lineHeight: 20,
      color: theme.fg,
    },
    // The glyph's ink, read back as `.color` for `SymbolView`'s `tintColor` (§4.1's rule for a
    // drawn mark, as `formFieldPickerInk` is).
    profileNoticeInk: {
      color: theme.fg,
    },
    // *This makes it dive #130.*, closing the group whose date or time moved the dive.
    addProfileLine: {
      ...monoAside,
      paddingTop: 10,
      paddingHorizontal: CONTENT_INSET,
    },
    // *Site, buddy, notes, gear and the rest stay as you wrote them.* — and, for a file already on
    // the dive, *This file's values are already on this dive.* — with a cluster's air above it.
    addProfileAside: {
      ...monoAside,
      paddingTop: 22,
      paddingHorizontal: CONTENT_INSET,
    },
    // **Gas & cylinders** (strip 4): one row per gas the file names — *Gas 1 · Air* over
    // *transmitter* when the gas recorded pressures, and trailing it an arrow and the cylinder it
    // goes to. A row on the form's hairline at the board's 56, since it holds two lines; a press
    // opens the pairing sheet. **No chevron**, where the board draws one: it opens a sheet over
    // itself, and #5 keeps such a row unmarked (§0.6) — › is for a page, ⌄ for a fold.
    pairingRow: {
      ...hairlineRow,
      minHeight: 56,
      paddingVertical: 8,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 10,
    },
    pairingGas: {
      flexShrink: 1,
      gap: 1,
    },
    pairingGasLabel: {
      fontFamily: fonts['sans-medium'],
      fontSize: 15,
      color: theme.fg,
    },
    pairingTransmitter: {
      ...rowTag,
      lineHeight: 14,
    },
    pairingTarget: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      flexShrink: 1,
    },
    pairingArrow: {
      fontFamily: fonts.mono,
      fontSize: 13,
      color: theme.fgMuted,
    },
    pairingTargetText: {
      fontFamily: fonts.sans,
      fontSize: 15,
      color: theme.fg,
      flexShrink: 1,
    },
    // **The pairing sheet** (strip 4, frame 2): the record sheet's grammar — scrim, sheet, header,
    // Cancel (`recordSheet*`) — with one card per choice, 8 apart. A card is the record sheet's
    // `sheetItem` card at the board's 56 for a choice rather than an act: its words over a muted
    // mono line (`recordSheetActionLabel` / `recordSheetActionMeta`), and the chosen one checked in
    // ink at the trailing edge, in a box held empty on the others so their words do not shift.
    pairingSheetOptions: {
      gap: 8,
    },
    pairingOption: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 14,
      minHeight: 56,
      paddingVertical: 10,
      paddingHorizontal: 16,
      borderRadius: 14,
      backgroundColor: theme.sheetItem,
    },
    pairingOptionText: {
      flex: 1,
      gap: 2,
    },
    pairingOptionCheck: {
      width: 18,
      alignItems: 'center',
    },
    // The check's ink, read back as `.color` for `SymbolView`'s `tintColor`, as `profileNoticeInk` is.
    pairingOptionInk: {
      color: theme.fg,
    },
    // **From the computer's settings** (strip 3, the owner's pick A). The note tucked 4 up under
    // the cluster label, as the board sets it, with 12 before the first row.
    settingsNote: {
      ...monoAside,
      marginTop: -4,
      paddingBottom: 12,
      paddingHorizontal: CONTENT_INSET,
    },
    // One offered setting on the form's hairline: its label, then its two pills on one line.
    settingRow: {
      borderTopWidth: 1,
      borderTopColor: theme.border,
      paddingHorizontal: CONTENT_INSET,
      paddingTop: 10,
      paddingBottom: 12,
      gap: 8,
    },
    settingLabel: rowLabel,
    // The pills' line. Each pill stands in §0.5's 48 (`valueTarget`), 6 more than the pill above
    // and below it; this line hands those 6 back, so the row keeps the board's spacing and only
    // the target is bigger than what is drawn.
    settingValues: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      columnGap: 8,
      marginVertical: -6,
    },
    valueTarget: {
      minHeight: 48,
      minWidth: 48,
      justifyContent: 'center',
    },
    // **`valuePill`** (the board's token): 36 tall, fully round, `surface` at rest and inverted ink
    // when chosen — the chips' pair (`selectedFill` / `selectedInk`, §0.6: the chosen thing is the
    // inverted thing). A figure is mono with tabular figures, a word Archivo medium, both 14; the
    // small mono word beside it says where the value comes from, at 0.7 of the pill's own ink.
    // `minHeight`, so a large text size grows the pill rather than clipping it.
    valuePill: {
      minHeight: 36,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 7,
      paddingHorizontal: 14,
      borderRadius: 999,
      backgroundColor: theme.surface,
    },
    valuePillChosen: selectedFill,
    valuePillWord: {
      fontFamily: fonts['sans-medium'],
      fontSize: 14,
      color: theme.fg,
    },
    valuePillFigure: {
      fontFamily: fonts['mono-medium'],
      fontSize: 14,
      fontVariant: ['tabular-nums'],
      color: theme.fg,
    },
    valuePillSource: {
      fontFamily: fonts.mono,
      fontSize: 11,
      color: theme.fg,
      opacity: 0.7,
    },
    valuePillInkChosen: selectedInk,
    // **A field is a row, not a box** (DESIGN.md §0.6, M1d design pass) — the root every
    // field on this form shares: FormField.tsx, DateTimeField.tsx, and `OptionChips` in
    // DiveFormScreen.tsx. It is `detailRow` one screen over, made
    // typeable: a label leading, the value trailing, and a hairline on the row's TOP edge,
    // "the same rule dive rows follow" (`diveRow` above records at length why the edge is
    // not interchangeable — a top edge draws the line under whatever PRECEDES the row, so a
    // group's header gets a line beneath it and the group's last row closes on whitespace).
    //
    // What it replaces is the reason it exists: a label stacked above a bordered,
    // `surface`-filled, 10-radius input, drawn for every field whether or not it was being
    // used — "five bordered boxes down the core strip was the heaviest chrome in the app"
    // (§0.6), and a depth typed in Archivo inside a box that the detail screen read back in
    // Plex Mono inside no box at all.
    //
    // **`minHeight: 48` is §0.5's floor and carries over from `formFieldHeader`, which this
    // replaces.** It is not spacing and it is not decoration. It used to be what made the two
    // clear controls' vertical `hitSlop` land — slop is only ever delivered inside a target's
    // ancestors, and this row is that ancestor — and since M1h both are `clearFieldControl`,
    // a real 48 dp box, so the floor is now what the ROW has to be for one of them to fit in
    // it without stretching it. Either way it applies to every field rather than only to the
    // rows currently carrying one, for the reason it always did: with a conditional height, a
    // group's chips would move under a diver's finger the moment its mark and ring went.
    //
    // **No vertical padding, deliberately.** `formFieldInput` below carries the same 48, so
    // the input fills the row and the whole 48 dp is a live target for focusing the field.
    // Padding here would leave the row at the floor while the thing a diver actually taps sat
    // short of it — the shape `da2769f` found in four controls at once.
    formField: {
      ...hairlineRow,
      gap: 10,
    },
    // §0.6: "**Focus is what draws the affordance.**" Since the 2026-11-14 design pass the
    // affordance is a card (`formFieldCard` / `formFieldCardFocused` below) rather than a
    // full-bleed `surface` band, and what is left for the FIELD to do is drop the hairline on
    // its top edge: a filled card with a rule running along its top reads as a seam — the
    // design canvas's own note 2, "I dropped the rule on the focused row". The width stays, so
    // the row cannot move by a point when it takes focus; only the ink goes. `'transparent'`
    // is a rendering value rather than a design colour, the same reading the trip chevron's
    // borders give it above.
    formFieldFocused: {
      borderTopColor: 'transparent',
    },
    // **The focused field is a card** (2026-11-14, the design canvas). The full-bleed band it
    // replaces read as a highlighted stripe across the screen rather than as "the field you are
    // in", and the canvas draws a card: `surface`, radius 12, standing 8 in from each edge.
    //
    // The GEOMETRY is worn at rest as well as in focus — a negative margin that reaches out to
    // the card's edge and a padding that brings the contents straight back to `CONTENT_INSET`
    // — so focusing changes the fill and nothing else. A card that grew its padding on focus
    // would move the label and value under the finger that just touched them. Radius 12 is
    // the canvas's, and `surface` is the token §0.2 reserves for "cards, fields, charts". No
    // border and no shadow: §0.1 spends hue on depth, and a card on the ground needs neither
    // to read as one.
    //
    // `minHeight: 48` because the card is now the thing a press on the label lands on, and
    // §0.5's floor belongs on whatever a diver presses; the row inside it already meets it.
    formFieldCard: {
      minHeight: 48,
      marginHorizontal: -FOCUS_CARD_INSET,
      paddingHorizontal: FOCUS_CARD_INSET,
      borderRadius: 12,
    },
    formFieldCardFocused: {
      backgroundColor: theme.surface,
    },
    // **A row inside a card of rows** (issue #24, the account screen's field card). The card is
    // the fill, so the row draws no hairline across its top and no focus card of its own —
    // chrome on chrome — and takes the card's inner inset rather than the screen's. Focus still
    // shows, as the caret. Composed over `formField` and `formFieldCard`.
    formFieldGrouped: {
      minHeight: 52,
      paddingHorizontal: 0,
      borderTopWidth: 0,
    },
    formFieldCardGrouped: {
      minHeight: 52,
      marginHorizontal: 0,
      paddingHorizontal: FIELD_CARD_INSET,
    },
    // The caret and the selection, in ink (2026-11-14). iOS draws a field's caret in its own
    // blue, which made it the only hue anywhere in the app's chrome; the canvas draws an ink
    // caret, and §0.1 agrees. Read as `.color` at the call site, the way `formFieldPickerInk`
    // hands a colour to a native control.
    formFieldCaret: {
      color: theme.fg,
    },
    // The label/value line inside `formField` above. A separate style rather than putting
    // `flexDirection: 'row'` on the field itself, because a field is not always one line:
    // `OptionChips` puts a wrapping chip row under it, `DateTimeField` puts an opened picker
    // there, notes puts its own box there, and §2.3's autocomplete list now sits there too
    // (`formSuggestions` below) — §0.6: "The list belongs directly under the focused row."
    //
    // `justifyContent: 'space-between'` is what makes "the value trailing" (§0.6) true for a
    // field whose value has no `formFieldValue` slot to grow into: a control put straight in the
    // row would otherwise sit flush against the end of its label in the middle of an otherwise
    // empty row. It is a no-op for every field whose value slot carries `flex: 1`.
    //
    // **`minHeight: 48` is §0.5's floor, on the row rather than on one of its children, and
    // it is what puts a label in the same place in every field.** `formField` above states
    // the floor for the FIELD; a field whose value trails meets it through the input's own
    // matching 48 and the field's `justifyContent: 'center'`, so its label sits 24 below the
    // hairline. A field whose value is STACKED underneath — `OptionChips`, notes, an opened
    // picker — has content well past 48 already, so the centring is a no-op and this row
    // collapsed to the height of the label text alone: the label landed 10 below the
    // hairline and read as touching it (reported on the running app, on Settings, where
    // *Units* sat against the rule while *Dives before Ponor* beneath it did not). The floor
    // belongs here, where it holds whether the trailing slot contains an input or nothing at
    // all — and it is what makes `FIELD_EXTRA_CLEARANCE`'s own note ("the row above it... is
    // `minHeight: 48` with its input stretched to match") true of every field rather than of
    // most of them. A no-op wherever the row was already 48, which is every other field.
    //
    // **At a large text size the row is a column** (#200, `theme/largeText.ts`): the value goes under the
    // label. `formFieldLine` is the row that stays one line there, because what follows its label is a
    // mark or a control and not a value: a Settings row with nothing but its ›, a carried group of chips.
    formFieldRow: fieldRow,
    formFieldLine: fieldRow,
    // **A value and the control or mark after it, as one** (#200): a date and its ring, a place and its ›,
    // a cylinder and its ⌄. It takes what the label leaves, so at an ordinary size they stand where they
    // stood as the row's own children; at a large one they go under the label together.
    formFieldEnd: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
    },
    // §0.6's carried treatment, as M1h's design sheet redrew it — **a drawn return mark, where a
    // `carried ×` chip used to sit**, with a clear control on the rows that need one
    // (`formFieldCarryState`). What went with the chip is a filled `border` ground, the word
    // "carried", the divider that made its `×` read as a control, and the `hitSlop` arithmetic all
    // of that needed.
    //
    // The ink is `fgMuted` throughout: §0.1 spends every hue on depth, and a mark that says
    // where a value came from is metadata about the row, not the row's value.
    //
    // **The ink is a style rather than a colour passed to `SymbolView` directly**, which is
    // §4.1's rule for a drawn mark ("A *drawn* mark resolves that ink back to a sheet style
    // rather than painting it directly — theme/styles.ts gives every token-to-property
    // binding, and the graphics guard enforces it"). `formFieldPickerInk` above is the same
    // shape for the same reason, one control over.
    carriedMarkInk: {
      color: theme.fgMuted,
    },
    // **The same mark on a chosen tile** (#63: a carried Training wears it in its corner). That
    // ground is the inverted `action` one, where muted ink all but vanishes in light, so the mark
    // takes the chosen tile's own ink — the canvas's "in its ink" — and `formTileCarriedMark`
    // quietens it. A sheet style still, for the reason the one above gives.
    carriedMarkChosenInk: { ...selectedInk },
    // The cleared tag, *Not set · cleared* (§0.6, M1h; #5): what a field reads once the diver has
    // thrown its carried value away, so "nothing was carried here" and "I threw it away" stop looking
    // alike. Muted mono 11 — the same treatment a dive number wears in the §0.6 type table,
    // which is what this is: a small piece of metadata about the row, in the row's own value
    // slot.
    formFieldCleared: rowTag,
    // Where a row's value came from — the *New dive site* page's *from this dive* over a field it
    // prefilled from the dive (issue #19). The cleared tag's own treatment and slot, because it
    // is the same kind of aside about the row; `OptionChips` never draws the two together.
    // Spread rather than shared, so a test can tell the two apart by the style they wear.
    formFieldCaption: { ...rowTag },
    // **A carried group of chips: the return mark and the control that clears it, as one object**
    // at the end of the group's label line. The group's options stand on the rows below, so it has
    // no one value to lead, and pressing a chip is choosing, so throwing the carried answer away
    // needs a control of its own.
    //
    // From M1h until #156 every carried row but the two cylinder ones, whose mark stood after their
    // label, ended in this pair. A row that holds a value now has the mark right before the value, and
    // carry-over puts nothing after it (`formFieldCarried`, `formCarriedInline`): the 76 pt the pair
    // took kept those values off the edge the others end at.
    //
    // No `gap`: `clearFieldControl` below is a 48 dp box around a 20 pt glyph, so it brings 14
    // dp of its own padding to this join, and an explicit gap would draw the two halves apart
    // into two objects again.
    formFieldCarryState: {
      flexDirection: 'row',
      alignItems: 'center',
    },
    // **The control that empties a form row: a 20 pt drawn ring inside a real 48 dp box**
    // (§0.5's floor, and the owner's sheet in as many words — "a 20 px ring in a 48 dp box").
    // Shared by `OptionChips`' carried clear, `DateTimeField`'s optional-picker clear and the place
    // picker's search, through `ClearFieldControl`, because they are one control: §4.1's "a second
    // implementation is a defect, not a style preference".
    //
    // **The box IS the target, and that is the load-bearing property here.** What it replaces
    // is a compact chip that reached §0.5's floor through `hitSlop`, and the hazard that
    // arrangement carried is worth restating because it is the reason this is a box: slop is
    // invisible, so it is free to point anywhere — and it did, 21 dp INWARD over the word
    // "carried", so tapping that word cleared the field. The owner asked for a visible control
    // precisely so clearing would be deliberate ("a label you are expected to guess is
    // tappable is not an affordance"), and an invisible target over the label undoes exactly
    // that. On `DateTimeField` the same inward slop would have covered the picker's own
    // trigger, which sits immediately to this control's left — "clear the field" drawn over
    // "open the picker".
    //
    // A box has no such freedom: it occupies its own trailing column in the row, nothing of it
    // reaches back over the value or the label, and what a diver can see is exactly what a
    // diver can press. Its own test and `DateTimeField`'s assert that it carries no `hitSlop` at all.
    clearFieldControl: {
      minWidth: 48,
      minHeight: 48,
      alignItems: 'center',
      justifyContent: 'center',
    },
    clearFieldInk: {
      color: theme.fgMuted,
    },
    // `rowLabel` (this function's own top) — the detail screen's `detailLabel`, exactly, so
    // "Max depth" reads the same on the screen you type it into as on the screen you read it
    // back from. It was Archivo **14** in its own private definition until the M1d design
    // pass; §0.6 sets 15 and names the detail row as the source.
    //
    // `flexShrink: 1` rather than `flex: 1`: the same wrapping requirement `tripTitle` above
    // documents (Czech runs 20-30 % longer than English) still has to hold, and shrink is
    // what lets a long label wrap. Growing is deliberately left to `formFieldValue` below,
    // whose `flexBasis: 0` means the label absorbs ALL of the shrinking when the two compete
    // — so a long Czech label wraps to a second line and the value keeps its column, rather
    // than the value being squeezed to nothing.
    formFieldLabel: {
      ...rowLabel,
      flexShrink: 1,
    },
    // A label led by a figure glyph (issue #6): the glyph and the word as one unit that shrinks
    // like the bare label does, so a long Czech label still wraps rather than pushing the value.
    formFieldLabelLed: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      flexShrink: 1,
    },
    // A label and the ⓘ after it (issue #46), shrinking together. The 4 pt trailing margin plus
    // the row's 12 pt gap keep 16 pt clear after the mark, more than its 48 pt target reaches past
    // the 17 pt drawing (15.5), so a press meant for the value never opens the sheet.
    // Top-aligned, so a label that wraps keeps its mark on its first line (final review): Archivo's
    // 15 pt line is 16.3 pt tall and the drawing 17, so the two centres sit within half a point.
    formFieldLabelInfo: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 7,
      flexShrink: 1,
      marginRight: 4,
    },
    // ...except after a label led by a 24 pt figure glyph, whose unit the mark centres on.
    formFieldLabelInfoLed: {
      alignItems: 'center',
    },
    // The mark's own 48 pt box (§0.5), its negative margins giving the row the drawing's footprint.
    infoMarkTarget: {
      width: 48,
      height: 48,
      marginHorizontal: -15.5,
      marginVertical: -15.5,
      alignItems: 'center',
      justifyContent: 'center',
    },
    // A row's trailing half: the input, and the unit that follows it. `flex: 1` (basis 0) so
    // it takes whatever the label leaves and the value lands hard against the row's trailing
    // edge, the same place `detailValue`'s own `textAlign: 'right'` puts it one screen over.
    formFieldValue: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'flex-end',
      gap: 5,
    },
    // The typed value itself — `rowValueSans`, i.e. `detailValueText` made editable. **No
    // border, no radius, no fill:** §0.6 gives the box to focus alone (`formFieldFocused`
    // above), so an unused field draws nothing at all.
    //
    // `minHeight: 48` is §0.5's floor on the thing a diver actually taps to start typing, and
    // it deliberately matches `formField`'s own so the input fills the row rather than
    // floating in the middle of it — the row's whole height focuses the field. `padding: 0`
    // because the row owns the inset now; the input's own 12/10 would have offset the value
    // from the label beside it.
    formFieldInput: {
      ...rowValueSans,
      flex: 1,
      minHeight: 48,
      padding: 0,
    },
    // §0.6: "Figures in mono, names in sans... a depth, duration, pressure or temperature is
    // a data figure and takes Plex Mono 15 with tabular figures (§0.2); a site, centre or
    // buddy is a name and stays Archivo." Composed ON TOP of `formFieldInput` above, never
    // standalone, and chosen EXPLICITLY per field at the call site (`FormField`'s `mono`
    // prop) — the same rule, and the same reason, `DiveDetailScreen`'s own `Field.mono`
    // follows: a new field must not be able to pick up the wrong face by accident, and the
    // keyboard a field asks for is not the same question (latitude and a cylinder count both
    // take a numeric keypad; only one of them is a figure a diver reads back).
    formFieldInputMono: rowValueMono,
    // **A carried value's mark, over the input it stands in** (#156): the slot's own line laid over it —
    // the same gap, level with the same edges — holding the mark, the value again unseen, and its unit
    // unseen. The copy ends where the typed text ends, so the mark stands 8 before its first letter.
    formFieldCarried: {
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'flex-end',
      gap: 5,
    },
    // `CARRIED_MARK_GAP` before the value, of which the line's own gap is 5.
    formFieldCarriedMark: { marginRight: CARRIED_MARK_GAP - 5 },
    formFieldCarriedCopy: { ...rowValueSans, flexShrink: 1 },
    // The copy whose first line the mark opens: on the 20 line `formCarriedInline` counts on.
    formFieldCarriedFirstLine: { lineHeight: 20 },
    // The ink alone, not `opacity`: the mark may stand inside the copy, and it is drawn.
    formFieldCarriedUnseen: { color: 'transparent' },
    // A value as long as the row fills the input from its leading edge, so the input keeps the mark's
    // own width and gap free there. A shorter value ends at the other edge and does not move.
    formFieldInputCarried: { paddingLeft: CARRIED_MARK_SIZE + CARRIED_MARK_GAP },
    // The unit that follows a figure, "as a muted suffix, exactly as `12.2 m` reads on the
    // detail" (§0.6). Mono like the figure it qualifies and muted so it never competes with
    // it — the same relationship `depthUnit` above draws between a depth and its `m`, at row
    // scale. It is a sibling `Text`, never concatenated into the input's own value: what the
    // diver typed has to stay exactly what the form holds.
    //
    // **Drawn whether or not there is a figure yet** (2026-11-14). An empty numeric field used
    // to show its unit as the input's placeholder instead (§0.6: "so the row still says what
    // belongs in it") — and a right-aligned empty input draws its caret at its trailing edge,
    // which is exactly where a right-aligned placeholder ends, so focusing an empty `min` row
    // put the caret through the `n`. As a sibling the unit always sits after the caret, and the
    // row still says what belongs in it. Never also a placeholder: that would read "m m". Since
    // issue #5 an empty row the diver is not in reads `formFieldNotSet` alone instead.
    formFieldUnit: {
      fontFamily: fonts.mono,
      fontSize: 15,
      color: theme.fgMuted,
    },
    // **A typed value at a large text size** (#200): a copy of it, drawn, with the input laid over it. A
    // one-line input cuts what does not fit, and figures with it — `21 °C` read *2 °C* — where a text
    // wraps. So while the diver is not in the field the copy is what is read and the input keeps its ink
    // to itself; in the field it is the other way round, and the copy, held to one line, still says where
    // the unit stands. On the 20 line `formCarriedInline` counts on, as a place's name is.
    formFieldCopy: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      flexShrink: 1,
    },
    formFieldCopyText: { ...rowValueSans, lineHeight: 20, textAlign: 'left', flexShrink: 1 },
    formFieldCopyMono: { ...rowValueMono, lineHeight: 20, textAlign: 'left', flexShrink: 1 },
    formFieldCopyMuted: { color: theme.fgMuted },
    formFieldInputLaid: {
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      minHeight: 0,
      textAlign: 'left',
    },
    formFieldInputQuiet: { color: 'transparent' },
    // Notes, and notes alone: the one field the detail screen does NOT render as a row —
    // there it is `detailNotes`, a full-width paragraph under its cluster, because a
    // paragraph right-aligned in a trailing slot is unreadable. So the form follows it there
    // too: the label keeps its row, and the box drops to the full width beneath it, in the
    // same face, size, ink and line height `detailNotes` uses.
    //
    // `flex: 0` undoes `formFieldInput`'s own `flex: 1` (basis 0), which in a COLUMN would
    // resolve to zero height and leave the field invisible. `marginBottom` is
    // `FIELD_EXTRA_CLEARANCE` — see that constant for why anything below a row owns its own
    // clearance to the next row's hairline.
    formFieldInputMultiline: {
      flex: 0,
      alignSelf: 'stretch',
      minHeight: 96,
      lineHeight: 22,
      textAlign: 'left',
      textAlignVertical: 'top',
      marginBottom: FIELD_EXTRA_CLEARANCE,
    },
    // *Not set* (issue #5): what an empty row reads while the diver is not in it — the value's own
    // face and size in muted ink, trailing as a value does. Archivo on a figure row too: it is a
    // word, not a figure. A sibling `Text` after the input, never its placeholder (§10, 2026-11-14:
    // the caret ran through a right-aligned one). Spread, so a test can tell it from the other
    // muted values that share the treatment.
    formFieldNotSet: { ...rowValueSansMuted },
    // ...and on a block (notes, a description), over the box's first line: leading as the block's
    // text does, on the same 22 line from the same top-left corner, so it stands where the first
    // typed word will.
    formFieldNotSetStacked: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      lineHeight: 22,
      textAlign: 'left',
    },
    // The unseen copy of a block's text that says which line the caret is on (issue #136): the box's
    // own face, line and width from the same top-left corner. The line's own box gets its place from
    // the platform's lines.
    formFieldCaretMeasure: { position: 'absolute', top: 0, left: 0, right: 0, opacity: 0 },
    formFieldCaretMeasureText: { ...rowValueSans, lineHeight: 22, textAlign: 'left' },
    formFieldCaretMeasureLine: { position: 'absolute', left: 0, width: 1 },
    // DateTimeField.tsx's trigger (M1d, date/time pickers): the control that stands where a
    // `formFieldInput` stands for every other field, so the form reads as one column of
    // identically-shaped rows rather than one odd row among six. Deliberately the same slot
    // as `formFieldInput` above — same `flex: 1`, same 48 dp floor (§0.5), and since the M1d
    // design pass the same absence of a box — because it IS that field, with a picker behind
    // it instead of a keyboard.
    //
    // `justifyContent: 'center'` rather than the input's own text-centring: this holds a
    // `Text`, not a `TextInput`, and a `Text` does not vertically centre itself in a box
    // taller than its line. `alignItems: 'flex-end'` is what `textAlign: 'right'` does for
    // the input — the value trails, like every other value in the column.
    formFieldPicker: {
      flex: 1,
      minHeight: 48,
      justifyContent: 'center',
      alignItems: 'flex-end',
    },
    // The value the trigger shows — `rowValueMono`, the same face `detailValue` gives the
    // "Date" and "Time in" rows one screen over, which is what §0.2 reserves for a timestamp.
    //
    // It used to be Archivo, under a comment arguing that "one mono row among six sans ones
    // reads as a different KIND of field rather than as data." That was true of the form as
    // it stood, where every value was sans and mono would have been the odd one out; §0.6's
    // design pass removes the premise rather than the conclusion. The form is a mixed column
    // of figures and names now, exactly as the detail screen is, and a date is a figure in
    // both places or in neither.
    formFieldPickerText: rowValueMono,
    // **A picker field's value in words** (#144): *Expires*' *Doesn't expire*, which the diver set.
    // A value, so in ink like a typed name (`rowValueSans`), and words, so Archivo on this row of
    // figures; never the *Not set* face, which is for a row that holds nothing.
    formFieldPickerWords: rowValueSans,
    // The web build's empty date input while the diver is in it: the browser's own `dd/mm/yyyy`
    // mask in the value's face and muted ink, so it reads as no answer typed without looking filled
    // in. Out of it, the input is unseen and *Not set* stands in its slot (below).
    formFieldPickerTextUnset: {
      ...rowValueMono,
      color: theme.fgMuted,
    },
    // **The web build's *Not set* on an empty date or time** (#140): the slot `formFieldPicker` is,
    // laid over the unseen input, so the word trails and centres as a value does and the row reads
    // as every other empty row (#5). `pointerEvents: 'none'`: a click lands on the input below and
    // opens the browser's picker as before.
    formFieldPickerNotSet: {
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      justifyContent: 'center',
      alignItems: 'flex-end',
      pointerEvents: 'none',
    },
    // **The Site and Centre rows' value slot** (issue #19) — the press behind a place the diver
    // chooses on a page of its own rather than types. `formFieldPicker`'s slot (`flex: 1`, the 48
    // floor, the value trailing) holding a column: the name, and the caption under it, 3 apart as
    // a picker row's are. The vertical 6 keeps a name long enough to wrap off the hairlines; one
    // line still sits in the 48.
    formFieldPlace: {
      flex: 1,
      minHeight: 48,
      justifyContent: 'center',
      alignItems: 'flex-end',
      paddingVertical: 6,
      gap: 3,
    },
    // The name: Archivo 15 in ink, the size of every other value in the column and trailing like
    // them (#156; it was the picker's Medium 16), wrapping against that edge rather than clipping
    // (§0.5: never `numberOfLines`), on a 20 line.
    formFieldPlaceName: {
      ...rowValueSans,
      lineHeight: 20,
    },
    // **The return mark inside a read-back value's own first line** (`CarriedValue`, #156): the 16 pt
    // mark and the gap after it. An inline box stands on the text's baseline, so its height is what
    // centres the mark on the letters: 11 is Archivo 15's capitals, and the mark runs over it evenly.
    // `CarriedValue` puts the mark at its middle, and higher as the diver's text grows.
    //
    // **iOS stands the box where the baseline would be without a `lineHeight`**: React Native centres the
    // letters in their line with a baseline offset, and the box does not get it. On a 20 line that is
    // 1.8, (20 − Archivo 15's own 16.3) / 2, so the box is twice that taller and its middle that much
    // higher. Every text it opens is on a 20 line.
    formCarriedInline: {
      width: CARRIED_MARK_SIZE + CARRIED_MARK_GAP,
      height: Platform.OS === 'ios' ? 14.6 : 11,
    },
    // Out of the box's flow, so that a browser stands the box on its own bottom edge as well: there the
    // mark is a letter of an icon font, and a box takes its baseline from the text in it.
    formCarriedInlineMark: { position: 'absolute', left: 0 },
    // A read-back value's caption, under it at the row's trailing edge (#44): *usual in Croatia*
    // under an assumed cylinder. Mono 11 over a 14 line, muted, right — `detailValueCaption`'s
    // treatment, which is the same caption on the dive detail.
    formValueCaption: {
      fontFamily: fonts.mono,
      fontSize: 11,
      lineHeight: 14,
      color: theme.fgMuted,
      textAlign: 'right',
    },
    // **An extra cylinder's compact row** (#44, the board's strip 5): its role small and mono over
    // the hairline, the summary in the row's own ink, and the disclosure chevron; the pressure pair
    // sits right under it. The role is a label (mono 10.5 uppercase muted, `rowTag`'s family), the
    // summary a value (`formCylinderValue`), so a cylinder reads as one line and not a form.
    formCylinderHead: {
      minHeight: 48,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      paddingHorizontal: CONTENT_INSET,
      borderTopWidth: 1,
      borderTopColor: theme.border,
    },
    formCylinderRole: {
      fontFamily: fonts.mono,
      fontSize: 10.5,
      color: theme.fgMuted,
      textTransform: 'uppercase',
      letterSpacing: 1,
    },
    formCylinderSummary: {
      flex: 1,
      textAlign: 'right',
    },
    // **A cylinder read as one line, in Archivo** — the closed back-gas row (`2 × 12 l steel`) and
    // an extra cylinder's head (`7 l steel · EAN50`), as the board draws them and the detail reads
    // them (the owner's call on #44's pull request), where the form's other picker values are mono
    // (`formFieldPickerText`). Muted for an assumption, *Not specified* or *Not set*, as those are.
    // On the 20 line a place's name has, which `formCarriedInline` counts on.
    formCylinderValue: { ...rowValueSans, lineHeight: 20 },
    formCylinderValueMuted: { ...rowValueSansMuted, lineHeight: 20 },
    // *+ Add cylinder* at the foot of the group: the outlined pill, in a 48 dp target.
    formAddCylinder: {
      minHeight: 48,
      minWidth: 48,
      justifyContent: 'center',
      alignItems: 'flex-start',
      paddingHorizontal: CONTENT_INSET,
      borderTopWidth: 1,
      borderTopColor: theme.border,
    },
    formAddCylinderPill: actionPill,
    formAddCylinderLabel: actionPillLabel,
    // The line under the size chips while the size is assumed (#44): a sentence, so sans 13 over
    // 18 in muted ink, led by the `≈` in a 14 pt slot of its own — the slot `detailValueMark`
    // gives `=` on the detail, so the mark stands in a column rather than inside the sentence.
    formAssumedHelper: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      // It sits between rows, outside any field, so it carries the rows' own inset.
      paddingHorizontal: CONTENT_INSET,
      paddingBottom: FIELD_EXTRA_CLEARANCE,
    },
    formAssumedHelperMark: {
      width: 14,
      fontFamily: fonts.mono,
      fontSize: 13,
      lineHeight: 18,
      color: theme.fgMuted,
    },
    formAssumedHelperText: {
      flex: 1,
      fontFamily: fonts.sans,
      fontSize: 13,
      lineHeight: 18,
      color: theme.fgMuted,
    },
    // **A cylinder's two gauge readings as two slots on one row** (#44, the board): start → end,
    // each its own input. A slot is a filled box — `surface`, radius 8, 62 × 36, the figure in
    // mono 15 — because two bare inputs side by side give no edge to aim a thumb at. Focus draws
    // a 1.5 ink border, worn transparent at rest so focusing moves nothing.
    pressureSlot: {
      width: 62,
      height: 36,
      padding: 0,
      borderRadius: 8,
      borderWidth: 1.5,
      borderColor: 'transparent',
      backgroundColor: theme.surface,
      fontFamily: fonts.mono,
      fontSize: 15,
      fontVariant: ['tabular-nums'],
      color: theme.fg,
      textAlign: 'center',
    },
    pressureSlotFocused: {
      borderColor: theme.fg,
    },
    // The 48 dp box around each slot (§0.5): the 36 tall slot is what a diver sees, this is what
    // their thumb has to land in — a press anywhere in it focuses the slot.
    pressureSlotBox: {
      minHeight: 48,
      justifyContent: 'center',
    },
    // The arrow between the two slots, mono 13 and muted: it says which reading is which.
    // The pair in the row's value slot, and each half of it: *start* with the arrow, *end* with the unit.
    // Halves because at a large text size *end* goes under *start* (#200); at an ordinary one they stand
    // as the four did, 5 apart.
    pressurePair: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'flex-end',
      gap: 5,
    },
    pressureHalf: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
    },
    pressureArrow: {
      fontFamily: fonts.mono,
      fontSize: 13,
      color: theme.fgMuted,
    },
    // Under a paired name — `on this phone only`, or the country's ISO code: a picker row's own
    // meta line (`pickerRowMeta`), because it is the same line about the same place.
    formFieldPlaceCaption: {
      ...nameMeta,
      textAlign: 'right',
    },
    // Colour handed to the picker's own iOS API (`textColor`, `accentColor`) — read as
    // `.color` at the call site, the same way FormField.tsx already reads
    // `formFieldLabel.color` for `placeholderTextColor`. A native control is OS chrome, like
    // the keyboard, but where it exposes a colour that colour must still come from the
    // tokens: §0.1 gives every hue in this app to depth, and a system accent (iOS's default
    // blue) inside a form would be a second meaning for colour. Inverted ink for the
    // selection, matching `formChipSelected` above; plain ink for the text.
    formFieldPickerInk: {
      color: theme.fg,
    },
    formFieldPickerAccent: {
      color: theme.action,
    },
    /* The `×` that cleared an optional picker field back to "not set" (`timeIn`) used to be a
       second chip here — `border` fill, mono, muted, its own copy of the padding, and the same
       `hitSlop` the carried chip needed. It is `clearFieldControl` above now, through
       `ClearFieldControl`, on the plain ground that one gesture has one control (§4.1). Both
       were already the same gesture in the same slot; they are now the same control. */
    // §2.3's autocomplete list (FormField.tsx), in the slot §0.6 fixes for it — "directly
    // under the focused row" — and, since the 2026-11-14 design pass, **under the card rather
    // than inside it**, on the screen's own ground, as the design canvas draws it: the card is
    // the field, and the rows beneath are what the field is offering.
    //
    // §0.6 held this list at "the least this can be" until M2 reworked site search, on the
    // grounds that designing it earlier meant designing it twice. M2 has landed and the canvas
    // is that design, so the rows now carry what makes them choosable — the name in ink, and
    // what the diver has done with it muted beneath — instead of a column of muted words that
    // read as disabled text.
    //
    // The negative margin takes the list to the screen edge, so each row's hairline is
    // full-bleed exactly as a dive row's is; each row brings `CONTENT_INSET` back as padding.
    formSuggestions: {
      marginHorizontal: -CONTENT_INSET,
    },
    // "YOUR BUDDIES · 3" — the cluster label, the canvas's group header over the diver's own
    // history. The top padding plus the field's own `gap` is the canvas's 16 from the card;
    // the bottom is its 8 to the first hairline.
    formSuggestionsTitle: {
      ...clusterLabel,
      paddingHorizontal: CONTENT_INSET,
      paddingTop: 6,
      paddingBottom: 8,
    },
    // One offer: a full-bleed row with a hairline on its top edge, "the same rule dive rows
    // follow", the name over its history. `minHeight` is §0.5's
    // floor — a suggestion is a control a diver taps with wet hands — and a row with history
    // under its name comes out at the canvas's 64 through the padding and the two lines.
    formSuggestion: {
      ...pageColumn,
      minHeight: 48,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      paddingVertical: 12,
      paddingHorizontal: CONTENT_INSET,
      borderTopWidth: 1,
      borderTopColor: theme.border,
    },
    // The leading column: the name over its history, 3 apart (the canvas's own gap).
    formSuggestionBody: {
      flex: 1,
      gap: 3,
    },
    // **The name is in ink now** (2026-11-14). It was `rowLabel`, muted, on the reasoning that
    // an offer is not yet a value — and a column of muted names with nothing under them read
    // as greyed-out text rather than as places the diver has been. The canvas draws a name the
    // way a dive row draws a site, and it is the muted line BENEATH it that says "a record to
    // pick" rather than "a value you entered".
    formSuggestionText: suggestionName,
    // What the diver has done with this name — "4 dives · last 18 kvě 2026" (`nameMeta`).
    formSuggestionMeta: nameMeta,
    // FormGroup.tsx's own root — one of §2.2's six collapsible groups. `borderTopWidth`
    // (not bottom) is the same "chrome the type scale does not cover" rule `diveRow`
    // above documents at length: a top edge draws the seam under whatever precedes this
    // group, so groups read as separated by a hairline plus whitespace, never doubled up
    // between two adjacent groups the way a bottom edge would.
    formGroup: {
      borderTopWidth: 1,
      borderTopColor: theme.border,
    },
    // The disclosure control — §0.5's own "48 dp minimum tap targets, including each
    // group's header." No `paddingTop` on `formGroup` above to stack under it: that floor
    // already leaves roughly 19 px of slack around a 10.5 px label, and the two together read
    // as a gap nothing asked for — the same arithmetic `detailHero`/`detailBack` above record.
    formGroupHeader: {
      minHeight: 48,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 12,
      paddingHorizontal: CONTENT_INSET,
    },
    // §0.6: "**A group header is a cluster label** — Plex Mono 10.5, uppercase, +0.14 em,
    // muted. *Conditions* and *Gas & cylinders* name the same groups on both screens and used
    // to carry two different treatments." `clusterLabel` at the top of this function is that
    // one treatment, read here and by `detailClusterTitle` above; this was Archivo Medium 15
    // in full ink, which is a heading, and the same words one screen over were a mono label.
    formGroupTitle: {
      ...clusterLabel,
      flex: 1,
    },
    // What a closed group holds (`FormGroup`'s `hint`): the muted mono `newPlaceHeaderNote` is,
    // one line, shrinking before the title does not.
    formGroupHint: {
      fontFamily: fonts.mono,
      fontSize: 11.5,
      lineHeight: 17,
      color: theme.fgMuted,
      textAlign: 'right',
    },
    // The fold mark's box: nothing at an ordinary size, where the mark is the header's last child. At a
    // large one the header is a column (#261), and the mark keeps the header's right end.
    formGroupMark: {},
    // The hint and its caption as one right-aligned pair before the chevron (#63): the hint's own
    // 60% cap moves to the block, so a caption cannot push the title off the row.
    formGroupHintBlock: {
      flexShrink: 1,
      maxWidth: '60%',
      alignItems: 'flex-end',
    },
    formGroupHintCaption: {
      fontFamily: fonts.mono,
      fontSize: 11,
      lineHeight: 15,
      color: theme.fgMuted,
      textAlign: 'right',
    },
    // §0.6: "**A collapsible group is marked by a chevron, not by the words 'Show'/'Hide'.**
    // **Drawn, not typed** — the same reason §0.6 already gives for rating marks: a glyph's
    // size varies by typeface, so a typed chevron looks broken somewhere. It rotates to show
    // state, needs no translation, and drops a word from a row that is otherwise pure
    // structure."
    //
    // **Named for the rule rather than for its first caller** (M1h). It was `disclosureChevron`
    // while a group header was the only thing that disclosed anything; §0.6 now states the
    // rule on the axis the controls actually differ on — *a control that discloses further
    // rows in place carries the chevron; one that opens a picker over the row does not* (since
    // #5 the same L, turned to point right, is the page mark, `pageMark`) — so the form's
    // cylinder row wears the same mark for the same reason and `DateTimeField`'s picker trigger
    // still wears none. A style named after one of its callers invites the next one to draw its own.
    //
    // Drawn exactly as `reorderArrowUp`/`reorderArrowDown` above are, and for the reason
    // those record: neither bundled font (Archivo, IBM Plex Mono — theme/fonts.ts) carries a
    // chevron code point, so a typed one renders as tofu or nothing, device-dependent. That
    // finding is what made the header carry the WORD "Show"/"Hide" until now; §0.6 keeps the
    // finding and changes the conclusion, because a glyph is not the only alternative to a
    // word. Two adjacent borders on a zero-content box, rotated, is the same no-image
    // no-path-library technique the reorder arrows use for a triangle.
    //
    // `fgMuted` — the same ink `formGroupTitle` beside it wears, so the mark reads as part of
    // the header rather than as the loudest object on a row of quiet ones. The 2 dp stroke is
    // the smallest that stays visible against `bg` in both themes at this size.
    disclosureChevron: {
      width: 9,
      height: 9,
      borderRightWidth: 2,
      borderBottomWidth: 2,
      borderRightColor: theme.fgMuted,
      borderBottomColor: theme.fgMuted,
      // 45° clockwise turns the box's bottom-right corner — the only corner its two borders
      // draw — into a chevron pointing DOWN: closed, "there is more below this."
      transform: [{ rotate: '45deg' }],
    },
    // The same mark turned through a half-circle, so open points UP. A second `transform`
    // rather than an `Animated` value: nothing else in this app animates yet, and a rotation
    // that snaps is still a rotation — §0.6 asks the mark to SHOW state, not to perform the
    // transition. Composed over the base style, which is why this repeats `transform` (the
    // whole property is replaced, not merged) and nothing else.
    disclosureChevronExpanded: {
      transform: [{ rotate: '225deg' }],
    },
    // **The row marks** (#5, §0.6): what a press does is said by the mark after the value — › opens
    // a page, ↗ leaves the app, ⌄ (`disclosureChevron`) folds in place. › is the same drawn L as the
    // chevron, turned to point right; the line size is for a pill or a mono line. `RowMark` owns them.
    pageMark: {
      width: 9,
      height: 9,
      borderRightWidth: 2,
      borderBottomWidth: 2,
      borderRightColor: theme.fgMuted,
      borderBottomColor: theme.fgMuted,
      marginLeft: 10,
      transform: [{ rotate: '-45deg' }],
    },
    pageMarkLine: {
      width: 7,
      height: 7,
      borderRightWidth: 1.6,
      borderBottomWidth: 1.6,
      borderRightColor: theme.fgMuted,
      borderBottomColor: theme.fgMuted,
      marginLeft: 6,
      transform: [{ rotate: '-45deg' }],
    },
    outsideMark: { width: 14, height: 14, marginLeft: 10 },
    // The line-size ↗ is smaller as the line › is: the same 14-grid path in an 11 box (`RowMark`).
    outsideMarkLine: { width: 11, height: 11, marginLeft: 6 },
    // **A mark stands 10 after its text in every row** (#5): in a row whose own 12 `gap` already
    // spaces its children (a card, a source, a suggestion, a gear row, the form's place row), the
    // mark's wrapper takes the gap back, so the mark's own 10 is all that stands between them.
    rowMarkAfterGap: { marginLeft: -12 },
    // **Pressed fills** (#5, §0.6): a row on `bg` takes `surface`, a card on `surface` takes
    // `border`, a bordered pill takes `surface`, an inverted control or a bare glyph dims.
    pressedRow: { backgroundColor: theme.surface },
    pressedCard: { backgroundColor: theme.border },
    pressedPill: { backgroundColor: theme.surface },
    pressedDim: { opacity: 0.7 },
    // **Acts are bordered pills** (#5): wrapping, 8 apart, at the content inset, no hairline above.
    pillRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: 8,
      paddingHorizontal: CONTENT_INSET,
    },
    // The width a turning ring adds to its pill (the ring's 18 and `actLabelRowInPill`'s gap), kept
    // free at the row's end while no pill of it turns, so the row breaks in the same place (#153).
    pillRowRingRoom: { paddingRight: CONTENT_INSET + 18 + PILL_RING_GAP },
    outlinePillBoxed: outlinePillBox,
    outlinePillShape: { ...outlinePill, flexDirection: 'row' },
    outlinePillLabelBoxed: outlinePillLabel,
    outlinePillLabelQuiet: { ...outlinePillLabel, color: theme.fgMuted },
    // A disabled pill dims whole, border and words, so a disabled destroying pill is not an enabled one.
    outlinePillDisabled: { opacity: 0.4 },
    formGroupBody: {
      paddingBottom: 16,
    },
    // A fixed-choice field (entry, salinity, water body, suit, cylinder material) —
    // diveFormSchema.ts's own docblock on `optionalPicked` is explicit that these values
    // are "never something a diver could type... rejecting one is catching a real bug
    // upstream": that guarantee only holds if the UI actually restricts input to the
    // fixed list, so these render as tappable chips rather than a FormField the diver
    // could mistype — a mistyped enum would fail zodResolver's per-field validation and
    // block the WHOLE form's `handleSubmit`, exactly the "never block a save" (§1)
    // failure this screen exists to avoid.
    // In the slot §0.6 gives a field's second line, under its own label row — a fixed-choice
    // field cannot put six water-body chips at Czech length into a trailing slot without
    // wrapping them into a column two words wide.
    //
    // It is therefore the one thing on this form that does NOT trail, and that is deliberate:
    // this is a set of options to read through, not a value to read off, and a set reads
    // left-to-right. Trailing them was tried on the simulator first and is what made the
    // decision — six chips fill the first line and push the seventh to the far right, so the
    // block is left-aligned except for one orphan hanging under its own last chip.
    // `paddingBottom` is `FIELD_EXTRA_CLEARANCE` — see that constant.
    formChipRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
      paddingBottom: FIELD_EXTRA_CLEARANCE,
    },
    // The rating's five tap targets, in the same second-line slot `formChipRow` above
    // occupies and for the same §0.6 reason — this is a set of options to read through, not a
    // value to read off, so it starts at the leading edge under its own label.
    //
    // **No `gap`, unlike the chip row, and no wrapping.** Each target is already 48 dp wide
    // (`ratingTarget`), so the dots sit 48 apart with nothing added; a gap on top of that
    // would space five 18 px circles nearly four diameters apart and stop them reading as one
    // scale. Five targets come to 240 dp, which fits the narrowest phone this app targets
    // without wrapping — and wrapping is what must not happen here, since a rating broken
    // across two lines stops being a row of five at a glance. The chip row wraps because six
    // water-body chips at Czech length genuinely cannot fit; a rating's width is fixed and
    // known, so it is laid out to fit rather than allowed to reflow.
    //
    // **`marginLeft` is what makes the sentence above true**, and it was missing until a
    // review put a ruler on the screen. Each target is 48 dp with its 18 dp dot centred
    // inside it (`ratingTarget`, §0.5's floor), so the first dot's ink began 15 dp to the
    // right of the label above it and of every chip row on the form — an indent nothing asked
    // for, on the one row that is supposed to start where the others do. In code it looks
    // right, because each *style* is right; it is only visible on a device, and 15 dp is
    // exactly the size that reads as "slightly off" rather than as broken.
    //
    // So the row gives back precisely the slack the target's own centring takes, computed
    // from the two sizes rather than written as `-15`: change either and this follows. The
    // dots keep their centred 48 dp targets — see `ratingTarget` for why that centring must
    // not be traded away instead — and the row's trailing target simply overhangs into the
    // field's own padding, which nothing else occupies.
    formRatingRow: {
      flexDirection: 'row',
      alignItems: 'center',
      marginLeft: -(RATING_TARGET_SIZE - RATING_DOT_FIELD_SIZE) / 2,
      paddingBottom: FIELD_EXTRA_CLEARANCE,
    },
    // **A chip is filled** — the owner's call after seeing the form built, now written into
    // §0.6: "`surface` behind an unselected chip, `action` ink behind the selected one — the
    // same invert the save control uses, so 'the chosen thing is the inverted thing' is one
    // rule across the app."
    //
    // The fill was taken away during the M1d design pass, under the reading that §0.6's
    // "The focused row fills with `surface`; nothing else does" spent the token on the
    // focused row alone. §0.6 now answers that directly rather than leaving it inferred, and
    // it does so with its eyes open: "This does put a `surface` fill on two different things
    // (a chip, and the focused row); they are told apart by shape and scale rather than by
    // colour, a small pill inside a row against a full-bleed fill. Recorded as a known
    // trade-off, not an oversight." So the outline stays *and* the ground comes back — an
    // unfilled chip on the app's `bg` reads as an outline drawn on nothing, which is the
    // opposite failure from the one the removal was fixing.
    //
    // The at-rest/chosen pair is still exactly `actionPill`/`selectedFill`'s, the one the form's
    // other chosen-state controls wear, rather than a second way of saying the same thing; only the at-rest ground is new.
    // `flexDirection: 'row'` and the 6 dp gap are what let §0.6's icon stand BESIDE the
    // label rather than over it — "it supplements the label rather than replacing it, never
    // an icon alone." A chip with no icon — every chip on the form but `Entry`'s shore and
    // boat, since M1i took the scale marks out — is a row of one child, which lays out exactly
    // as the centred column did.
    formChip: {
      minHeight: 48,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 10,
      paddingHorizontal: 14,
      backgroundColor: theme.surface,
    },
    // `selectedFill`/`selectedInk` at the top of this function — the §0.1 inverted-ink
    // pair every "this one is chosen" state in the app shares, rather than a second
    // colour meaning invented per control.
    formChipSelected: selectedFill,
    formChipText: {
      fontFamily: fonts['sans-medium'],
      fontSize: 13.5,
      color: theme.fg,
    },
    formChipTextSelected: selectedInk,
    // The chip the app ASSUMED rather than one anybody chose (#44, the board's size chips): no
    // fill and a dashed muted outline, so it reads as a suggestion standing in the row and never
    // as a choice. Composed over `formChip`; the 1.5 stroke keeps the dash visible at chip scale.
    formChipAssumed: {
      backgroundColor: 'transparent',
      borderStyle: 'dashed',
      borderWidth: 1.5,
      borderColor: theme.fgMuted,
    },
    // The same choice laid out as tiles (issue #6): Ponor's drawn icon over the word, for the fields
    // whose values have a shape (§0.6's table). The chip's border, ground and invert, so a tile and a
    // chip are one control drawn two ways; rows of equal-width tiles, the last row padded with
    // spacers so a short row does not stretch its tiles. `minHeight`, never `height`: a large
    // accessibility text size grows the tile instead of clipping its word, and a long Czech word
    // wraps onto as many lines as it needs (the label has no `numberOfLines`) rather than being cut.
    formTileGrid: {
      gap: 8,
      paddingBottom: FIELD_EXTRA_CLEARANCE,
    },
    formTileRow: {
      flexDirection: 'row',
      gap: 8,
    },
    formTile: {
      flex: 1,
      minHeight: 88,
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 12,
      paddingHorizontal: 6,
      paddingVertical: 10,
      backgroundColor: theme.surface,
    },
    // Four to a row (waves) is shorter, as the canvas draws it.
    formTileShort: {
      minHeight: 80,
    },
    formTileSelected: selectedFill,
    formTileText: {
      fontFamily: fonts['sans-medium'],
      fontSize: 13.5,
      lineHeight: 17,
      color: theme.fg,
      textAlign: 'center',
    },
    formTileTextSelected: selectedInk,
    // The empty slot that pads a short row. A tile's padding and border count toward its width
    // under `flex: 1`, so the slot carries the same (an invisible border), or a short row's tiles
    // come out wider than a full row's — seen on the simulator, *Semidry* and *Dry*.
    formTileSpacer: {
      flex: 1,
      paddingHorizontal: 6,
      borderWidth: 1,
      borderColor: 'transparent',
    },
    // **A carried member's return mark, in its tile's top-right corner** (#63, the canvas's
    // `carriedTileMark`): out of the tile's flow, so the icon and the word stay where every other
    // tile has them, and at three quarters of the tile's ink so it reads quieter than the word.
    formTileCarriedMark: {
      position: 'absolute',
      top: 5,
      right: 4,
      opacity: 0.75,
    },
    // A tile's word and its note, as far apart as the tile's own parts are; under each other at every size,
    // where at a large one the drawing stands before them (#261).
    formTileWords: { alignItems: 'center', gap: 6 },
    // **A word under a tile's own** (#58: *retired* on an item the dive already holds), the board's
    // caption: mono 10 in capitals, in the tile's ink at 70 % — so a chosen tile's note inverts with
    // its word (`formTileTextSelected` over it) and still reads quieter than the word.
    formTileNote: {
      fontFamily: fonts.mono,
      fontSize: 10,
      lineHeight: 12,
      letterSpacing: 0.8,
      textTransform: 'uppercase',
      textAlign: 'center',
      color: theme.fg,
      opacity: 0.7,
    },
    // **The tile that adds an option rather than being one** (#58: the gear grid's *Add item*),
    // composed over `formTile`: a dashed hairline in `border` and no fill, so it reads as a place for
    // a tile rather than a tile anybody could choose — `formChipAssumed`'s dash, at the tile's own
    // weight. The + and the word are in muted ink (`formTileAddText`, over `formTileText`).
    formTileAdd: {
      backgroundColor: 'transparent',
      borderStyle: 'dashed',
      borderColor: theme.border,
    },
    formTileAddText: {
      color: theme.fgMuted,
    },
    // **The *My gear* section with nothing to tick** (#58): one muted sentence saying what the tiles
    // would be, then *+ Add your gear* as the outlined pill in its 48 dp box — the board's empty state,
    // and the same pill as *+ Other features* above it on the form. The 6 under the box makes the
    // pill's clearance to the next row the tile grid's own (`FIELD_EXTRA_CLEARANCE`).
    formGearEmpty: {
      fontFamily: fonts.sans,
      fontSize: 15,
      lineHeight: 21,
      color: theme.fgMuted,
    },
    formGearAddFirst: { ...outlinePillBox, alignSelf: 'flex-start', marginBottom: FIELD_EXTRA_CLEARANCE - 6 },
    formGearAddFirstPill: outlinePill,
    formGearAddFirstLabel: outlinePillLabel,
    // ...and when the gear could not be read: Settings' read-failure line (`settingsCaptionText`,
    // `captionText`), under the section's label, in place of the tiles or the sentence and pill.
    formGearUnreadable: captionText,
    // **What the *On this dive* set says under its tiles** (#63). The caption is why Night is
    // chosen, while the sunset rule is what chose it — muted mono 11.5, a closed group's hint's
    // treatment, because it is the same kind of aside about what the app filled in.
    formFeaturesCaption: monoAside,
    // The site's other types, opened under the set: the line saying the site does not list them
    // (the cleared tag's muted mono 11), then their tiles.
    formFeaturesOthers: {
      gap: 10,
    },
    formFeaturesNote: { ...rowTag },
    // *+ Other features* (*+ Features* with no site): the outlined pill in its 48 dp box, *+ Add a
    // name*'s as the canvas draws it, on the column's leading edge.
    formFeaturesMore: { ...outlinePillBox, alignSelf: 'flex-start' },
    formFeaturesMorePill: outlinePill,
    formFeaturesMoreLabel: outlinePillLabel,
    // M1h's chip marks had five styles here — a row that held N copies of one symbol, and the
    // visibility bars in three heights and two inks. They went out with the marks (M1i, §10):
    // the bars cost *Visibility low* a glyph that read as punctuation, and the repeated arrows
    // cost *Current* and *Surge* a second line. §9's shelf carries what a replacement has to be,
    // and it will bring its own geometry rather than inherit theirs.
    // The save action's fixed footer (§0.5: "the primary action sits in the bottom
    // third"; brief step 4: never disabled). Sits OUTSIDE `formScroll` above as a
    // sibling, not inside it, so it stays reachable without scrolling to the end of a
    // long form — "one scroll view" (brief) describes the form's OWN fields, not this
    // persistent action bar.
    formFooter: {
      ...pageColumn,
      paddingHorizontal: CONTENT_INSET,
      paddingTop: 12,
      paddingBottom: 24,
      borderTopWidth: 1,
      borderTopColor: theme.border,
      backgroundColor: theme.bg,
    },
    // The footer as the page's last thing, while the keyboard is up (#154, `FormPage`): no hairline,
    // which would cut it off from the page it ends, and no clearance of its own, since the content of
    // every page with a footer ends with one (`FormPage.test.tsx` holds them to it). Composed over
    // `formFooter`.
    formFooterInPage: { borderTopWidth: 0, paddingTop: 20, paddingBottom: 0 },
    // The bar over the iPhone's keys (#154, `KeyboardBar`): on the screen's own ground with the
    // footer's hairline, 48 tall so each control is §0.5's floor by its box.
    keyboardBar: {
      height: 48,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      borderTopWidth: 1,
      borderTopColor: theme.border,
      backgroundColor: theme.bg,
    },
    keyboardBarSteps: { flexDirection: 'row' },
    keyboardBarStep: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
    keyboardBarStepShut: { opacity: 0.35 },
    keyboardBarDone: { height: 48, paddingHorizontal: CONTENT_INSET, justifyContent: 'center' },
    keyboardBarDoneLabel: { fontFamily: fonts['sans-semibold'], fontSize: 16, color: theme.fg },
    // Everything on a form page but what stands at its foot: the bar, the keys and a picker
    // (`FormPage`, #155).
    formPageBody: { flex: 1 },
    // A date's or a time's picker in the keyboard's place on a phone (#155), under the same bar and on
    // the same ground.
    pagePickerPanel: { alignItems: 'center', backgroundColor: theme.bg },
    // The same on a tablet: a window over the page, floating from the field's row (`PickerWindow`). The
    // sheets' ground and radius, as every card that a phone's sheet becomes; no scrim, since the row it
    // changes stays in sight; a shadow, which is what parts it from the form it floats over.
    pagePickerLayer: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
    pagePickerWindow: {
      ...floatingShadow,
      shadowOffset: { width: 0, height: 8 },
      shadowRadius: 24,
      position: 'absolute',
      alignItems: 'center',
      borderRadius: 22,
      paddingBottom: 8,
      backgroundColor: theme.sheet,
    },
    // Before the window has a place, and a wheel put away that has not come to rest (`WHEEL_RESTS_MS`).
    pagePickerUnseen: { opacity: 0 },
    // The same on a phone: the panel just where it stood, only out of the page's flow, since a wheel that
    // is laid out again stops.
    pagePickerResting: { position: 'absolute', right: 0, bottom: 0, left: 0, opacity: 0 },
    // The bar on the window: its hairline is under it, between it and the picker, and the window's own
    // ground shows through.
    pagePickerWindowBar: {
      alignSelf: 'stretch',
      marginBottom: 4,
      borderTopWidth: 0,
      borderBottomWidth: 1,
      borderBottomColor: theme.border,
      backgroundColor: 'transparent',
    },
    // The system's own sizes for its wheel and its calendar (iOS 27), which the window is as wide as, 8
    // on each side. The control says its size only once it has been drawn, and until then it is 0 high:
    // the bar over it stood on the screen's bottom edge for a tenth of a second, behind the leaving
    // keyboard, before it jumped up. A minimum, so that a control iOS draws taller is not cut off.
    pagePickerWheel: { width: 330, minHeight: 216, marginHorizontal: 8 },
    pagePickerCalendar: { width: 330, minHeight: 324, marginHorizontal: 8 },
    // M1d task 6: shown when createDive's own write rejects — §1's "never block a save"
    // cuts both ways, and this is the other one: a diver who thinks a dive logged and
    // later finds it missing is worse off than one told immediately. Sits between
    // formScroll and formFooter, a sibling of both (like reorderNotice is of DivesScreen's
    // SectionList below), so it is visible without scrolling — formFooter itself never
    // scrolls either. Shares noticeBanner/noticeBannerText's shape with reorderNotice and
    // settingsNotice above (this function's own top) rather than a third copy of the same
    // ten properties; not a Pressable, like settingsNotice, since it has no single "this
    // attempt is done" moment to dismiss — the next Save attempt clears it either way.
    formSaveError: noticeBanner,
    formSaveErrorText: noticeBannerText,
    // The blocking-field notice (M1d task 6 fix wave; reshaped in task 7): shown under the
    // one field whose value stopped a save, so a diver who typed a date the schema cannot
    // read is told that, rather than tapping Save and watching nothing happen at all.
    //
    // It used to spread `noticeBanner` — a bordered, `surface`-filled, 12-radius box — and
    // that was the defect, found by using the app: directly beneath the bordered,
    // `surface`-filled input this form drew back then it rendered as *the same object one row
    // down*, so the message read as a second, empty field rather than as a sentence about the
    // field above it. §0.1 rules out solving that with a red, so the lever is shape and
    // weight: no box at all, and text a size smaller than the input's, in muted ink with
    // medium weight. The wrapping View stays for the spacing alone — see FieldNote
    // (DiveFormScreen.tsx).
    //
    // §0.6 states the finished rule: "**A field error is text, not a field.** Muted,
    // trailing, under the row it belongs to." *Trailing* is what `alignItems: 'flex-end'`
    // (and the text's own `textAlign`) adds here — the message lands in the same column as
    // the value it is about, rather than under the label, which names the field and is not
    // what went wrong. `paddingHorizontal` is `CONTENT_INSET`, so it sits in the same
    // column every row on this form does; it draws no hairline, because it is not a row.
    formFieldError: {
      alignItems: 'flex-end',
      paddingHorizontal: CONTENT_INSET,
      paddingTop: 2,
      paddingBottom: 8,
    },
    // The same note inside a card of grouped rows: on the card's inner inset (`FIELD_CARD_INSET`),
    // the column its row's value ends on. Composed over `formFieldError`.
    formFieldErrorGrouped: {
      paddingHorizontal: FIELD_CARD_INSET,
    },
    formFieldErrorText: {
      fontFamily: fonts['sans-medium'],
      fontSize: 12.5,
      color: theme.fgMuted,
      textAlign: 'right',
    },
    // The form's own way out (M1d task 7) — `backControl` at the top of this function, the
    // one definition `detailBack` above also uses, so the two screens' exits cannot drift
    // into two different treatments. `CONTENT_INSET`, which is also what `detailBack` takes:
    // this used to be the one place the two exits deliberately differed, each aligning to its
    // own screen's column, and there is one column now (M1l). It is still what the heading
    // directly beneath it — and every field row below that — is aligned to.
    formBack: {
      ...pageColumn,
      ...backControl,
      paddingHorizontal: CONTENT_INSET,
    },
    formBackLabel: backControlLabel,
    // ------------------------------------------------------------------------------------
    // The certification editor (DESIGN.md §3, §6, M3b) — `CertificationScreen`
    // ------------------------------------------------------------------------------------
    // **Not one new shape**, exactly as the account screen before it:
    // this screen is the form's own grammar — `formBack` out of it, `FormField` and
    // `DateTimeField` rows, `FieldNote` for what it refuses, `action` in a fixed footer — and
    // the four keys below are the same four definitions the account screen takes, each under a
    // name that says which screen it is placed on (`detailBack`/`formBack`'s precedent: the
    // placement is per screen, the type is not).
    certificationHeading: {
      ...screenHeading,
      paddingHorizontal: CONTENT_INSET,
    },
    certificationNotice: noticeBanner,
    certificationNoticeText: noticeBannerText,
    // ------------------------------------------------------------------------------------
    // My gear (#58): the item page, `certificationHeading`'s shape one list over
    // ------------------------------------------------------------------------------------
    gearHeading: {
      ...screenHeading,
      paddingHorizontal: CONTENT_INSET,
    },
    // What the diver's own figures say about the item (*Used on 27 dives*, the *Retired …* line): row
    // metadata, so mono — at 12 on the column, 4 above and 14 below, as the board draws it.
    gearStateLine: {
      ...settingsRowMeta,
      fontSize: 12,
      paddingHorizontal: CONTENT_INSET,
      paddingTop: 4,
      paddingBottom: 14,
    },
    // **Retire, Put back and Delete are pills** (#5; they were rows on the *My gear* board, strip 4):
    // what the action does stands under its pill, at the content inset.
    gearActionNote: {
      ...monoAside,
      paddingHorizontal: CONTENT_INSET,
      paddingBottom: 14,
    },
    gearNotice: noticeBanner,
    gearNoticeText: noticeBannerText,
    // A gear row on Settings: the type's drawing at 28 pt, then the name over its meta line. The drawing
    // wears the ink of the name beside it, so it never reads louder than the word: `fg` on a live item,
    // `fgMuted` on a retired one (`settingsGearIconRetired`), as the board *My gear* draws them (§0.6).
    settingsGearRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      minHeight: 56,
      paddingHorizontal: CONTENT_INSET,
      borderTopWidth: 1,
      borderTopColor: theme.border,
    },
    settingsGearIcon: {
      width: 28,
      height: 28,
      color: theme.fg,
    },
    settingsGearIconRetired: {
      width: 28,
      height: 28,
      color: theme.fgMuted,
    },
    settingsGearText: {
      flex: 1,
      flexShrink: 1,
    },
    // A Settings row that ends in a mark (#5): the text block grows, the mark is the last child and the
    // row centres it on the row as iOS does — not `detailRowMark`, which assumes the detail row's padding.
    settingsMarkedRow: { flexDirection: 'row', alignItems: 'center' },
    // A value and its mark travel together, so the mark's own 10 pt margin is what stands between them.
    settingsValueEnd: { flexDirection: 'row', alignItems: 'center', flexShrink: 1 },
    // **A Settings row that carries a value** (#163): a hub row, *Signed in as*, *Location access*,
    // *Contact us*, *Version*. The label and the value share the line while both fit, and a value that does not
    // fit beside the label moves to a line of its own under it, still at the trailing edge with its
    // mark. That is a narrow row at an ordinary text size; at a large one the whole row is a column
    // (#200, `theme/largeText.ts`), and nothing here wraps.
    // The wrap decides on the natural widths, so the label never shares a line it would have to
    // shrink on; alone on its line it may wrap. The value's text gives way to its mark
    // (`settingsValueText`), so a value wider than the whole row wraps, right-aligned, beside a ↗
    // that stays on the screen; a hub row's value keeps to one line and ends in an ellipsis instead.
    // `alignContent` keeps a one-line row centred in its 48 floor: a wrapping row's lines otherwise
    // stack from the top, which moved *Contact us* up its row at the normal text size.
    settingsValueRow: { flexWrap: 'wrap', alignContent: 'center' },
    settingsValueEndWrap: { marginLeft: 'auto' },
    settingsValueText: { flexShrink: 1, marginLeft: 'auto', textAlign: 'right' },
    settingsGearName: settingsRowInk,
    // A retired item's name: muted, as the spec's fold lists them, the ink its drawing
    // (`settingsGearIconRetired`) and its second line wear, so the whole row steps back.
    settingsGearNameRetired: settingsRowMuted,
    settingsGearMeta: settingsRowMeta,
    // The *Retired · n* fold's label, before its fold mark: muted, so it reads as part of the list it
    // opens rather than as an act like the *+ Add an item* pill above it.
    settingsGearRetiredLabel: settingsRowMuted,
    // ------------------------------------------------------------------------------------
    // Settings (DESIGN.md §3: units, `dives_before`, and the certification list)
    // ------------------------------------------------------------------------------------
    // The screen is a column of §0.6 rows, exactly as the form is — "a field is a row, label
    // leading, value trailing" — so it borrows the form's scroll shape and its row inset
    // rather than inventing a third vocabulary for the same objects. Every row-level style
    // it uses (`formField`, `formFieldRow`, `formFieldLabel`, `formChipRow`, `formChip`) is
    // literally the form's, read through the shared components; only the three keys below
    // are its own, and each is a thing the form has no equivalent of.
    settingsScroll: rowScroll,
    // **`paddingBottom` is deliberately absent**, and composed at the call site from
    // `screenBottomInset(insets.bottom)` — the near-duplicate of `formScrollContent` above,
    // and the half of the old shared pair that genuinely needed the device (§4.1: a
    // deliberate near-duplicate names its siblings). This ScrollView is the only child of
    // this screen's root, so it runs to the bottom of the display and its content scrolls
    // under the tab bar; the form's is a sibling above a footer that already spent the inset.
    // The 40 they shared was right for the form and 43 pt short here, which is a last row
    // under the Liquid Glass — the same defect `screenBottomInset` was written for, in a
    // screen that simply had too few rows to reach the bottom and show it.
    settingsContent: rowScrollContent,
    // The screen's title — `screenHeading` at the top of this function, the form's own, plus
    // the row inset so it lands in the same column as the labels beneath it. The tab bar
    // names this screen too, and the title still earns its place: a tab label is chrome the
    // eye skips, and this is the first line of the page.
    settingsHeading: {
      ...screenHeading,
      paddingHorizontal: CONTENT_INSET,
    },
    // A sentence under a row, explaining what the row does — `dives_before`'s "every dive
    // number moves with this", and the note shown when the stored value cannot be read.
    //
    // `captionBlock`/`captionText` at the top of this function, which carry the whole account
    // of the treatment.
    settingsCaption: captionBlock,
    settingsCaptionText: captionText,
    // The account offer at the top of a guest's Settings (issue #24): the card on the content
    // column. No air of its own under it — the scroll's own gap (20) is the canvas's 18, and the
    // two together left 38 on a phone.
    settingsAccountOffer: {
      paddingHorizontal: CONTENT_INSET,
    },
    // A named group of rows on this screen — a *list* (the certification wallet) rather than a
    // setting, which needs saying what it is.
    //
    // `clusterLabel` (this function's own top), the same treatment §0.6 gives *Conditions*
    // and *Gas & cylinders* on both the form and the detail: "A group header is a cluster
    // label — Plex Mono 10.5, uppercase, +0.14 em, muted." Nothing new is invented for one
    // heading. `paddingBottom` is what keeps it off the first row's own top hairline, which
    // that row draws for itself (`formField`); the row inset puts it in the column the names
    // beneath it land in.
    settingsSectionTitle: {
      ...clusterLabel,
      paddingHorizontal: CONTENT_INSET,
      paddingBottom: 8,
    },
    // A hub row's name (§3's "account & sync" row before #163), which takes full ink for a
    // stated reason, and it is worth naming the difference from a card's name, which is full ink
    // because it is the diver's own data. A hub row is full ink because it is a **destination**
    // — a row that opens another screen rather than holding a value. §0.1 rules out a hue, so ink against the muted label is one lever; since #5 the
    // row's › is the other (§0.6's mark table).
    //
    // One definition, two keys, on `detailBack`/`formBack`'s own precedent: the treatment is
    // shared and cannot drift, while each caller keeps a name that says what it is.
    settingsAccountLabel: settingsRowInk,
    // A card's name (`certificationLabel`, format/display.ts), leading its row — the same ink
    // and for the reason a name is: it is the diver's own data and the thing they
    // scan this list for.
    settingsCertificationName: settingsRowInk,
    // A card's own second line — its number and what its dates say
    // (`formatCertificationSummary`, format/display.ts). One definition shared with other
    // row metadata, under a name that says which list it is on, which is this file's rule
    // for a shared treatment (`detailBack`/`formBack`).
    // It is row metadata for the same reason: a number and two dates are figures, and §0.6
    // sets figures in mono.
    settingsCertificationSummary: settingsRowMeta,
    // The line that stands where a wallet's rows would be. **There is only ONE sentence here**, and that is a decision rather than an
    // omission: the wallet carries its own *+ Add* pill, which says where a card comes from better
    // than a sentence could. What cannot be dropped is the read-failure line, because "couldn't read them" and "you have none" are the distinction
    // `useCertifications`' `error` exists for.
    settingsCertificationEmpty: settingsSectionNote,
    // Where the diver stands on §3's **location access** (M2m), trailing its row.
    //
    // `rowValueSans` — §0.6's "Figures in mono, names in sans", read the way `accountEmail`
    // below reads it: "Allowed" is a word, not a data figure. It is a value the row REPORTS,
    // which is why it takes the value column's full ink rather than the muted label ink: the
    // row's own label is the muted half, exactly as on `Dives before Ponor`.
    settingsLocationStatus: rowValueSans,
    // The same slot before the permission has been read — "Checking…", muted.
    //
    // **A placeholder and an answer must not look alike** (M1f's rule, which this screen
    // already keeps for `dives_before`: a screen with no answer must not state one). Muted is
    // the lever §0.6 leaves for it, and it is the pairing `formFieldPickerText` /
    // `formFieldPickerTextUnset` already draws one screen over for a value that is read rather
    // than typed.
    settingsLocationStatusUnread: rowValueSansMuted,
    // §3's **data export** (M3i), which §8 lists under compliance rather than features: "full
    // data export any time — CSV for spreadsheets, JSON for portability (GDPR Art. 20)". Since #5
    // its two acts are pills (`OutlinePill`), as are *Import dives* and §7.4's two destructive acts,
    // whose words are muted (pick 5 B; §10's M1d, now inside a pill).
    // Settings' Help row (#57): *Contact us* is a row that *does* something — it leaves Ponor for
    // the mail app, and since #5 ends in ↗ — so its label takes `settingsRowInk` like *Account &
    // sync*; the address trailing it is a value the row shows, in `rowValueMono` — §0.6's "figures
    // in mono, names in sans", and an address is neither a name nor a word of the app's.
    settingsHelpLabel: settingsRowInk,
    settingsHelpAddress: rowValueMono,
    // ------------------------------------------------------------------------------------
    // The account screen (DESIGN.md §5's auth bullet and §7.4, M2e) — `AccountScreen`
    // ------------------------------------------------------------------------------------
    // **Still the form's grammar, now in the canvas's grouped layout** (issue #24). §0.6's origin
    // is "a screen that was built to spec and then styled by default into a different language",
    // and a sign-in screen is where that happens by reflex — so the rows are still `FormField`
    // rows, what went wrong is still `FieldNote` under the row it is about, the way out is
    // `formBack` and the primary is `action` in a fixed footer. What changed is the owner's
    // (2026-11-16, "boring", and inputs "hard to distinguish" from buttons): a head that opens
    // like the first-run screen, both rows in one surface card, and every control a button shape
    // — the quiet pill, the outlined button — so nothing that takes typing looks like something
    // to press, and the other way round.
    //
    // **The head every state opens with** (issue #24, the design canvas's screens 19–20): the
    // mark at half strength, a large title, and one line under it. It opens the way the
    // first-run screen does, because the first-run card is now one of the two ways here.
    accountHead: {
      paddingHorizontal: CONTENT_INSET,
      gap: 14,
    },
    // The mark, monochrome and half strength, as on the first-run screen (`emptyStateMark`) and
    // for its reason: on screen a gradient mark would be colour spent on brand (§0.1).
    accountMark: {
      width: 44,
      height: 26,
      resizeMode: 'contain',
      tintColor: theme.fg,
      opacity: 0.5,
    },
    accountTitleBlock: { gap: 6 },
    // **The one screen title larger than every other** — and on purpose (the owner's pick of the
    // canvas's grouped option, 2026-11-16). The account screen had every other title's 20 and
    // the owner found it "boring"; a sign-in screen is a moment, entered from an offer, and the
    // canvas draws it at 28 bold. `screenHeading`'s face and ink otherwise.
    accountTitle: largeTitle,
    accountSub: {
      fontFamily: fonts.sans,
      fontSize: 14,
      lineHeight: 19,
      color: theme.fgMuted,
      maxWidth: 330,
    },
    // Everything under the head — the field card, what it says under it, and the controls that
    // are not the footer's — on the content column.
    accountBody: {
      paddingHorizontal: CONTENT_INSET,
    },
    // **The two rows in one card** (the owner: inputs were "hard to distinguish" from buttons).
    // A `surface` block that is plainly the form; inside it the rows keep the form's grammar —
    // label leading, value trailing — with a hairline between them rather than over them
    // (`FormField`'s `grouped`).
    accountFieldCard: {
      borderRadius: 12,
      backgroundColor: theme.surface,
    },
    accountFieldDivider: {
      height: StyleSheet.hairlineWidth,
      marginLeft: FIELD_CARD_INSET,
      backgroundColor: theme.border,
    },
    // **The card in the form's place on a day whose mails are used up** (#14, strip 4's pick B): the
    // field card's surface and corner with a hairline's grey round it, so it reads as something said
    // and not as a form with its rows missing. Its title and sentence are the canvas's.
    noNewAccounts: {
      gap: 6,
      paddingVertical: 14,
      paddingHorizontal: FIELD_CARD_INSET,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surface,
    },
    noNewAccountsTitle: {
      fontFamily: fonts['sans-semibold'],
      fontSize: 16,
      lineHeight: 20,
      color: theme.fg,
    },
    noNewAccountsText: {
      fontFamily: fonts.sans,
      fontSize: 14,
      lineHeight: 20,
      color: theme.fgMuted,
    },
    // A row that is read, never typed — *Signed in as*, *Sent to* — in the card, at the grouped
    // field's own geometry so the two kinds of row stand on one line.
    accountReadRow: {
      minHeight: 52,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 12,
      paddingHorizontal: FIELD_CARD_INSET,
    },
    accountReadLabel: rowLabel,
    // The signed-in address, trailing its row. `rowValueSans` — §0.6's "Figures in mono,
    // names in sans": an e-mail address is a name, not a data figure, however little it looks
    // like one.
    accountEmail: { ...rowValueSans, flexShrink: 1, textAlign: 'right' },
    // What is said under the card — the confirmation note, *nothing arrives?*, the adoption
    // sentence: `captionText`, Settings' sentence-under-a-row, on the card's own column.
    accountCaption: {
      paddingHorizontal: 4,
      paddingTop: 8,
      gap: 6,
    },
    accountCaptionText: captionText,
    // *Privacy: what we keep, and why* (#15): it reads as one more line of the caption over it, on the
    // caption's text edge and 6 under it, but it is a row — a finger high, filled across the column while
    // held — with the line-size ↗ after its words, on their first line.
    accountPrivacy: {
      minHeight: 48,
      marginTop: 6,
      paddingHorizontal: 4,
      justifyContent: 'center',
    },
    accountPrivacyRow: { flexDirection: 'row' },
    accountPrivacyMark: { height: captionText.lineHeight, justifyContent: 'center' },
    accountPrivacyLabel: { ...captionText, flexShrink: 1 },
    // A link that could not be used, said plainly (§10: "a local save failure is shown to the
    // diver"), and a failed sign-out's words on *Account & data* (#163). `noticeBanner`'s shape,
    // exactly as the other notices take it.
    accountNotice: noticeBanner,
    accountNoticeText: noticeBannerText,
    // The same notice for a failed sign-out on *Account & data* (#163), where it stands inside the
    // account's section, under its caption: the 12 the banner keeps below it, above it too. On the
    // account screen the scroll's own gap gave it that air.
    accountSignOutNotice: { ...noticeBanner, marginTop: 12 },
    // *Forgot password?* — §0.6's quiet control, the bordered pill in tracked uppercase that
    // "reads as a control rather than a label" (`actionPill`), under the card in its 48 dp box. It
    // was a muted label under the password row, and the owner read it as a third row.
    accountForgot: {
      minHeight: 48,
      minWidth: 48,
      alignSelf: 'flex-start',
      justifyContent: 'center',
      marginTop: 4,
    },
    accountForgotPill: actionPill,
    accountForgotLabel: actionPillLabel,
    // The form's footer holds the primary and the outlined mode switch under it; the gap is
    // what keeps two bordered-and-filled boxes from reading as one. Composed over `formFooter`.
    accountFooter: { gap: 10 },
    // *Remove it from this phone* (#115) — the way out of a refused sign-in, under the card the
    // refusal stands in, or inside the notice a mail link's refusal stands in. Outlined like the
    // screen's other second buttons (*Sign out* was one until #163 took it to *Account & data*); it
    // removes something, and the platform's dialog carries the weight.
    accountRemoveKept: {
      ...outlinedAction,
      marginTop: 12,
    },
    // `outlinedAction` above, under a name that does not belong to any one screen: the account
    // screen's second button and the offer card's button are the same object.
    secondaryAction: outlinedAction,
    secondaryActionLabel: outlinedActionLabel,
    // ------------------------------------------------------------------------------------
    // The account offer (issue #24) — `AccountOfferCard`, on the empty logbook and at the top
    // of Settings while nobody is signed in, and `AccountPerks`, which the card and the account
    // screen share
    // ------------------------------------------------------------------------------------
    // A card because it is read as a whole — `surface`, radius 12, the dive detail's *Show on
    // map* card's ground — and it holds its own button, so the offer is one object rather than a
    // sentence with a control somewhere near it.
    accountOfferCard: {
      gap: 12,
      paddingVertical: 14,
      paddingHorizontal: 16,
      borderRadius: 12,
      backgroundColor: theme.surface,
    },
    accountOfferHead: { gap: 3 },
    accountOfferTitle: {
      fontFamily: fonts['sans-semibold'],
      fontSize: 16,
      lineHeight: 20,
      color: theme.fg,
    },
    accountOfferLine: {
      fontFamily: fonts.sans,
      fontSize: 13,
      lineHeight: 18,
      color: theme.fgMuted,
    },
    // The outlined button inside a card — the one definition (`outlinedAction`), its label a size
    // down (15) as the canvas draws it. The canvas draws the box 44 tall; it stays at the
    // definition's 48, because §0.5's floor is met by the box itself here and never by `hitSlop`.
    accountOfferButton: outlinedAction,
    accountOfferButtonLabel: {
      ...outlinedActionLabel,
      fontSize: 15,
    },
    // The three perks as words, in one row. **`flexWrap`**, because Czech runs 20–30 % longer
    // (§0.5): three words that fit in English must be free to take a second line rather than run
    // off the card.
    accountPerkWords: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      columnGap: 16,
      rowGap: 6,
    },
    accountPerkWord: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    accountPerkWordLabel: {
      fontFamily: fonts.sans,
      fontSize: 13.5,
      color: theme.fg,
    },
    // The same three as sentences, one to a line — the account screen's head.
    accountPerkList: { gap: 10 },
    accountPerkSentence: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
    },
    accountPerkSentenceLabel: {
      fontFamily: fonts.sans,
      fontSize: 14.5,
      lineHeight: 19,
      color: theme.fg,
      flexShrink: 1,
    },
    // *or*, between *Log your first dive* and the card: two hairlines and a muted mono word.
    // A rule rather than air, because it says the two are alternatives — log now, or first make
    // the logbook an account's.
    orRule: {
      height: 32,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
    },
    orRuleLine: {
      flex: 1,
      height: StyleSheet.hairlineWidth,
      backgroundColor: theme.border,
    },
    orRuleLabel: {
      fontFamily: fonts.mono,
      fontSize: 11,
      letterSpacing: 1.2,
      textTransform: 'uppercase',
      color: theme.fgMuted,
    },
    // ------------------------------------------------------------------------------------
    // The catalogue's pages and directories (DESIGN.md §5's community model, §6's `dive_sites`
    // and `dive_centers`) — `DiveCenterScreen` (`/center/[id]`) and `DiveCentersScreen`
    // (`/centers`), M3c; `DiveSiteScreen` (`/site/[id]`) and `DiveSitesScreen` (`/sites`), M3f
    // ------------------------------------------------------------------------------------
    // **One shape of their own**: a catalogue row's page is a title, a muted summary line and a
    // column of §0.6 rows over a list of `DiveRow`s — every one of which already has a definition —
    // and a directory is a list of `directoryRow`s (#182) with the search screen's dock under it. The
    // keys below are placements, not types.
    //
    // **Four screens, one set of definitions, four sets of keys** (M3f). The two `catalogue*`
    // consts above the return are where the two real definitions live, and every key here is one
    // of them or of the shared row types; what the per-screen names buy is `detailBack`/`formBack`
    // 's own precedent — the placement is per screen, the type is not — and the ability to move
    // one screen without moving three. A site's page and a centre's page genuinely differ in
    // content (§6 gives one a `website` and the other four facts a dive inherits), and they
    // deliberately do not differ in treatment.
    centerScroll: rowScroll,
    // `paddingBottom` composed at the call site from `screenBottomInset`, exactly as
    // `settingsContent` leaves it: both of these screens are pushed OVER the tab bar, so their
    // scrolls run to the bottom of the display and the last row would otherwise sit under the
    // Liquid Glass. The directory is a list of rows; the centre's page, one scroll since #166, stacks
    // its head, its dives' section and its credit, which stand against each other. Both take the
    // column with no gap.
    centerContent: rowListContent,
    centersContent: rowListContent,
    // The centre's name, and the directory's own title. `screenHeading` plus the row inset —
    // the composition `certificationHeading` and `settingsHeading` all make, and two keys rather than one shared across two screens on
    // `detailBack`/`formBack`'s precedent: the placement is per screen, the type is not.
    centerHeading: {
      ...screenHeading,
      paddingHorizontal: CONTENT_INSET,
    },
    centersHeading: {
      ...screenHeading,
      paddingHorizontal: CONTENT_INSET,
    },
    // The line under a centre's name — `formatSiteSummary`'s "3 dives · deepest 18.2 m ·
    // 18–24 °C", the same sentence the Map tab's site sheet carries about a place.
    //
    // `divesSummary`/`mapSummary`/`mapSheetSummary`'s treatment: a muted mono line of figures
    // hanging under a title, which §0.6 refuses to give a second size or ink to. It carries no
    // trailing cap, unlike the two header lines, because nothing floats over this screen — the
    // cap is a clearance from a capsule, and a screen with no capsule has nothing to clear.
    //
    // **No colour, and the `deepest` in it is why that is a rule**: an aggregate over the dives
    // at a centre is a claim no single band is true of (§0.6's own argument for the Dives
    // header, and §10 has now ruled it three times).
    centerSummary: catalogueSummary,
    // **The summary's 8 below the name when there is no summary** (#161, found on the simulator).
    // A centre the diver has not dived with has no line under its name (`diveSummaryShown`), and
    // a centre's page has no region line to stand in for it, as a site's does; so whatever came
    // next — *Show on map*'s card above all — sat against the name with no air at all.
    centerSummaryGap: { height: catalogueSummaryGap },
    // A named group on either screen — the centre page's *Contact* and *Services*, and the
    // directory's own heading. *Your dives with them* is drawn by `PlaceDivesSection` in
    // `siteSectionTitle`, the same definition (#166). `settingsSectionTitle`'s composition of
    // `clusterLabel`, which is §0.6's one treatment for a group header wherever it appears.
    // **`paddingTop` where `settingsSectionTitle` has none, and it was found by looking.** On
    // Settings a section heading always follows a row, so the row's own hairline and height give
    // it air; here the first heading lands directly under the muted summary line, and at 4 pt
    // apart the two read as one block rather than as a figure and the structure beneath it.
    centerSectionTitle: catalogueSectionTitle,
    centerRow: directoryRow,
    // A centre's name leading its row in the directory: the picker's and the suggestion row's own
    // (`suggestionName`), in full ink because it is what a diver scans the list for.
    centerRowName: suggestionName,
    // The second line under it — `formatCenterRow`'s "Croatia · 3 dives": what the picker says about
    // the same place, in the same face (`nameMeta`).
    centerRowSummary: nameMeta,
    // The sentence that stands where the rows would be: "you have no centres yet", "they could
    // not be read", "nothing matches". `settingsCertificationEmpty`'s own definition, and the reason
    // is that key's: those are different sentences and must never be confused.
    centerEmpty: settingsSectionNote,
    // What the catalogue knows that is not a figure — a country, a website, and since #31 an
    // address, an email, opening hours, services and training agencies. The form's own row
    // is what draws them (`formField`/`formFieldRow`/`formFieldLabel`), so the only key here is
    // the value's face: `rowValueSans`, §0.6's "figures in mono, names in sans", read exactly as
    // `accountEmail` reads it — a web address is a name, however little it looks like one.
    centerFactValue: { ...rowValueSans, ...factValueFill, lineHeight: CENTER_LINK_LINE },
    // A centre's phone number — a figure, so mono (§0.6), where its address and email are names.
    centerFactFigure: { ...rowValueMono, ...factValueFill, lineHeight: CENTER_LINK_LINE },
    // A centre's link row (#5): the value's line height is pinned (20) and the row's vertical padding
    // is what makes 48 of it, so a one-line value sits centred and a wrapping one grows downward with
    // its first line at the same place. The ↗'s box is that first line: 20 tall, held to the top,
    // its left edge taken back 12 out of the row's gap so the mark stands its 10 from the value.
    centerLinkRow: {
      minHeight: 48,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 12,
      paddingVertical: (48 - CENTER_LINK_LINE) / 2,
    },
    centerLinkMark: {
      marginLeft: -12,
      height: CENTER_LINK_LINE,
      alignSelf: 'flex-start',
      justifyContent: 'center',
    },
    // A catalogue fact's label — `formFieldLabel` with its shrink taken away, for the page that
    // can put a long value beside it. `formFieldLabel` lets the label wrap so the form's value
    // keeps its column (§0.5, Czech runs long); a fact row is the other way round — "Služby"
    // against "Vzduch · Nitrox · Půjčovna · Kurzy · Ponory z lodi" wrapped as "Služb / y". The
    // label keeps its own width and the value takes what is left and wraps. Shared by both
    // pages; the dive form and every other screen keep `formFieldLabel` as it was.
    factLabel: {
      ...rowLabel,
      flexShrink: 0,
    },
    // **A field the diver emptied for themselves keeps its row** (#55, the owner's call of 2026-12-09):
    // *(hidden)* stands in the value's place in the value's face in muted ink — `rowValueSansMuted`,
    // §0.6's one lever for a placeholder that is not an answer. Shared by both pages, as `factLabel` is.
    factHiddenValue: { ...rowValueSansMuted, ...factValueFill },
    // The description's, on either page: the paragraph's own face and place, in muted ink.
    descriptionHidden: { ...catalogueDescription, color: theme.fgMuted },
    centerDescription: catalogueDescription,
    // --- the same four keys again, for the sites pair (M3f) --------------------------------
    // Every one of them but `siteContent` is the definition its centres twin above takes, under a
    // name that says which screen it is placed on. What a site's page has that a centre's does not is content:
    // §6 gives it `entry`, `salinity`, `water_body` and its own `max_depth_m`, three of which are
    // §2.1's site defaults, and the note that says which is `siteFactsNote` below.
    siteScroll: rowScroll,
    // A site's page is one scroll of one child, so the column's `gap` never shows on it, where a
    // centre's page stacks its parts against each other (#169, #166) and takes the column without, as
    // both directories do.
    siteContent: rowScrollContent,
    sitesContent: rowListContent,
    siteHeading: {
      ...screenHeading,
      paddingHorizontal: CONTENT_INSET,
    },
    sitesHeading: {
      ...screenHeading,
      paddingHorizontal: CONTENT_INSET,
    },
    siteSummary: catalogueSummary,
    siteSectionTitle: catalogueSectionTitle,
    siteRow: directoryRow,
    siteRowName: suggestionName,
    siteRowSummary: nameMeta,
    siteEmpty: settingsSectionNote,
    siteFactValue: { ...rowValueSans, ...factValueFill },
    siteDescription: catalogueDescription,
    // **Which of *The site*'s rows picking it fills in**, said once under the cluster by naming them
    // (the owner's pick C, issue #31 round 4) rather than in a cluster of their own or a mark on
    // each row: §2.1 fills a dive's entry, salinity and water body from the site when it is picked, and a
    // page that showed those beside a country and a depth with nothing said would give a diver no
    // way to tell the facts that *do something* from the facts that merely describe. A sentence
    // rather than a per-row mark for §0.6's own reason about the carried-over return mark. The
    // canvas draws it as a note about the rows, not a sentence of the page — muted mono at 11.5,
    // the *New dive site* header note's face — 2 under the last row and 10 above what follows.
    siteFactsNote: {
      paddingHorizontal: CONTENT_INSET,
      paddingTop: 2,
      paddingBottom: 10,
    },
    // `nameMeta` is the muted mono 11.5 face; the 16 is the canvas's leading for this note.
    siteFactsNoteText: {
      ...nameMeta,
      lineHeight: 16,
    },
    // ------------------------------------------------------------------------------------
    // The site page's researched detail (#93, board b93) — every colour ink or muted (§0.1)
    // ------------------------------------------------------------------------------------
    // ------------------------------------------------------------------------------------
    // A place's own picture (#267, board b267)
    // ------------------------------------------------------------------------------------
    // The name of a place, like a label in a museum, and the largest letters a page has: 34 on 37. With a picture
    // or without one.
    placeName: {
      fontFamily: fonts['sans-bold'],
      fontSize: 34,
      lineHeight: 37,
      letterSpacing: -1,
      color: theme.fg,
      paddingHorizontal: CONTENT_INSET,
    },
    placeNameUnderPicture: { paddingTop: 13 },
    // What a place is at a glance, in ink: a site's depth is no dive's, so it has no colour (§0.1).
    placeFigures: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      columnGap: 20,
      rowGap: 14,
      paddingTop: 10,
      paddingBottom: 20,
      paddingHorizontal: CONTENT_INSET,
    },
    placeFigure: { flexGrow: 1, minWidth: '24%', gap: 3 },
    placeFigureLabel: clusterLabel,
    placeFigureValue: {
      fontFamily: fonts['mono-medium'],
      fontSize: 21,
      lineHeight: 27,
      color: theme.fg,
    },
    placeFigureUnit: {
      fontFamily: fonts.mono,
      fontSize: 12,
      color: theme.fgMuted,
    },
    picturePress: { minHeight: 48 },
    // The picture's ground is the dark theme's surface in both themes: what is under a picture is never a white box.
    picture: { overflow: 'hidden', backgroundColor: themeFor('dark').surface },
    // The file, standing on the picture's lower edge: how much of its blurred top is seen depends on the phone.
    pictureFile: { position: 'absolute', left: 0, right: 0, bottom: 0 },
    pictureCard: { marginTop: 4, marginHorizontal: CONTENT_INSET, borderRadius: 12, maxHeight: PICTURE_CARD_MOST, justifyContent: 'center' },
    pictureMissing: {
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: 0,
      paddingVertical: 12,
      paddingHorizontal: CONTENT_INSET,
      backgroundColor: themeFor('dark').scrim,
    },
    pictureMissingText: {
      fontFamily: fonts.mono,
      fontSize: 11.5,
      lineHeight: 16,
      color: themeFor('dark').fg,
    },
    pictureCredit: {
      fontFamily: fonts.mono,
      fontSize: 11,
      lineHeight: 15,
      color: theme.fgMuted,
      paddingTop: 9,
      paddingHorizontal: CONTENT_INSET,
    },
    // The page's bar over the picture, and the ground it gets once the picture has gone from under it.
    pictureBar: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 1 },
    // The picture's own blurred top, standing still while the picture goes under the bar: laid out as the picture is,
    // and cut off at the bar's lower edge. Cut here and not on the bar, whose buttons reach that edge: a browser draws
    // the ring of the one in focus round it.
    pictureBarGround: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, overflow: 'hidden', backgroundColor: themeFor('dark').surface },
    pictureBarSolid: { backgroundColor: theme.bg, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.border },
    // *Back* is muted on a page. Over a picture it needs the full ink; the sheet it is read from is the dark one.
    backOverPicture: { color: theme.fg },
    pictureSheetRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 14,
      minHeight: 60,
      paddingVertical: 11,
      paddingHorizontal: 16,
      marginTop: 4,
      borderRadius: 14,
      backgroundColor: theme.sheetItem,
    },
    pictureSheetMark: { marginLeft: -14 },
    pictureSheetNote: {
      fontFamily: fonts.sans,
      fontSize: 14,
      lineHeight: 20,
      color: theme.fgMuted,
      paddingTop: 12,
      paddingBottom: 4,
      paddingHorizontal: 12,
    },
    // **The line under a site's name — `Indonesia · Bali`**: mono 11.5 muted, the summary's face,
    // 5 above and below as the board's head spaces its lines. It opens the Sites directory on the
    // region, so its box is a control: 26 tall, and `SITE_REGION_HIT_SLOP` (below the sheet) lifts
    // it to §0.5's 48 — the spec's "through hit slop", since a 48 tall line would part the head.
    siteRegionLine: {
      paddingHorizontal: CONTENT_INSET,
      paddingVertical: SITE_REGION_PAD,
    },
    // The words and the line-size › after them (#5). `flex-start` keeps this box as wide as what it
    // draws rather than the line's whole width; the press and its held fill are the line's
    // (`siteRegionLine`), so the target does not change with it.
    siteRegionRow: {
      flexDirection: 'row',
      alignItems: 'center',
      alignSelf: 'flex-start',
    },
    siteRegion: {
      ...nameMeta,
      lineHeight: SITE_REGION_LINE,
    },
    // **A mark card** (strip 4's pick A): a `surface` card under the name with a 1.5 ring in ink, the
    // mark's 22 pt glyph, its name (Archivo SemiBold 15) and one sentence (14/20). No colour.
    noticeCard: {
      paddingHorizontal: CONTENT_INSET,
      paddingTop: 2,
      paddingBottom: 12,
    },
    noticeCardBox: {
      flexDirection: 'row',
      gap: 12,
      paddingVertical: 14,
      paddingHorizontal: 16,
      borderRadius: 12,
      borderWidth: 1.5,
      borderColor: theme.fg,
      backgroundColor: theme.surface,
    },
    noticeCardWords: {
      flex: 1,
      gap: 4,
    },
    noticeCardTitle: {
      fontFamily: fonts['sans-semibold'],
      fontSize: 15,
      lineHeight: 20,
      color: theme.fg,
    },
    noticeCardText: {
      fontFamily: fonts.sans,
      fontSize: 14,
      lineHeight: 20,
      color: theme.fg,
    },
    // **A place's state card** (#54, strip 3's pick A): `noticeCard`'s surface without its ink ring —
    // a mark is a warning that outranks the page, a state is a fact about it. Same title and
    // sentence faces; *Share* and the admin's note sit inside it.
    placeStateCard: {
      paddingHorizontal: CONTENT_INSET,
      paddingTop: 2,
      paddingBottom: 14,
    },
    placeStateCardBox: {
      gap: 4,
      paddingVertical: 14,
      paddingHorizontal: 16,
      borderRadius: 12,
      backgroundColor: theme.surface,
    },
    placeStateCardTitle: {
      fontFamily: fonts['sans-semibold'],
      fontSize: 15,
      lineHeight: 20,
      color: theme.fg,
    },
    placeStateCardText: {
      fontFamily: fonts.sans,
      fontSize: 14,
      lineHeight: 20,
      color: theme.fg,
    },
    // *Share with the community*: the one outlined button (`outlinedAction`), 10 under the sentence.
    placeStateCardButton: {
      ...outlinedAction,
      marginTop: 10,
    },
    placeStateCardButtonLabel: outlinedActionLabel,
    // An option that cannot be pressed (#57: *Everyone* for a suspended diver), at the app's quiet 0.35 like `controlWaiting`.
    optionChipQuiet: {
      opacity: 0.35,
    },
    // While there is no position to share with: the opacity `controlWaiting` uses.
    placeStateCardButtonQuiet: {
      opacity: 0.35,
    },
    // What the quiet button waits for, in ink so it outranks the muted captions (`newPlaceNoteInk`).
    placeStateCardWhy: {
      ...captionText,
      color: theme.fg,
      marginTop: 8,
    },
    // The admin's note on a place not added: a hairline, a tracked mono label, the note as written.
    placeStateCardNote: {
      marginTop: 8,
      paddingTop: 10,
      gap: 3,
      borderTopWidth: 1,
      borderTopColor: theme.border,
    },
    placeStateCardNoteLabel: {
      fontFamily: fonts.mono,
      fontSize: 10.5,
      color: theme.fgMuted,
      textTransform: 'uppercase',
      letterSpacing: 1.5,
    },
    // **The one-time *Suggestion sent* line** (#54, strip 5): a hairline block at the top of the place's
    // page, a check in ink and the sentence in mono — a fact about this visit, not a card of the place.
    suggestionSent: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 10,
      marginHorizontal: CONTENT_INSET,
      marginBottom: 12,
      paddingVertical: 12,
      paddingHorizontal: 14,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: theme.border,
    },
    // *was …* under a changed field (#54, strip 5): mono 11 on 14, muted, right-aligned in the column.
    suggestionWas: {
      fontFamily: fonts.mono,
      fontSize: 11,
      lineHeight: 14,
      color: theme.fgMuted,
      textAlign: 'right',
      paddingHorizontal: CONTENT_INSET,
      paddingBottom: 6,
    },
    suggestionSentText: {
      flex: 1,
      fontFamily: fonts.mono,
      fontSize: 11.5,
      lineHeight: 17,
      color: theme.fg,
    },
    // **The line under a field that is the diver's own** (#55, strip 3's pick A): the field's state in
    // muted mono and, at its end, *Public version* in ink with §0.6's chevron, which opens the public
    // value in place, set in from a 1.5 `border` rule, and — for a field that is the diver's and not
    // waiting — *Use the public version*, the outlined button the column's width. No colour (§0.1).
    // The block: the column's inset, 10 under, 8 between the row and what it opens.
    ownVersionLine: {
      paddingHorizontal: CONTENT_INSET,
      paddingBottom: 10,
      gap: 8,
    },
    // The row: 22 tall, the state and the control at its ends — a control by `OWN_VERSION_HIT_SLOP`.
    ownVersionRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 12,
      minHeight: OWN_VERSION_ROW,
    },
    // Mono 11.5 on 16, muted: `monoAside`, the *was …* line's family, wrapping before the control.
    ownVersionState: {
      ...monoAside,
      flexShrink: 1,
    },
    // *Public version*, 6 to its chevron (`disclosureChevron`, the one drawing).
    ownVersionControl: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    ownVersionControlLabel: {
      fontFamily: fonts.mono,
      fontSize: 11.5,
      lineHeight: 16,
      color: theme.fg,
    },
    // Opened: *public {value}*, mono 11.5 on 16 in ink, 12 in from a 1.5 `border` rule.
    ownVersionPublic: {
      fontFamily: fonts.mono,
      fontSize: 11.5,
      lineHeight: 16,
      color: theme.fg,
      paddingLeft: 12,
      borderLeftWidth: 1.5,
      borderLeftColor: theme.border,
    },
    // *Use the public version*: the outlined button's own keys, 8 above (the block's gap), stretched
    // to the column.
    ownVersionUse: outlinedAction,
    ownVersionUseLabel: outlinedActionLabel,
    // **A text's raised source numbers** (strip 2): mono 9.5 muted, after the text's last word. A
    // nested `Text` cannot be offset on iOS, so the numbers ride in an inline `View` inside the
    // paragraph, raised by a transform that moves the drawing and not the line (`sourceRefText`
    // is their face). Not a control: §0.5's floor would part the sentence.
    sourceRef: {
      marginLeft: 2,
      transform: [{ translateY: -5 }],
    },
    sourceRefText: {
      fontFamily: fonts.mono,
      fontSize: 9.5,
      letterSpacing: 0.2,
      color: theme.fgMuted,
    },
    // **The one *Sources 2 · 3* line closing a section of rows** — muted mono 11.5 on a hairline.
    sectionSources: {
      ...nameMeta,
      paddingHorizontal: CONTENT_INSET,
      paddingTop: 8,
      paddingBottom: 4,
      borderTopWidth: 1,
      borderTopColor: theme.border,
    },
    // **A fact row that can carry a line under it** — the board's row: the label and value on one
    // line, and a disputed row's *sources give …* (or *Suitable for*'s own wording) hanging under
    // the value, 2 apart. The padding makes a single line the same 48 `formField` gives The site's
    // rows elsewhere; the hairline on its top edge is every row's (§0.6).
    siteFactRow: {
      minHeight: 48,
      justifyContent: 'center',
      gap: 2,
      paddingVertical: 12,
      paddingHorizontal: CONTENT_INSET,
      borderTopWidth: 1,
      borderTopColor: theme.border,
    },
    siteFactRowLine: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 12,
    },
    // The line under a row — a disputed row's *sources give …*, and the sources' own wording under
    // *Suitable for*, a note about the row rather than a row: `monoAside`, right-aligned under the
    // value, kept 40 off the label's edge so a long sentence wraps under the value.
    variantLine: {
      ...monoAside,
      textAlign: 'right',
      paddingLeft: 40,
    },
    // A disputed tile field (the water body): one muted line under the tiles naming the field.
    tileVariantLine: {
      ...monoAside,
      paddingHorizontal: CONTENT_INSET,
      paddingBottom: 10,
    },
    // **The *Best months* strip** (strip 11's row): the led label, then twelve cells — a localised
    // initial over a 3 pt bar, the chosen months in ink (Plex Mono Medium) on an ink bar, the rest
    // muted on a hairline bar.
    monthStrip: {
      gap: 10,
      paddingTop: 12,
      paddingBottom: 14,
      paddingHorizontal: CONTENT_INSET,
      borderTopWidth: 1,
      borderTopColor: theme.border,
    },
    monthStripCells: {
      flexDirection: 'row',
      gap: 4,
    },
    monthStripCell: {
      flex: 1,
      alignItems: 'center',
      gap: 5,
    },
    monthStripInitial: {
      fontFamily: fonts.mono,
      fontSize: 11,
      color: theme.fgMuted,
    },
    monthStripInitialOn: {
      fontFamily: fonts['mono-medium'],
      color: theme.fg,
    },
    monthStripBar: {
      height: 3,
      alignSelf: 'stretch',
      borderRadius: 2,
      backgroundColor: theme.border,
    },
    monthStripBarOn: {
      backgroundColor: theme.fg,
    },
    // *What to expect* and *Hazards*: one text a row, Archivo 15/21 in ink, on the row hairline.
    siteTextRow: {
      paddingVertical: 12,
      paddingHorizontal: CONTENT_INSET,
      borderTopWidth: 1,
      borderTopColor: theme.border,
    },
    siteTextRowText: {
      fontFamily: fonts.sans,
      fontSize: 15,
      lineHeight: 21,
      color: theme.fg,
    },
    // *History*: one paragraph, Archivo 15/22, under its heading.
    siteHistory: {
      fontFamily: fonts.sans,
      fontSize: 15,
      lineHeight: 22,
      color: theme.fg,
      paddingHorizontal: CONTENT_INSET,
      paddingTop: 2,
      paddingBottom: 8,
    },
    // **The quiet line** (strip 7): where *Conditions* would begin on a place known to have detail
    // this phone has never held and could not fetch — muted mono on a hairline, 6 under the map card.
    quietLine: {
      ...monoAside,
      marginHorizontal: CONTENT_INSET,
      marginTop: 6,
      paddingVertical: 14,
      borderTopWidth: 1,
      borderTopColor: theme.border,
    },
    // **A numbered source** at the page's foot: the number in a 16 column, the title in ink, its
    // publisher and the day it was read in muted mono, and a drawn ↗ when it opens. 56 tall, a
    // control when it has an address (`openWebsite`).
    sourceRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      minHeight: 56,
      paddingVertical: 10,
      paddingHorizontal: CONTENT_INSET,
      borderTopWidth: 1,
      borderTopColor: theme.border,
    },
    sourceRowNumber: {
      width: 16,
      alignSelf: 'flex-start',
      paddingTop: 1,
      fontFamily: fonts.mono,
      fontSize: 12,
      color: theme.fgMuted,
    },
    sourceRowWords: {
      flex: 1,
      gap: 3,
    },
    sourceRowTitle: {
      fontFamily: fonts.sans,
      fontSize: 15,
      lineHeight: 20,
      color: theme.fg,
    },
    sourceRowMeta: {
      fontFamily: fonts.mono,
      fontSize: 11,
      color: theme.fgMuted,
    },
    // **The credit** at the foot of a site's or a centre's page: muted mono 11.5 lines on a
    // hairline — research's, OpenStreetMap's (the licence asks for it), and the phone's copy.
    credit: {
      gap: 6,
      paddingTop: 12,
      paddingBottom: 6,
      paddingHorizontal: CONTENT_INSET,
      borderTopWidth: 1,
      borderTopColor: theme.border,
    },
    creditText: monoAside,
    // **_All 14 dives here_** under the two latest dives (strip 10): a 48 row in ink on the row
    // hairline, ending in › (#5): it opens a page in Ponor.
    allRow: {
      minHeight: 48,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: CONTENT_INSET,
      borderTopWidth: 1,
      borderTopColor: theme.border,
    },
    allRowLabel: settingsRowInk,
    // The page of every dive at a place (`PlaceDivesPage`: `/site/[id]/dives` and, since #166,
    // `/center/[id]/dives`): the title and the name line on the column, then the rows edge to edge,
    // each on its own hairline, with no gap between.
    siteDivesContent: rowListContent,
    siteDivesHead: {
      gap: 6,
      paddingBottom: 12,
    },
    // ------------------------------------------------------------------------------------
    // The Sites directory's region filter and the Regions page (#93, strip 8's pick A)
    // ------------------------------------------------------------------------------------
    // The row under the directory's title and count that holds the one pill, on the column.
    regionFilterRow: {
      flexDirection: 'row',
      paddingHorizontal: CONTENT_INSET,
      paddingBottom: 4,
    },
    // *Region  All ›*: a 36 pill on `surface` (the board's) in §0.5's 48 box, which is the control.
    // The label muted, the value in ink, Archivo 14, and since #5 the line-size › after the value:
    // the pill opens the Regions page (`regionPillMark`).
    regionPillBox: {
      minHeight: 48,
      minWidth: 48,
      justifyContent: 'center',
      alignSelf: 'flex-start',
    },
    regionPill: {
      minHeight: 36,
      borderRadius: 18,
      backgroundColor: theme.surface,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingHorizontal: 14,
    },
    regionPillLabel: {
      fontFamily: fonts.sans,
      fontSize: 14,
      color: theme.fgMuted,
    },
    regionPillValue: {
      fontFamily: fonts.sans,
      fontSize: 14,
      color: theme.fg,
    },
    // The line-size › inside the plain pill (#5): 6 after the words, as in every pill — the pill's
    // own 8 gap taken back, so the mark's 6 is all that stands between them.
    regionPillMark: { marginLeft: -8 },
    // The region and its ›, which go under *Region* together at a large text size (#261).
    regionPillEnd: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    // **Filtered, the pill inverts** — `action` / `actionFg`, the inverted ink of every chosen
    // thing in the app (the canvas's `sel_bg` / `sel_ink`) — and holds the region's name and its own
    // ×. Two controls in one capsule, each with the full 48 target: a 48 row of two pressables, the
    // 36 capsule drawn behind them (`regionPillGround`), so neither target is clipped to the capsule.
    // `flexShrink` here and on the name, so a long name (*Central European Lakes and Quarries*, a
    // narrow phone, a large type size) truncates rather than pushing the × off the screen.
    regionPillInverted: {
      minHeight: 48,
      flexDirection: 'row',
      alignItems: 'center',
      alignSelf: 'flex-start',
      flexShrink: 1,
    },
    regionPillGround: {
      position: 'absolute',
      top: 6,
      bottom: 6,
      left: 0,
      right: 0,
      borderRadius: 18,
      backgroundColor: theme.action,
    },
    // The name: opens the list again, to choose another region. It carries no mark — the ×
    // is all the chosen pill adds. The name gives way to the × first.
    regionPillName: {
      minHeight: 48,
      justifyContent: 'center',
      paddingLeft: 14,
      flexShrink: 1,
    },
    regionPillNameText: {
      fontFamily: fonts['sans-medium'],
      fontSize: 14,
      color: theme.actionFg,
      flexShrink: 1,
    },
    // The ×: the spec's own 48 target, a box rather than slop (`clearFieldControl`'s reason).
    regionPillClear: {
      width: 48,
      height: 48,
      alignItems: 'center',
      justifyContent: 'center',
    },
    regionPillClearInk: {
      color: theme.actionFg,
    },
    // A row of the Regions page: a name and its count on one 48 line, the hairline on its top edge
    // after the first (*All*), as the board draws them.
    regionRow: {
      minHeight: 48,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 12,
      paddingHorizontal: CONTENT_INSET,
    },
    // The Regions page's own heading, back control and its label: the picker's, with a gap under
    // the heading so *All* does not start against it (12, the picker's gap under the same heading).
    regionsHeading: {
      ...screenHeading,
      paddingHorizontal: CONTENT_INSET,
      paddingBottom: 12,
    },
    regionsBack: {
      ...pageColumn,
      ...backControl,
      paddingHorizontal: CONTENT_INSET,
    },
    regionsBackLabel: backControlLabel,
    regionRowRule: {
      borderTopWidth: 1,
      borderTopColor: theme.border,
    },
    regionRowName: {
      flexShrink: 1,
      fontFamily: fonts.sans,
      fontSize: 16,
      color: theme.fg,
    },
    // *All* stands out by weight alone (the board's), never by a hue.
    regionRowNameAll: {
      fontFamily: fonts['sans-medium'],
    },
    // A count: a figure, so mono and tabular, and muted — context, not data about one place.
    regionRowCount: {
      fontFamily: fonts.mono,
      fontSize: 12,
      fontVariant: ['tabular-nums'],
      color: theme.fgMuted,
    },
    // ------------------------------------------------------------------------------------
    // The site and centre picker (issue #19, `PlacePickerScreen`)
    // ------------------------------------------------------------------------------------
    // A pushed page over the dive form: `‹ Cancel`, a title, the *Selected* card, the search and
    // one grouped list (its *Near me* and *Map* pills went with #161). Nearly every piece is a
    // definition this sheet already holds under a name that says where it is placed —
    // `detailBack`/`formBack`'s precedent — and the few new values are the canvas's own (the
    // search field's 12 radius, the row's 64).
    //
    // The way out: `backControl` on the column, exactly as the form's own `‹ Cancel` is.
    pickerBack: {
      ...pageColumn,
      ...backControl,
      paddingHorizontal: CONTENT_INSET,
    },
    pickerBackLabel: backControlLabel,
    // *Choose a site* — `screenHeading` on the column, the composition every screen title makes.
    pickerHeading: {
      ...pageColumn,
      ...screenHeading,
      paddingHorizontal: CONTENT_INSET,
    },
    // **What the field holds, and the way to empty it** (#156; a *Selected:* line until then): a card
    // over the search, or under it where there is little room (`pickerSelectedInList`), so the *Clear*
    // on it cannot be taken for the search's or for a site's among the rows. A hairline and not `surface`, which
    // is the search field's right under it. The search's own column and margins (`pickerSearch`), in a
    // `pageColumn` of its own at the call site. The pill's 48 pt box ends 10 in from the edge.
    pickerSelected: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      minHeight: 64,
      marginHorizontal: CONTENT_INSET,
      marginTop: 12,
      paddingLeft: 14,
      paddingRight: 10,
      paddingVertical: 8,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: theme.border,
    },
    // On a screen with little room it is the list's first thing (`PlacePickerScreen`): the same 12 under
    // the search, of which the list's own padding is 4, and 12 before the first row's hairline.
    pickerSelectedInList: { marginTop: 8, marginBottom: 12 },
    pickerSelectedBody: { flex: 1, gap: 3 },
    // The name as the rows below set one, wrapping and never clipped; under it *Selected · HR*.
    pickerSelectedName: { ...suggestionName },
    pickerSelectedMeta: { ...nameMeta },
    // The search field — the canvas's own object, not the Dives capsule: a `surface` field at the
    // top of the page, 48 tall with a 12 radius and no shadow, because nothing floats here. The
    // margin is the column; the leading padding is the magnifier's air INSIDE the field, and
    // there is no trailing padding because the clear ring's own 48 dp box (`clearFieldControl`)
    // is the trailing edge once the field holds text.
    pickerSearch: {
      height: 48,
      marginHorizontal: CONTENT_INSET,
      marginTop: 12,
      borderRadius: 12,
      backgroundColor: theme.surface,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingLeft: 14,
    },
    // Typed UI text in Archivo, at the size of the names it finds.
    pickerSearchInput: {
      flex: 1,
      alignSelf: 'stretch',
      padding: 0,
      fontFamily: fonts.sans,
      fontSize: 16,
      color: theme.fg,
    },
    // A sentence where rows would be — *Looking for places within 50 km…*, *Nothing within 50 km*,
    // the unreadable catalogue, and the prompt a page with nothing to list opens on — and over the
    // picker's map page, the unreadable catalogue and a refused location (#161).
    // `captionBlock`/`captionText`, the sentence-under-a-block Settings already speaks in.
    pickerNote: {
      ...pageColumn,
      ...captionBlock,
      paddingBottom: 6,
    },
    pickerNoteText: captionText,
    pickerList: rowScroll,
    // `paddingBottom` composed at the call site from `screenBottomInset`: the page is pushed over
    // the tab bar, so the list runs to the bottom of the display.
    pickerListContent: {
      ...pageColumn,
      paddingTop: 4,
    },
    // *DIVED HERE · 2*, *NEAR VRAK TETI*, *OR* — §0.6's one treatment for a group header.
    pickerGroupTitle: {
      ...clusterLabel,
      paddingHorizontal: CONTENT_INSET,
      paddingTop: 16,
      paddingBottom: 8,
    },
    // One place, *Create “…”*, and the row that asks for the position (#161) — `pickerRowShape`.
    pickerRow: pickerRowShape,
    // The list's two short rows that act rather than name a place (#161): *Choose on the map*, its
    // name in ink and the map glyph trailing, and *Show all N* in the meta voice. The same row at
    // 48, §0.5's tap floor: each carries one line, and at 64 they would read as places.
    pickerActionRowShort: {
      ...pickerRowShape,
      minHeight: 48,
    },
    pickerRowBody: {
      flex: 1,
      gap: 3,
    },
    // Archivo Medium 16 in ink, wrapping — the suggestion row's own name (`suggestionName`).
    pickerRowName: suggestionName,
    // `4 dives · last 18 May 2026`, `community · HR` — `nameMeta`, a dive row's metadata treatment.
    pickerRowMeta: nameMeta,
    // The part of that line that is the diver's own, in ink on the muted rest: *3 of your dives* at a
    // site on a centre's page (#196). Ink and not a hue, §0.1.
    pickerRowMetaInk: {
      color: theme.fg,
    },
    // The deepest dive at a place: Plex Mono **in ink and never in a band colour** — it is a
    // deepest-of-a-set, which §0.6 has ruled takes no band (the Dives header and the map's site
    // summary say the same). Ink, because it is the row's one figure and the canvas draws it as
    // data.
    pickerRowFigure: {
      fontFamily: fonts.mono,
      fontSize: 13.5,
      fontVariant: ['tabular-nums'],
      color: theme.fg,
    },
    // A distance on a Near list: `pickerRowFigure`'s face, muted — the canvas draws a distance as
    // context rather than as data about the place.
    pickerRowDistance: {
      fontFamily: fonts.mono,
      fontSize: 13.5,
      fontVariant: ['tabular-nums'],
      color: theme.fgMuted,
    },
    // The tints the page's glyphs take (`SymbolView` takes a colour, not a style): the selected
    // row's check and the search in ink; *Create*'s `+`, *Choose on the map* and the near row muted.
    // Monochrome, §0.1.
    pickerGlyphInk: {
      color: theme.fg,
    },
    pickerGlyphMuted: {
      color: theme.fgMuted,
    },
    // **A place's card over the list** (#161): a tap on a place opens its `MapPickCard` on the page's
    // bottom edge, over the list dimmed in the sheets' own `scrim`. The layer lies over the whole page
    // (the way out, the title and the search with it), so nothing under the card answers a press
    // while it is open; the scrim fills it, and a press there shuts the card as a sheet's does. The
    // card stands in the page's column, as the list does, so in a wide window it is the list's width
    // and not the window's — the map's own card is the map's width for the same reason.
    pickerCardLayer: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
    pickerCardScrim: {
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      backgroundColor: theme.scrim,
    },
    pickerCardColumn: { ...pageColumn, flex: 1 },
    // ------------------------------------------------------------------------------------
    // The *New dive site / New dive centre* page (issue #19, `NewPlaceScreen`)
    // ------------------------------------------------------------------------------------
    // Pushed from the picker's *Create “…”* row, and written in the dive form's grammar: a way out
    // pinned above a scroll of §0.6 rows, and the inverted save in `formFooter` (`FormPage`). Its
    // fields are the form's own (`formField*`, `OptionChips`), the position is the dive detail's place
    // card while there is none and a form row once there is one (#162), and the suggestion rows are the
    // form's. What is the page's own is its header — the canvas's mono lines under the title.
    //
    // The way out: `backControl` on the column, exactly as the picker's `‹ Cancel` is.
    newPlaceBack: {
      ...pageColumn,
      ...backControl,
      paddingHorizontal: CONTENT_INSET,
    },
    newPlaceBackLabel: backControlLabel,
    newPlaceScroll: rowScroll,
    // The title's line is `SCREEN_HEADING_TOP` below the way out, as on every screen; 40 at the end
    // is `formScrollContent`'s run-out above a footer that clears the device edge itself.
    newPlaceContent: {
      ...pageColumn,
      paddingTop: SCREEN_HEADING_TOP,
      paddingBottom: 40,
    },
    // *New dive site* and the lines under it: what is required, and — for a guest — where the row
    // will live. 14 before the first row, the canvas's.
    newPlaceHeader: {
      paddingHorizontal: CONTENT_INSET,
      paddingBottom: 14,
      gap: 4,
    },
    newPlaceHeading: screenHeading,
    // The canvas draws both lines in muted mono, a note about the page rather than a sentence of it.
    newPlaceHeaderNote: {
      fontFamily: fonts.mono,
      fontSize: 11.5,
      lineHeight: 17,
      color: theme.fgMuted,
    },
    // *Set position* (#162): while the page holds no position, one card in the frame the position
    // card has worn since #30, holding one `placeCard` row — the pin, the words, what a press opens
    // and the › — the *Show on map* card's look (`placeCard`), as the spec asks. The *POSITION*
    // heading over it, the second row and the hairline between them went with *Use current
    // position*: the map page is the one way to a position. Clipped, so a held row's `border` fill
    // (#5) keeps the card's corners.
    newPlacePositionCard: { ...detailCardFrame, overflow: 'hidden' },
    newPlacePositionRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      minHeight: 56,
      paddingVertical: 12,
      paddingHorizontal: 16,
    },
    newPlacePositionText: placeCardText,
    newPlacePositionTitle: placeCardTitle,
    newPlacePositionMeta: placeCardMeta,
    // The card's glyph tint (`SymbolView` takes a colour, not a style): ink, monochrome (§0.1).
    newPlaceGlyph: {
      color: theme.fg,
    },
    // *Position* once the page holds one (#162): a plain form row like *Country* under it, its
    // coordinates and the › one group at the row's trailing end, as *Location access*'s status and
    // its ↗ are (`settingsValueEnd`). The 12 is the gap `rowMarkAfterGap` takes back, so the › stands
    // 10 after the figures (#5); shrinking, so the label keeps its line.
    newPlacePositionValue: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      flexShrink: 1,
    },
    // The coordinates in that group: figures, so mono in a row's value slot, as *Country*'s code is.
    // They give way to the › in a narrow row and wrap, right-aligned, at the space between the
    // two figures — as the support address does beside its ↗ (`settingsValueText`) — so the › stays
    // on the screen and neither figure is cut short by an ellipsis.
    newPlacePositionCoords: {
      ...rowValueMono,
      flexShrink: 1,
    },
    // *Country*: the stored ISO code is a figure, so mono; `—` muted while there is no position to
    // derive one from — the row's value slot while it is not yet an answer.
    newPlaceCountry: rowValueMono,
    newPlaceCountryNone: {
      ...rowValueMono,
      color: theme.fgMuted,
    },
    // *· from the address*, trailing a country the address gave: the canvas's value, inheriting the
    // code's ink — it takes no colour of its own.
    newPlaceCountrySource: {
      opacity: 0.6,
    },
    // A failed write, above the button: the sentence-under-a-block the picker's notes speak in.
    newPlaceNote: {
      ...pageColumn,
      ...captionBlock,
      paddingBottom: 6,
    },
    newPlaceNoteText: captionText,
    // The line under *Who sees it* when the account is suspended (#57): sharing is off whatever the
    // chips say, and the same caption in ink outranks the muted ones without a colour of its own.
    // (Save waiting for a choice stopped being said here in #162: the question on Save asks.)
    newPlaceNoteInk: { ...captionText, color: theme.fg },
    // The line under *Who sees it* at the end of the form (#162): on the form's column, 16 in like
    // the chips' label, close under the chips (2 up into their block) and 8 above what follows.
    newPlaceSharingLine: { ...pageColumn, paddingHorizontal: CONTENT_INSET, marginTop: -2, paddingBottom: 8 },
    // Suggest's *nothing to send* line over its button (#162): the footer already gives it the
    // column and the inset, so it adds none, and stands 10 clear of the button.
    newPlaceFooterNote: { paddingBottom: 10 },
    // **The picker's map** (issue #30): it takes the list's place under the pills and runs to the
    // bottom of the display; the hint floats over its top until something is chosen on it.
    pickerMap: {
      ...pageColumn,
      flex: 1,
      marginTop: 4,
    },
    // The row is what is positioned, standing on the column on both sides, so a hint that wraps
    // (the Czech one does on a phone) grows to the column and no further; the pill sizes to its
    // words inside it, centred.
    pickerMapHintRow: {
      position: 'absolute',
      top: 12,
      left: CONTENT_INSET,
      right: CONTENT_INSET,
      alignItems: 'center',
    },
    pickerMapHint: {
      paddingHorizontal: 12,
      paddingVertical: 7,
      borderRadius: 999,
      backgroundColor: theme.surface,
    },
    pickerMapHintText: {
      fontFamily: fonts.mono,
      fontSize: 11,
      color: theme.fgMuted,
      textAlign: 'center',
    },
    // **The placing screen** (#30): the map under the header, and the pin held over its middle —
    // the map moves under it, so the pin's tip is always the camera's centre.
    placePositionMap: {
      ...pageColumn,
      flex: 1,
      marginTop: 8,
    },
    // The map's frame on the placing screen, holding the map and its pin; its bottom is the
    // screen's own inset, given where it is drawn, so it ends above the home indicator. Apple Maps
    // centres its camera on what the indicator leaves clear: under it, the camera's centre stood
    // 17 pt above the frame's middle, where the pin is.
    placePositionFrame: { position: 'absolute', top: 0, left: 0, right: 0 },
    placePositionPin: {
      position: 'absolute',
      left: '50%',
      top: '50%',
      transform: [{ translateX: -MAP_PIN_HEAD / 2 }, { translateY: -MAP_PIN_HEIGHT }],
    },
    // **The card a map pick stands on** (issue #30): a chosen mark's, a dropped pin's, placing's
    // own. The sheet's ground and top corners (§0.2 `sheet`, the Map tab's sheet), the place's name
    // over its list row's line, *Close* in the one treatment for leaving, and the app's one
    // primary button (`action`), dimmed like the create page's unavailable save while it waits.
    mapPickCard: {
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: 0,
      // 16 to the name, as the sheet's own: 3 here and the text column's 13 (below), so *Close*'s
      // 48 dp box can start at the card's top with its label on the name's line.
      paddingTop: 3,
      paddingHorizontal: CONTENT_INSET,
      gap: 14,
      borderTopLeftRadius: 16,
      borderTopRightRadius: 16,
      backgroundColor: theme.sheet,
    },
    mapPickCardHead: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 12,
    },
    mapPickCardText: {
      flex: 1,
      gap: 4,
      paddingTop: 13,
    },
    mapPickCardName: {
      fontFamily: fonts['sans-semibold'],
      fontSize: 18,
      lineHeight: 22,
      color: theme.fg,
    },
    mapPickCardMeta: {
      fontFamily: fonts.mono,
      fontSize: 11.5,
      lineHeight: 16,
      color: theme.fgMuted,
    },
    // What the list's card says about the place (#161): its description and the two rows that open
    // something, in one body with no gap of its own, so the rows sit directly under the description
    // and under each other whatever gap the card keeps between its parts.
    mapPickCardBody: {},
    // The place's description there: the site page's description face. The card's own padding is
    // the column, so none is added here. The 12 dp to the first row is a margin, not padding: the
    // web clamps the lines at the padding box, so padding here would show a piece of a fifth line.
    mapPickCardDescription: { ...omitPaddingHorizontal(catalogueDescription), paddingTop: 0, paddingBottom: 0, marginBottom: 12 },
    // *See its page ›* and *Show on map ›*: the dives section's row that opens a page (`allRow`) on
    // its hairline, standing on the card's column rather than adding a second inset.
    mapPickCardLink: {
      minHeight: 48,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      borderTopWidth: 1,
      borderTopColor: theme.border,
    },
    // *Close*: §0.5's 48 dp target, the back control's face.
    mapPickCardClose: backControl,
    mapPickCardCloseLabel: backControlLabel,
    // *+ Add a name*, under a site's *Other names* rows (issue #31): the outlined pill
    // (`outlinePill`), the picker's *Near me* until #161, as the canvas draws it, on a row of its
    // own on the column.
    newPlaceAddNames: {
      flexDirection: 'row',
      paddingHorizontal: CONTENT_INSET,
      paddingTop: 4,
      paddingBottom: 12,
    },
    newPlaceAddName: outlinePillBox,
    newPlaceAddNamePill: outlinePill,
    newPlaceAddNameLabel: outlinePillLabel,
    // *Use GPS altitude · 12 m*, under the *Altitude* row once a fix carried one (issue #31, round
    // 4): the same quiet pill, at the row's trailing end as the canvas draws it, over the value it
    // would fill. No air above it — it belongs to the row it sits under; 12 below, the canvas's.
    newPlaceAltitudeOffers: {
      flexDirection: 'row',
      justifyContent: 'flex-end',
      paddingHorizontal: CONTENT_INSET,
      paddingBottom: 12,
    },
    newPlaceAltitudeOffer: outlinePillBox,
    newPlaceAltitudeOfferPill: outlinePill,
    newPlaceAltitudeOfferLabel: outlinePillLabel,
    // ------------------------------------------------------------------------------------
    // The tab bar (DESIGN.md §3's note — "Tabs go to the bottom")
    // ------------------------------------------------------------------------------------
    // **One key, and that is the point.** The bar is the platform's own — `NativeTabs`
    // (expo-router/native-tabs) renders a real `UITabBarController` on iOS, so its
    // ground, its hairline, its height and its tap targets are UIKit's and not this sheet's.
    // This file previously carried a `tabBar` fill-plus-hairline and a `tabBarItem` with
    // §0.5's 48 dp floor, and both are gone rather than merely unused: painting a ground
    // would replace the Liquid Glass material the native bar exists to give us, and
    // asserting a minimum height would be this app second-guessing metrics a diver's thumb
    // is already calibrated to.
    //
    // The label stays here, because type is the app's (§0.2 splits the two faces on
    // content, and a tab label is UI chrome — the same category as `actionLabel` and
    // `actionPillLabel`, never a data figure). `fgMuted` is the resting ink; the selected
    // tab's is `tintColor`, a prop rather than a style, because that is the shape the
    // navigator's own options take (navigation/tabs.ts).
    tabBarLabel: {
      ...tabBarLabelType,
      color: theme.fgMuted,
    },
    // ------------------------------------------------------------------------------------
    // The browser's tab bar (`(tabs)/_layout.web.tsx`)
    // ------------------------------------------------------------------------------------
    // **Web draws its own bar, so this sheet has to say what the native one says for itself.**
    // `NativeTabs`' web implementation is a Radix tab list fixed at `top: 24px`, centred
    // (`expo-router/assets/native-tabs.module.css`), which is §3's "tabs go to the bottom"
    // turned upside down and, at a narrow viewport, sits underneath the top-right capsule.
    // The browser gets expo-router's ordinary JS `Tabs` instead — a real bottom bar — and
    // everything UIKit supplies on the device has to be named here.
    //
    // `bg`, not `surface`: this bar is docked to the bottom edge with the list running up to
    // it, so it is the ground continuing rather than an object resting on it (§0.2). The
    // hairline above it is the app's own `border`, drawn on the bar's TOP edge — the same
    // rule §0.6 gives every other separator in the app, and it has to be stated because
    // react-navigation's default would otherwise draw its own theme's hairline, which knows
    // nothing about the scheme (the same class of defect as the `#272727` the native web bar
    // fell back to).
    //
    // The height is react-navigation's, deliberately, exactly as the native bar's is UIKit's:
    // §0.5's 48 dp floor is the navigator's to keep, and a `height` here would be this sheet
    // second-guessing it in one place out of two.
    // `borderColor`, not `borderTopColor`, and that is empirical rather than stylistic: only
    // the top edge has a width, so the two say the same thing here — but react-navigation
    // sets the shorthand `borderColor` from ITS theme, and react-native-web resolves a
    // shorthand against a longhand by generated-CSS order rather than by the order of the
    // style array, so the longhand lost and the hairline came out `rgb(216, 216, 216)` (the
    // navigator's own literal) on BOTH schemes. Seen in the browser with `getComputedStyle`,
    // not deduced. Matching the property the navigator uses is what lets the app's own token
    // win, since `tabBarStyle` is last in that array.
    webTabBar: {
      backgroundColor: theme.bg,
      borderTopWidth: 1,
      borderColor: theme.border,
    },
    // The same tab label, minus the colour — and the omission is the whole reason this is a
    // second key rather than `tabBarLabel` above. The JS navigator composes
    // `[{ color: activeOrInactiveTint }, tabBarLabelStyle]` in that order
    // (`BottomTabItem.js`), so a `color` here would win over `tabBarActiveTintColor` and the
    // selected tab's label would never change ink — silently, since both are valid colours.
    // The face and the size are shared rather than retyped, so the two bars cannot drift on
    // what a tab label looks like.
    webTabBarLabel: {
      ...tabBarLabelType,
    },
  });
}

const sheets = { light: build('light'), dark: build('dark') };

// Built on first need: most divers never see one, and a diver who does keeps one text size. Kept by
// reference, as the two above are.
const largeSheets = new Map<string, Styles>();

/**
 * `textSize` is how many times the ordinary size the diver's text is; a component hands it on through
 * `useStyles`. From `LARGE_TEXT` up it is the sheet of `theme/largeText.ts` (#200, #261), one for each
 * size, since some letters there stop growing.
 */
export function makeStyles(scheme: ColorScheme, textSize = 1): Styles {
  if (textSize < LARGE_TEXT) return sheets[scheme];
  const key = `${scheme} ${textSize}`;
  const held = largeSheets.get(key);
  if (held !== undefined) return held;
  const built = atLargeText(sheets[scheme], textSize);
  largeSheets.set(key, built);
  return built;
}

export type Styles = ReturnType<typeof build>;
