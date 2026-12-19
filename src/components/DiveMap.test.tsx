import { createRef } from 'react';

import { act, render, type RenderResult } from '@testing-library/react-native';
import { Platform, PlatformColor } from 'react-native';

import { type MapRegion } from '../domain/mapSites';
import { type DiveMapHandle, type MapMark, type MapMarkRef } from './DiveMap';
import { CENTERS_GLYPH, DiveMap, MAP_MARK_KINDS, MapKindGlyph, markHalfWidth } from './DiveMap';
import { DOT_Z, MARK_Z, PIN_Z, webZ } from './mapMarks';
import { mockPixels } from '../testing/mapPixels';
import { unexpectedGraphics } from '../testing/unexpectedGraphics';
import { depthScale } from '../theme/tokens';
import { MAP_LABEL_GAP, MAP_PIN_HEAD, MAP_PIN_HEIGHT, makeStyles } from '../theme/styles';
import { themeFor } from '../theme/resolve';

/**
 * **What this suite claims, and — more usefully — what it does not.**
 *
 * `react-native-maps` is a native module on every axis (`requireNativeComponent`, plus codegen
 * calls at module scope), so it is replaced by `__mocks__/react-native-maps.js` here. **A mocked
 * map asserts almost nothing about a map.** It draws no tiles, measures no view, resolves no
 * layout and produces no gesture, so every question a reader might assume a green suite has
 * answered is still open after it. M3c is the proof rather than the warning: M2n shipped this
 * screen with twenty-four mutations all killed, and the simulator then found a mark that could
 * not be pressed at all and marks that were never on their own coordinates.
 *
 * **What is checked below is the app's own side of the boundary** — the props Ponor hands the
 * library, which is code this repo owns and can get wrong:
 *
 *  · one mark per place, at the coordinate the domain computed;
 *  · that each of the three kinds draws its own **shape** (issue #84) — an ink pill with a count,
 *    a hollow dot, a square with a `storefront` — and that the glyph is the filter's own symbol,
 *    through `symbolName`;
 *  · that a mark carries its name once the map is laid out, and that the name is neither pressed
 *    nor read aloud;
 *  · that pressing a mark reports that mark, kind and all;
 *  · that the selected mark grows and is haloed and no other, **including a mark of another kind
 *    carrying the same key**, which is a collision the key space allowed the day the layers became
 *    a filter;
 *  · that the diver's position is drawn only when the caller says the permission is granted;
 *  · that **no paint reaches a `View` from outside the stylesheet**, which is §0.1's guard for
 *    this screen and the reason `unexpectedGraphics` is swept here at all.
 *
 * **What only the simulator can settle**, and what the report for this task therefore had to
 * cover by looking: whether the three marks read as three kinds of thing over Apple's muted
 * cartography in both themes — which M3e claimed on exactly this evidence and the owner then
 * disproved by using the app — whether a mark sits on its coordinate (issue #84 measured three
 * layouts that did not), whether a name lands where `placeLabels` projected it, whether the
 * region actually frames the pins, whether a mark is pressable at all, and whether the map
 * renders.
 *
 * The press below calls the `onPress` prop rather than going through `fireEvent`. That is
 * deliberate rather than a shortcut: on a device the press arrives from `MKMapView` selecting an
 * annotation, so a synthesised touch on a stand-in `View` would be a gesture no real user makes
 * and would prove nothing extra. The claim this carries is exactly "the handler we hand each
 * mark reports that mark", which is the part we wrote.
 */

const REGION = { latitude: 43.5, longitude: 16.4, latitudeDelta: 0.5, longitudeDelta: 0.5 };

const MARKS: MapMark[] = [
  { kind: 'mine', key: 'site:s1', label: 'Blue Hole, 4 dives', name: 'Blue Hole', point: { latitude: 43.5, longitude: 16.4 }, badge: '4' },
  { kind: 'mine', key: 'site:s2', label: 'Shark Point, 1 dive', name: 'Shark Point', point: { latitude: 43.6, longitude: 16.5 }, badge: '1' },
];

const SITE: MapMark = {
  kind: 'community',
  key: 'c1',
  label: 'Vis, dive site',
  name: 'Vis',
  point: { latitude: 43, longitude: 16 },
};

const CENTRE: MapMark = {
  kind: 'centers',
  key: 'c1',
  label: 'Ponorka, dive centre',
  name: 'Ponorka',
  point: { latitude: 43.2, longitude: 16.2 },
};

function draw(over: Partial<Parameters<typeof DiveMap>[0]> = {}) {
  return render(
    <DiveMap
      scheme="light"
      region={REGION}
      onRegionSettled={() => {}}
      marks={MARKS}
      selected={null}
      onSelect={() => {}}
      showsUserLocation={false}
      {...over}
    />,
  );
}

function markers(t: RenderResult) {
  return t.root ? t.root.queryAll((n) => n.props?.coordinate !== undefined) : [];
}

/**
 * The map itself, which is **the rendered subject's own root** — and `queryAll` walks
 * descendants only, so a search that did not include `t.root` would find nothing here and every
 * assertion about the props the library is handed would have to be written some other way.
 * `unexpectedGraphics` records the same hole from the other end (a component whose outermost
 * `View` carried a literal was the one element that guard could never see), which is what makes
 * this worth spelling out rather than quietly working around.
 */
function mapView(t: RenderResult) {
  const nodes = t.root ? [t.root, ...t.root.queryAll(() => true)] : [];
  const node = nodes.find((n) => n.props?.initialRegion !== undefined);
  if (node === undefined) throw new Error('DiveMap rendered no map');
  return node;
}

/**
 * The host node a real `SymbolView` renders down to — `ActionCapsule.test.tsx`'s own finder,
 * copied on that file's stated reasoning rather than by habit: a genuine SF Symbol produces a
 * native `SymbolModule` view and a drawn or imported approximation produces no such node at all.
 * What it CANNOT see is the `name` OBJECT the app handed the library, because `SymbolView.ios`
 * overwrites `name` with `name.ios` first — `symbolName.test.tsx` owns that half and renders this
 * component to get it.
 */
function findSymbols(t: RenderResult) {
  return t.root ? t.root.queryAll((n) => typeof n.type === 'string' && n.type.includes('SymbolModule')) : [];
}

/**
 * **Lay the map out**, which a mocked map never does on its own: the names beside the marks are
 * placed against the map's size (`placeLabels`), and before a layout there is no size and so no
 * name. 400 × 800 is a phone's map; `REGION` frames every fixture mark on it with room to spare.
 */
/** A region framing every fixture mark — `REGION` alone leaves `SITE` and `CENTRE` off the map. */
const FRAMED = { latitude: 43.3, longitude: 16.25, latitudeDelta: 1, longitudeDelta: 1 };

async function layOut(t: RenderResult, size = { width: 400, height: 800 }) {
  await act(async () => {
    (mapView(t).props.onLayout as (e: unknown) => void)({ nativeEvent: { layout: { x: 0, y: 0, ...size } } });
  });
}

/** The names drawn beside a mark — the text of its `mapLabel` pill, if it has one. */
function namesIn(t: RenderResult, styles: ReturnType<typeof makeStyles>) {
  return markers(t).map((m) => {
    const pill = m.queryAll((n) => stylesOf(n).includes(styles.mapLabel))[0];
    return pill === undefined ? null : textIn(pill).join('');
  });
}

function stylesOf(node: { props?: { style?: unknown } }): unknown[] {
  return [node.props?.style].flat(5).filter(Boolean);
}

function textIn(node: { queryAll: (p: (n: { type: unknown; children: unknown[] }) => boolean) => { children: unknown[] }[] }) {
  return node
    .queryAll((n) => n.type === 'Text')
    .flatMap((n) => n.children)
    .filter((c): c is string => typeof c === 'string');
}

it('draws one mark per place, at the coordinate it was given', async () => {
  const t = await draw();
  expect(markers(t)).toHaveLength(2);
  expect(markers(t).map((m) => m.props.coordinate)).toEqual([
    { latitude: 43.5, longitude: 16.4 },
    { latitude: 43.6, longitude: 16.5 },
  ]);
  expect(mapView(t).props.initialRegion).toBe(REGION);
  /**
   * **And each one sits on that coordinate by its middle** (M3c). A map annotation's position
   * otherwise depends on how big its mark is: taking the old transparent 48 dp wrapper off
   * shifted every mark on screen by about half the difference, which is a mark drawn beside the
   * place rather than on it. A mocked map can say nothing about pixels, but it can say the
   * anchor was asked for — and that is the half that would go missing if someone dropped the
   * prop while tidying.
   */
  expect(markers(t).map((m) => m.props.anchor)).toEqual([
    { x: 0.5, y: 0.5 },
    { x: 0.5, y: 0.5 },
  ]);
});

// §3: "badge = count per site". Always the count, including `1` — a bare mark for a single dive
// would make the ABSENCE of a number mean "one", which is a legend (§0.6/§10 have twice ruled
// that a symbol needing one has failed) and which is now the meaning "a community site" carries.
it('badges every mark with its own count, one included', async () => {
  expect(markers(await draw()).map((m) => textIn(m))).toEqual([['4'], ['1']]);
});

/**
 * **The mark vocabulary, as a table over all three kinds at once** (issue #84, the owner's pick D).
 *
 * Three shapes, so the kinds read apart before anything inside them does: the diver's own place
 * is an ink pill carrying its count (`mapCount`), a community site a small hollow dot with a pip
 * (`mapDot`), a dive centre a small square with the shop (`mapSquare`). Each row asserts its own
 * shape AND that the other two are absent, and what it carries inside — because "a site draws no
 * glyph" is worth nothing beside "a centre does".
 *
 * (Until #84 the three were one 26 pt disc told apart by fill and interior, M3k; the owner found
 * the map hard to use and picked this on the design canvas.)
 */
it.each([
  ['a place of the diver’s own', MARKS[0]!, { shape: 'mapCount', text: ['4'], glyphs: 0 }],
  ['a community site', SITE, { shape: 'mapDot', text: [], glyphs: 0 }],
  ['a dive centre', CENTRE, { shape: 'mapSquare', text: [], glyphs: 1 }],
] as const)('draws %s in its own shape and no other kind’s', async (_label, mark, expected) => {
  const styles = makeStyles('light') as unknown as Record<string, unknown>;
  const t = await draw({ marks: [mark] });
  const node = markers(t)[0];
  expect(node).toBeDefined();
  for (const shape of ['mapCount', 'mapDot', 'mapSquare']) {
    expect(node!.queryAll((n) => stylesOf(n).includes(styles[shape]))).toHaveLength(shape === expected.shape ? 1 : 0);
  }
  expect(textIn(node!)).toEqual([...expected.text]);
  expect(findSymbols(t)).toHaveLength(expected.glyphs);
});

/**
 * **The centre's glyph is `CENTERS_GLYPH`, and it goes through `symbolName`.**
 *
 * The sheet of what the map shows draws the same mark (`MapKindGlyph`), so the legend and the
 * marks it switches on are one symbol (§0.6 has twice ruled that a symbol needing a legend has
 * already failed). Asserted against the constant rather than the string `storefront`, so the day
 * the centre glyph is restyled the mark follows it or this fails.
 *
 * `symbolName` matters for a reason `symbolName.ts` records at length: the non-iOS `SymbolView`
 * reads `name.web`, and a raw `PlatformSymbol` has no such key — a mark drawing nothing at all
 * in the browser and on Android.
 */
it('draws a centre in the sheet’s own glyph', async () => {
  const t = await draw({ marks: [CENTRE] });
  expect(findSymbols(t).map((s) => s.props.name)).toEqual([CENTERS_GLYPH.ios]);
});

it('reports the mark that was pressed, kind and all', async () => {
  const onSelect = jest.fn();
  const t = await draw({ marks: [...MARKS, SITE], onSelect });
  const site = markers(t)[2];
  expect(site).toBeDefined();
  (site!.props.onPress as () => void)();
  expect(onSelect).toHaveBeenCalledWith(SITE);
});

/**
 * **A chosen mark grows and is haloed** (issue #84, the owner's pick D): the canvas's selected
 * place is bigger, sits in a soft disc of ink, and — when it is named — has its name inverted.
 * No hue and no inverted fill: `action` is `fg`, so the ink pill has nothing to invert into, and
 * one treatment for every kind is what makes a focused site and a pressed place the same state.
 *
 * Asserted per mark, chosen and not, so a halo on every mark or on none fails alike.
 */
it('grows and haloes the chosen mark of every kind, and only the chosen one', async () => {
  const styles = makeStyles('light');
  const place = MARKS[0]!;
  const all = [place, SITE, { ...CENTRE, key: 'c2' }];
  const grown = [styles.mapCountChosen, styles.mapDotChosen, styles.mapSquareChosen];
  for (const target of all) {
    const t = await draw({ marks: all, selected: { kind: target.kind, key: target.key } });
    const haloed = markers(t).map((m) => m.queryAll((n) => stylesOf(n).includes(styles.mapMarkHalo)).length);
    expect(haloed).toEqual(all.map((mark) => (mark === target ? 1 : 0)));
    const big = markers(t).map((m) => m.queryAll((n) => stylesOf(n).some((st) => grown.includes(st as never))).length);
    expect(big).toEqual(all.map((mark) => (mark === target ? 1 : 0)));
  }
});

/**
 * **A selection names a kind as well as a key, and that is not tidiness** (M3e).
 *
 * The three kinds draw together, and their keys come from two different vocabularies: a place key
 * is `site:<id>` (`catalogueSiteIdentity`), a catalogue mark's key is the row's own id, and
 * `dive_sites` and `dive_centers` are two tables whose ids are drawn from one generator but are not
 * one namespace. Two marks of different kinds carrying one key is therefore reachable — it is the
 * fixture below — and a comparison on the key alone would choose the wrong one and open the wrong
 * sheet.
 */
it('chooses only the mark whose kind AND key were selected', async () => {
  const styles = makeStyles('light');
  const place = MARKS[0]!;
  const centre: MapMark = { ...CENTRE, key: place.key };
  const t = await draw({ marks: [place, centre], selected: { kind: 'centers', key: place.key } });
  expect(centre.key).toBe(place.key);
  const haloed = markers(t).map((m) => m.queryAll((n) => stylesOf(n).includes(styles.mapMarkHalo)).length);
  expect(haloed).toEqual([0, 1]);
});

/**
 * **Choosing a mark changes its size and nothing else about it** — its ink, and its shape, so a
 * chosen site never reads as a centre (§3's one forbidden confusion). Measured by taking the grown
 * style and the halo away: what is left is the unchosen mark exactly.
 */
it.each(['light', 'dark'] as const)('keeps a chosen mark’s ink and shape (%s)', async (scheme) => {
  const styles = makeStyles(scheme);
  for (const mark of [MARKS[0]!, SITE, CENTRE]) {
    const paint = async (selected: MapMarkRef | null) => {
      const node = markers(await draw({ scheme, marks: [mark], selected }))[0];
      return node!.queryAll((n) => stylesOf(n).length > 0).flatMap((n) => stylesOf(n));
    };
    const extra = [styles.mapCountChosen, styles.mapCountLabelChosen, styles.mapDotChosen, styles.mapSquareChosen];
    const plain = await paint(null);
    const chosen = await paint({ kind: mark.kind, key: mark.key });
    expect(plain.length).toBeGreaterThan(0);
    expect(chosen.filter((st) => !extra.includes(st as never)).length).toBe(plain.length + 1);
    expect(chosen).toContain(styles.mapMarkHalo);
  }
});

/** A centre's shop is drawn in ink whether or not the centre is chosen — its square is never
 * inverted — and grows with the square. */
it.each([
  [null, 12],
  [{ kind: 'centers', key: 'c1' } as MapMarkRef, 16],
] as const)('draws a centre’s glyph in ink, chosen or not', async (selected, size) => {
  const theme = themeFor('dark');
  const t = await draw({ scheme: 'dark', marks: [CENTRE], selected });
  expect(findSymbols(t).map((s) => s.props.tintColor)).toEqual([theme.fg]);
  expect(findSymbols(t).map((s) => s.props.size)).toEqual([size]);
});

// ---------------------------------------------------------------------------------------
// Names beside the marks (issue #84)
// ---------------------------------------------------------------------------------------

/**
 * **A mark carries its name once the map has a size to place it against** — and a mocked map has
 * no size until it is laid out, which is also the first frame on a device. The names are placed
 * by `placeLabels` (domain/mapLabels.ts, which owns the rules and their tests); what is pinned
 * here is that the component asks it and draws what it answers.
 */
it('names each mark once the map is laid out, and none before', async () => {
  const styles = makeStyles('light');
  const t = await draw({ region: FRAMED, marks: [MARKS[0]!, SITE, CENTRE] });
  expect(namesIn(t, styles)).toEqual([null, null, null]);
  await layOut(t);
  expect(namesIn(t, styles)).toEqual(['Blue Hole', 'Vis', 'Ponorka']);
});

/** The chosen mark's name is drawn in ink — the one inverted thing on the map. */
it('inverts the chosen mark’s name and no other', async () => {
  const styles = makeStyles('light');
  const t = await draw({ region: FRAMED, marks: [MARKS[0]!, SITE], selected: { kind: 'community', key: SITE.key } });
  await layOut(t);
  const inverted = markers(t).map((m) => m.queryAll((n) => stylesOf(n).includes(styles.mapLabelChosen)).length);
  expect(inverted).toEqual([0, 1]);
});

/**
 * **A name is never what a press lands on, and never what a screen reader reads.** The mark
 * carries its full spoken label (`label`, which names the kind too); the name beside it would be
 * a second, shorter announcement of the same place.
 */
it('keeps the name out of presses and out of the accessibility tree', async () => {
  const styles = makeStyles('light');
  const t = await draw({ region: FRAMED, marks: [SITE] });
  await layOut(t);
  const pill = markers(t)[0]!.queryAll((n) => stylesOf(n).includes(styles.mapLabel))[0];
  expect(pill).toBeDefined();
  expect(pill!.props.pointerEvents).toBe('none');
  expect(pill!.props.accessibilityElementsHidden).toBe(true);
  expect(markers(t)[0]!.props.accessibilityLabel).toBe(SITE.label);
});

/** Too little room — a map narrower than any name — and the mark is drawn bare. */
it('draws a mark bare where its name has no room', async () => {
  const styles = makeStyles('light');
  const t = await draw({ marks: [SITE], region: { ...REGION, latitude: 43, longitude: 16 } });
  await layOut(t, { width: 60, height: 800 });
  expect(namesIn(t, styles)).toEqual([null]);
  expect(markers(t)).toHaveLength(1);
});

// **Apple's muted map** (issue #84, the owner's pick D): the cartography steps back so the marks
// and their names lead. iOS's type; Android keeps the standard map.
it('asks for Apple’s muted map', async () => {
  expect(mapView(await draw()).props.mapType).toBe('mutedStandard');
});

// **The permission rule, from the one side a test can see it.** §3 spends a whole Settings row
// on iOS asking once ever, so this screen must never be what asks; the component takes the
// answer as a prop and the screen reads it without prompting (`MapScreen.test.tsx` owns that
// half). What is pinned here is that the prop is passed through rather than defaulted to `true`
// somewhere along the way — the library's own docs say this prop can raise the system sheet.
it.each([true, false])('shows the diver’s own position only when told it may (%s)', async (granted) => {
  expect(mapView(await draw({ showsUserLocation: granted })).props.showsUserLocation).toBe(granted);
});

// Apple's own points of interest are a second, denser set of marks in a palette that is not
// ours, drawn underneath the marks that are. The prop's name is plural in this library and has
// no singular sibling, so the spelling is part of the assertion.
it('turns off the map’s own points of interest', async () => {
  expect(mapView(await draw()).props.showsPointsOfInterests).toBe(false);
});

// The map takes the scheme the app resolved rather than reading the OS itself, so the two can
// never disagree — left unset the library defaults to `'system'`.
it.each(['light', 'dark'] as const)('hands the map the scheme the app resolved (%s)', async (scheme) => {
  expect(mapView(await draw({ scheme })).props.userInterfaceStyle).toBe(scheme);
});

/**
 * **Which mark wins when two land on one pixel — the defect the simulator found** (M3e).
 *
 * A dive at a catalogue site the diver never paired to it draws a badge and a dot on one
 * coordinate, and the dot went over the badge: the count vanished and the place read as somewhere
 * the diver had never been. §2 of this task's brief is that collision, and this is the half of the
 * answer that survives the case identity cannot absorb.
 *
 * **Asserted as an ORDER rather than as three numbers**, because the rule is "the mark that says
 * the most is on top" and the numbers are an implementation of it. A mocked map has no z-order at
 * all — it draws nothing — so what is carried here is only that the library was asked; that the
 * asking works is what the simulator settled.
 */
it('lifts the mark that says the most above the mark that says the least', async () => {
  const t = await draw({ marks: [MARKS[0]!, SITE, CENTRE] });
  const [place, site, centre] = markers(t).map((m) => Number(m.props.zIndex));
  expect(site).toBeLessThan(centre!);
  expect(centre).toBeLessThan(place!);
});

// ...and **selecting a mark does not move it**, which is a measurement rather than a preference:
// lifting the chosen mark was written, and on the simulator `MKMapView` did not re-sort an
// annotation view it already held (see `MARK_Z`). A prop with no effect is worse than none, so
// this pins the order as a fact about the KIND alone — a lift added back here would be red until
// somebody can show it working.
it('leaves the order alone when a mark is selected', async () => {
  const marks = [MARKS[0]!, SITE];
  const at = async (selected: MapMarkRef | null) =>
    markers(await draw({ marks, selected })).map((m) => Number(m.props.zIndex));
  expect(await at({ kind: 'community', key: SITE.key })).toEqual(await at(null));
});

/**
 * **The phone's dot lies over every mark** (#159; #158 found it under them, lost in a town full of
 * centres). Apple draws it itself, at a layer height of 0, so what the app can do is keep its own marks
 * below that. The simulator settled that iOS then draws it on top, and that a press on it still opens
 * the mark beneath.
 */
it('keeps every mark under the phone’s dot, and the dropped pin over it', async () => {
  const marks = [MARKS[0]!, SITE, CENTRE];
  const t = await draw({ marks, pin: { latitude: 43.2, longitude: 16.2 }, showsUserLocation: true });
  const heights = markers(t).map((m) => Number(m.props.zIndex));
  expect(heights).toHaveLength(4);
  expect(heights.slice(0, 3).every((z) => z < DOT_Z)).toBe(true);
  expect(heights[3]).toBeGreaterThan(DOT_Z);
});

// The browser lays its marks beside MapLibre's own canvas, where a height below 0 is behind the map.
it('in a browser keeps the same order, with the marks as high over the map as ever', () => {
  const marks = [MARK_Z.community, MARK_Z.centers, MARK_Z.mine].map(webZ);
  const order = [...marks, webZ(DOT_Z), webZ(PIN_Z)];
  expect(order).toEqual([...order].sort((a, b) => a - b));
  expect(new Set(order).size).toBe(5);
  // Exactly as high as ever beside MapLibre's own controls, whose credit line lies at 2.
  expect(marks).toEqual([1, 2, 3]);
});

/**
 * **What iOS does not say about a flight** (#159; review of PR #208). While the library flies the map it
 * holds the map's reports back, and on iOS 27 that often takes the one from the flight's own end with it: the
 * map says that it set off and not that it arrived. Sent where it already stands, it does not set off at all,
 * and the report held back is the next one, the diver's own pan. Each was seen on the simulator, and what
 * ends each was measured there: an order with no time to it holds nothing back, and a camera put where it
 * is, a millionth higher, has the map say where it stands without moving its middle.
 */
describe('a flight on iOS', () => {
  const THERE: MapRegion = { latitude: 28.5, longitude: 34.5, latitudeDelta: 0.5, longitudeDelta: 0.5 };
  /** What the map reports for it: the same middle, and a height of its own shape. */
  const LANDED: MapRegion = { ...THERE, latitudeDelta: 0.9 };
  interface Order { region?: MapRegion; duration?: number; nudge?: number }
  const orders = (t: RenderResult) => mapView(t).props.__orders as Order[];
  /** Each order as it was given: a flight's time, 0 for being put there, or a nudge. */
  const given = (t: RenderResult) => orders(t).map((order) => order.duration ?? 'nudge');
  const starts = (t: RenderResult) => act(async () => (mapView(t).props.onRegionChangeStart as () => void)());
  const rests = (t: RenderResult, region: MapRegion) =>
    act(async () => (mapView(t).props.onRegionChangeComplete as (region: MapRegion, details: unknown) => void)(region, {}));
  const pass = (milliseconds: number) => act(async () => jest.advanceTimersByTime(milliseconds));
  const shown = async (handle: { current: DiveMapHandle | null }, over = {}) => {
    const t = await draw({ ref: handle, ...over });
    // As a map opens: it moves to its first region, and says so.
    await starts(t);
    await rests(t, REGION);
    return t;
  };
  const send = (handle: { current: DiveMapHandle | null }, to: MapRegion) => act(async () => handle.current?.moveTo(to));
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('is asked where it landed, once it has had the time to', async () => {
    const handle = createRef<DiveMapHandle>();
    const onRegionSettled = jest.fn();
    const t = await shown(handle, { onRegionSettled });
    await send(handle, THERE);
    await starts(t);
    await pass(500);
    expect(given(t)).toEqual([400]);
    // Read twice, and the same both times.
    await pass(250);
    expect(given(t)).toEqual([400, 'nudge']);
    // A hair higher and nowhere else: the placing page stores the middle.
    const { nudge } = orders(t)[1] as { nudge: number };
    expect(nudge).toBeGreaterThan(0);
    expect(nudge).toBeLessThan(0.00001);
    // Its answer is a report like any other, and asks for nothing more.
    await starts(t);
    await rests(t, LANDED);
    await pass(5000);
    expect(given(t)).toEqual([400, 'nudge']);
    expect(onRegionSettled).toHaveBeenLastCalledWith(LANDED);
  });

  it('is not asked when it has said so itself, or when the diver has taken hold of the map', async () => {
    const handle = createRef<DiveMapHandle>();
    const t = await shown(handle);
    await send(handle, THERE);
    await starts(t);
    await rests(t, LANDED);
    await pass(5000);
    await send(handle, { ...THERE, latitude: 40 });
    await starts(t);
    await starts(t);
    await pass(5000);
    expect(given(t)).toEqual([400, 400]);
  });

  it('is asked after a mark is brought out of its sheet, too', async () => {
    mockPixels.map = { point: ({ latitude }) => ({ x: 100, y: (44 - latitude) * 500 }), coordinate: ({ x, y }) => ({ latitude: 44 - y / 500, longitude: x / 10 }) };
    try {
      const handle = createRef<DiveMapHandle>();
      const t = await shown(handle);
      await act(async () => {
        (mapView(t).props.onLayout as (event: unknown) => void)({ nativeEvent: { layout: { width: 393, height: 600, x: 0, y: 0 } } });
      });
      await act(async () => handle.current?.reveal({ latitude: 42.9, longitude: 16.4 }, { height: 300, left: 0, right: 393 }));
      await starts(t);
      await pass(500);
      await pass(250);
      expect(given(t)).toEqual(['nudge']);
    } finally {
      mockPixels.map = null;
    }
  });

  it('is not made to where the map already stands: it is put there', async () => {
    const handle = createRef<DiveMapHandle>();
    const t = await shown(handle);
    await send(handle, THERE);
    await starts(t);
    await rests(t, LANDED);
    // The phone never finds the diver in quite the same place twice.
    await send(handle, { ...THERE, latitude: 28.5002 });
    await send(handle, THERE);
    await pass(5000);
    expect(given(t)).toEqual([400, 0, 0]);
  });

  it('is not made to where the map opened', async () => {
    const handle = createRef<DiveMapHandle>();
    const t = await shown(handle);
    await send(handle, REGION);
    expect(given(t)).toEqual([0]);
  });

  it('is made once the diver has moved the map, or zoomed it, or is moving it', async () => {
    const handle = createRef<DiveMapHandle>();
    const t = await shown(handle);
    const land = async () => {
      await send(handle, THERE);
      await starts(t);
      await rests(t, LANDED);
    };
    await land();
    await starts(t);
    await rests(t, { ...LANDED, latitude: 28.7 });
    await land();
    await starts(t);
    await rests(t, { ...LANDED, latitudeDelta: 0.1, longitudeDelta: 0.06 });
    await land();
    await starts(t);
    await send(handle, THERE);
    expect(given(t)).toEqual([400, 400, 400, 400]);
  });

  it('is made again when the last one was stopped short of there', async () => {
    const handle = createRef<DiveMapHandle>();
    const t = await shown(handle);
    await send(handle, THERE);
    await starts(t);
    await rests(t, { ...LANDED, latitude: 30 });
    await send(handle, THERE);
    expect(given(t)).toEqual([400, 400]);
  });

  it('is made to somewhere else, and to the same place closer in', async () => {
    const handle = createRef<DiveMapHandle>();
    const t = await shown(handle);
    await send(handle, THERE);
    await starts(t);
    await rests(t, LANDED);
    await send(handle, { ...THERE, latitude: 28.6 });
    await starts(t);
    await rests(t, { ...LANDED, latitude: 28.6 });
    await send(handle, { ...THERE, latitude: 28.6, latitudeDelta: 0.02, longitudeDelta: 0.02 });
    expect(given(t)).toEqual([400, 400, 400]);
  });

  // The second line, for a map that stood there without the app knowing it.
  it('that never sets off is given up for being put there, which lets the reports through, and asked', async () => {
    const handle = createRef<DiveMapHandle>();
    const t = await draw({ ref: handle });
    await send(handle, THERE);
    await pass(249);
    expect(given(t)).toEqual([400]);
    await pass(1);
    expect(orders(t).slice(0, 2)).toEqual([{ region: THERE, duration: 400 }, { region: THERE, duration: 0 }]);
    await pass(250);
    expect(given(t)).toEqual([400, 0, 'nudge']);
  });

  it('is forgotten when the map is sent elsewhere first, or goes', async () => {
    const handle = createRef<DiveMapHandle>();
    const t = await draw({ ref: handle });
    await send(handle, THERE);
    await send(handle, { ...THERE, latitude: 40 });
    await pass(5000);
    expect(orders(t).filter((order) => order.duration === 0).map((order) => order.region?.latitude)).toEqual([40]);
    await send(handle, THERE);
    await t.unmount();
    expect(() => jest.advanceTimersByTime(5000)).not.toThrow();
  });

  it('is all there is to it on Android', async () => {
    const os = jest.replaceProperty(Platform, 'OS', 'android');
    const handle = createRef<DiveMapHandle>();
    const t = await shown(handle);
    await send(handle, REGION);
    await starts(t);
    await pass(5000);
    expect(given(t)).toEqual([400]);
    os.restore();
  });
});

/**
 * **The dot is the system's blue on every map** (#159). iOS tints it with whatever the map inherits, and
 * on the Map tab that was the native tab bar's ink: one more monochrome mark among the marks.
 */
it('names the system’s blue for the dot, on iOS alone', async () => {
  expect(mapView(await draw({ showsUserLocation: true })).props.tintColor).toEqual(PlatformColor('systemBlue'));
  const os = jest.replaceProperty(Platform, 'OS', 'android');
  expect(mapView(await draw({ showsUserLocation: true })).props.tintColor).toBeUndefined();
  os.restore();
});

/**
 * **Two marks of different kinds carrying one key are two children, not one** (M3e).
 *
 * The keys come from two vocabularies that were never one namespace — a place key, and a row id
 * from `dive_sites` or from `dive_centers` — so a site and a centre sharing a key is reachable,
 * and the annotation's React key is composed of the kind and the key for exactly that.
 *
 * **Measured, and the check had to be written a second way to be able to fail.** Dropping the
 * kind from that key left every other assertion in this file green: React renders both children
 * anyway and merely warns, so counting markers proves nothing. What it really costs is
 * reconciliation — two children React believes are one, on a list whose contents change every
 * time the diver touches a filter — and the warning is the only observable trace of it, so the
 * warning is what this asserts.
 */
it('gives two marks of different kinds two identities, however they are keyed', async () => {
  // Watched, not replaced: every other message still reaches the suite-wide console check (#61).
  const warn = jest.spyOn(console, 'error');
  try {
    expect(SITE.key).toBe(CENTRE.key);
    const t = await draw({ marks: [SITE, CENTRE] });
    expect(markers(t)).toHaveLength(2);
    expect(warn.mock.calls.map((call) => String(call[0])).join(' ')).not.toContain('same key');
  } finally {
    warn.mockRestore();
  }
});

// The kinds are one list, and the sheet of what the map shows is derived from it — so a fourth
// kind appears there on its own.
it('names its three kinds once', () => {
  expect([...MAP_MARK_KINDS]).toEqual(['mine', 'community', 'centers']);
});

/**
 * **§0.1's guard for this screen, and the reason it is worth sweeping a map at all.**
 *
 * `unexpectedGraphics` reports any `View` painted with something `makeStyles(scheme)` did not
 * hand out — with one exemption for paint that IS a depth colour, added for the first-run
 * legend. That exemption is exactly what makes this sweep meaningful here rather than
 * ceremonial: a pin taking its dive's band colour would be admitted by the guard as legitimate
 * depth paint, so the sweep alone cannot say the marks are monochrome. The second expectation
 * below is what does — no style on this tree is any of the twelve palette values, and since M3e
 * that has to hold for the centre's glyph too, whose ink is a prop rather than a style and would
 * therefore have sailed past a check that only read `style`.
 *
 * Swept in both schemes, because a light-scheme sweep against a dark render reports everything
 * and a dark-scheme mistake would hide behind a light-scheme pass.
 */
it.each(['light', 'dark'] as const)('paints the marks from the sheet, and never from the depth scale (%s)', async (scheme) => {
  const t = await draw({
    scheme,
    region: FRAMED,
    marks: [...MARKS, SITE, CENTRE],
    selected: { kind: 'mine', key: 'site:s1' },
    showsUserLocation: true,
  });
  // Laid out, so the names are on the tree and swept too.
  await layOut(t);
  expect(namesIn(t, makeStyles(scheme)).filter((n) => n !== null).length).toBeGreaterThan(0);
  expect(unexpectedGraphics(t, scheme)).toEqual([]);

  const palette: readonly string[] = [...depthScale.light, ...depthScale.dark];
  const coloured = (t.root ? t.root.queryAll(() => true) : []).filter((n) =>
    stylesOf(n).some((entry) =>
      Object.values(entry as Record<string, unknown>).some(
        (value) => typeof value === 'string' && palette.includes(value),
      ),
    ),
  );
  expect(coloured).toEqual([]);
  const tinted = findSymbols(t).filter((n) => palette.includes(String(n.props.tintColor)));
  expect(tinted).toEqual([]);
  // ...and there really was a glyph on this tree to have been mis-tinted, or the line above is
  // a sweep over nothing.
  expect(findSymbols(t)).toHaveLength(1);
});

// ---------------------------------------------------------------------------------------
// The camera (M3l) — what opens the map, what moves it afterwards, and what it reports back
// ---------------------------------------------------------------------------------------

/**
 * **Where the map is now**, which under Jest is the one thing `__mocks__/react-native-maps.js`
 * models rather than passes through: `initialRegion` until something moves it, then whatever the
 * app commanded through `animateToRegion` or the map reported through `onRegionChangeComplete`.
 *
 * **One accessor, deliberately.** The mutation pass on this screen found a subject covered three
 * times by checks that each read a different representation of it, all green while the defect was
 * live — so every claim below about the camera is read from here, and *"the refit function was
 * called"* is not one of them.
 */
function cameraOf(t: RenderResult) {
  return mapView(t).props.__camera as MapRegion;
}

const ELSEWHERE: MapRegion = { latitude: 43.06, longitude: 16.18, latitudeDelta: 0.6, longitudeDelta: 0.6 };

/**
 * **The fact the M3l defect was made of, pinned so it cannot be forgotten again.** `initialRegion`
 * is read once: recomputing `region` on a later render does NOT move the camera, which is why a
 * filter switched on after mount needed a channel of its own. If this ever starts moving the map,
 * the refit is being done twice and by two mechanisms.
 */
it('opens on the region it was given, and a later region does not move it', async () => {
  const t = await draw();
  expect(cameraOf(t)).toBe(REGION);
  await act(async () => {
    t.rerender(
      <DiveMap
        scheme="light"
        region={ELSEWHERE}
        onRegionSettled={() => {}}
        marks={MARKS}
        selected={null}
        onSelect={() => {}}
        showsUserLocation={false}
      />,
    );
  });
  expect(cameraOf(t)).toBe(REGION);
});

// The one channel that does move it. The claim is about the region the map ends up showing, not
// about a call having happened.
it('flies the camera to the region it is told to move to', async () => {
  const handle = createRef<DiveMapHandle>();
  const t = await render(
    <DiveMap
      ref={handle}
      scheme="light"
      region={REGION}
      onRegionSettled={() => {}}
      marks={MARKS}
      selected={null}
      onSelect={() => {}}
      showsUserLocation={false}
    />,
  );
  expect(cameraOf(t)).toBe(REGION);
  await act(async () => {
    handle.current?.moveTo(ELSEWHERE);
  });
  expect(cameraOf(t)).toBe(ELSEWHERE);
});

/**
 * **Where the map opened, reported without waiting for the platform to volunteer it.** The screen
 * decides a refit against where the camera IS, and the map is rebuilt whenever the last mark goes
 * away — so a caller left holding the region of a map that no longer exists would judge the next
 * switch against a rectangle from somewhere else entirely.
 *
 * **And exactly once, which is a claim about a camera rather than about a call count.** The
 * handler is passed as a fresh closure on every render here, on purpose: that is what a caller
 * writing an inline arrow does, and under it a mount report with no guard of its own fires again
 * on every render — stamping the region the map OPENED on over one the diver has since panned to.
 * So the assertion is where the map says it is after all of that, and the answer must be where
 * the diver left it.
 */
it('reports the region it opened on, and never re-reports it over a camera that has moved', async () => {
  const settled = jest.fn();
  const report = (region: MapRegion) => settled(region);
  const t = await render(
    <DiveMap
      scheme="light"
      region={REGION}
      onRegionSettled={(region) => report(region)}
      marks={MARKS}
      selected={null}
      onSelect={() => {}}
      showsUserLocation={false}
    />,
  );
  expect(settled.mock.calls).toEqual([[REGION]]);

  await act(async () => {
    (mapView(t).props.onRegionChangeComplete as (region: MapRegion, details: unknown) => void)(ELSEWHERE, {});
  });
  await act(async () => {
    t.rerender(
      <DiveMap
        scheme="light"
        region={REGION}
        onRegionSettled={(region) => report(region)}
        marks={[...MARKS, SITE]}
        selected={null}
        onSelect={() => {}}
        showsUserLocation={false}
      />,
    );
  });
  expect(settled.mock.calls.at(-1)).toEqual([ELSEWHERE]);
});

/**
 * **Where the camera came to rest, handed back** — the half the refit rule cannot work without,
 * since after a pan the only thing that knows what is in view is the map.
 *
 * `onRegionChangeComplete` specifically: the mock only reports through the prop the app actually
 * wired, so a `DiveMap` that listened on `onRegionChange` instead leaves this spy untouched. And
 * `onRegionChange` is asserted absent, because it fires continuously through a gesture — a state
 * update per frame of every drag, for an answer read only when a switch is pressed.
 */
it('reports where the camera settled, once per gesture rather than once per frame', async () => {
  const settled = jest.fn();
  const t = await draw({ onRegionSettled: settled });
  expect(mapView(t).props.onRegionChange).toBeUndefined();
  await act(async () => {
    (mapView(t).props.onRegionChangeComplete as (region: MapRegion, details: unknown) => void)(ELSEWHERE, {});
  });
  expect(settled).toHaveBeenLastCalledWith(ELSEWHERE);
  expect(cameraOf(t)).toBe(ELSEWHERE);
});

// ---------------------------------------------------------------------------------------
// Issue #30 — a press on the water, a dropped pin, a centre you have dived with
// ---------------------------------------------------------------------------------------

const WATER = { latitude: 43.1, longitude: 16.2 };

it('hands a press on the water to onPressMap as a point', async () => {
  const onPressMap = jest.fn();
  const t = await draw({ onPressMap });
  await act(async () => {
    (mapView(t).props.onPress as (e: unknown) => void)({ nativeEvent: { coordinate: WATER } });
  });
  expect(onPressMap).toHaveBeenCalledWith(WATER);
});

/**
 * **A press on a mark's name picks the mark** (#30, final review). On iOS only the mark's 22 pt box
 * answers as a marker (§0.5), so a press on its name reaches the map — and in a picker a press on
 * the map drops a pin for a new place, beside the place the diver meant.
 */
it('picks the mark, not the water, when a press lands on its name', async () => {
  const onSelect = jest.fn();
  const onPressMap = jest.fn();
  // 400 pt across 0.04° of longitude: a point is 0.0001°, and the name is drawn to the right.
  const at = { latitude: 43, longitude: 16, latitudeDelta: 0.04, longitudeDelta: 0.04 };
  const t = await draw({ marks: [SITE], region: at, onSelect, onPressMap });
  await layOut(t);
  expect(namesIn(t, makeStyles('light'))).toEqual(['Vis']);
  const onName = { latitude: 43, longitude: 16 + (markHalfWidth(SITE, false) + MAP_LABEL_GAP + 10) * 0.0001 };
  await act(async () => {
    (mapView(t).props.onPress as (e: unknown) => void)({ nativeEvent: { coordinate: onName } });
  });
  expect(onSelect).toHaveBeenCalledWith(SITE);
  expect(onPressMap).not.toHaveBeenCalled();
  // 150 pt away is the water again.
  const water = { latitude: 43, longitude: 16.015 };
  await act(async () => {
    (mapView(t).props.onPress as (e: unknown) => void)({ nativeEvent: { coordinate: water } });
  });
  expect(onPressMap).toHaveBeenCalledWith(water);
});

/**
 * **The Map tab's names are pressable too** (#30): it takes no presses on the water, but a press on
 * a mark's name reaches the map all the same, and the diver meant the place.
 */
it('picks the mark for a press on its name where the map takes no other presses', async () => {
  const onSelect = jest.fn();
  const at = { latitude: 43, longitude: 16, latitudeDelta: 0.04, longitudeDelta: 0.04 };
  const t = await draw({ marks: [SITE], region: at, onSelect });
  await layOut(t);
  const onName = { latitude: 43, longitude: 16 + (markHalfWidth(SITE, false) + MAP_LABEL_GAP + 10) * 0.0001 };
  const press = mapView(t).props.onPress as ((e: unknown) => void) | undefined;
  expect(press).toBeDefined();
  await act(async () => {
    press?.({ nativeEvent: { coordinate: onName } });
  });
  expect(onSelect).toHaveBeenCalledWith(SITE);
  // The open water is still nothing here.
  onSelect.mockClear();
  await act(async () => {
    press?.({ nativeEvent: { coordinate: { latitude: 43, longitude: 16.015 } } });
  });
  expect(onSelect).not.toHaveBeenCalled();
});

/**
 * **A press on a mark is not a press on the water** (#30's review focus): on iOS the library hands
 * a mark's press to the map's `onPress` as well, marked `action: 'marker-press'`, and a pin
 * dropped under every chosen mark would offer to create a place on top of the one just chosen.
 */
it('does not hand a marker press to onPressMap', async () => {
  const onPressMap = jest.fn();
  const t = await draw({ onPressMap });
  await act(async () => {
    (mapView(t).props.onPress as (e: unknown) => void)({ nativeEvent: { coordinate: WATER, action: 'marker-press' } });
  });
  expect(onPressMap).not.toHaveBeenCalled();
});

it('draws the dropped pin with its tip on the point, above every mark', async () => {
  const styles = makeStyles('light');
  const t = await draw({ pin: WATER });
  const pins = markers(t).filter((m) => m.queryAll((n) => stylesOf(n).includes(styles.mapDroppedPin)).length > 0);
  expect(pins).toHaveLength(1);
  expect(pins[0]?.props.coordinate).toEqual(WATER);
  const marks = markers(t).filter((m) => m !== pins[0]);
  for (const mark of marks) expect(pins[0]?.props.zIndex).toBeGreaterThan(mark.props.zIndex as number);
  // The card says what the pin is; the pin itself is neither pressed nor read out.
  expect(pins[0]?.props.onPress).toBeUndefined();
  expect(pins[0]?.props.accessibilityElementsHidden).toBe(true);
});

/**
 * **The pin hangs from a real 22 pt box, in a square centred on its point** (#30, found on the
 * simulator): the library sizes an Apple Maps marker from its first subview, and React Native
 * flattens a view that only lays out — the pin's 22 pt box was flattened away, the library measured
 * the pin itself, and its point drew 6 pt up and left of the tapped spot. Kept as a real view, the
 * box is what is measured, as under every mark, and the point lands within half a point.
 */
it('hangs the pin from a real 22 pt box, in a square frame whose centre is the tip', async () => {
  const styles = makeStyles('light');
  const t = await draw({ pin: WATER });
  // The pin's own box: the one holding the pin's frame (every mark's box is a real view too).
  const box = t.root?.queryAll(
    (n) =>
      typeof n.type === 'string' &&
      stylesOf(n).includes(styles.mapPin) &&
      n.queryAll((c) => stylesOf(c).includes(styles.mapDroppedPinFrame)).length > 0,
  );
  expect(box?.map((b) => b.props.collapsable)).toEqual([false]);
  const frame = t.root?.queryAll((n) => stylesOf(n).includes(styles.mapDroppedPinFrame))[0];
  expect(frame?.props.collapsable).toBe(false);
  const sheet = styles as unknown as Record<string, Record<string, number>>;
  expect(sheet.mapDroppedPinFrame?.width).toBe(sheet.mapDroppedPinFrame?.height);
  expect(sheet.mapDroppedPinFrame?.height).toBeCloseTo(2 * (sheet.mapDroppedPin?.height ?? 0), 5);
});

/**
 * **Every mark hangs from a real 22 pt box as well, chosen or not** (#30, measured on the
 * simulator): flattened, the box left the library measuring whichever view painted first, and
 * once a mark had been chosen it drew 3 pt up and left of its point — then and after it was let
 * go — while its first draw was on it. Kept as a real view, the box is what is measured in every
 * state, as under the pin.
 */
it('keeps every mark’s 22 pt box a real view, chosen or not', async () => {
  const styles = makeStyles('light');
  // The centre chosen, the site not: one of each state.
  const t = await draw({ marks: [CENTRE, SITE], selected: { kind: 'centers', key: CENTRE.key } });
  expect(t.root?.queryAll((n) => stylesOf(n).includes(styles.mapMarkHalo))).not.toHaveLength(0);
  const boxes = t.root?.queryAll((n) => typeof n.type === 'string' && stylesOf(n).includes(styles.mapPin)) ?? [];
  expect(boxes.map((box) => box.props.collapsable)).toEqual([false, false]);
});

/**
 * **A press on the dropped pin is the pin, not the water** (review of PR #88): the pin is drawn
 * above its point, outside the 22 pt box iOS answers to, so a press on its head reaches the map —
 * and taken for the water, it moved the pin some 30 pt north of the spot the diver had chosen.
 */
it('leaves the pin where it is when its head is pressed', async () => {
  const onPressMap = jest.fn();
  // 400 pt across 0.04° of longitude; at 43° a point of latitude is cos(43°) as many degrees.
  const at = { latitude: 43, longitude: 16, latitudeDelta: 0.04, longitudeDelta: 0.04 };
  const t = await draw({ marks: [], region: at, pin: { latitude: 43, longitude: 16 }, onPressMap });
  await layOut(t);
  const perPoint = 0.0001 * Math.cos((43 * Math.PI) / 180);
  const head = { latitude: 43 + (MAP_PIN_HEIGHT - MAP_PIN_HEAD / 2) * perPoint, longitude: 16 };
  await act(async () => {
    (mapView(t).props.onPress as (e: unknown) => void)({ nativeEvent: { coordinate: head } });
  });
  expect(onPressMap).not.toHaveBeenCalled();
  // Beside it, the water is the water.
  const water = { latitude: 43, longitude: 16.006 };
  await act(async () => {
    (mapView(t).props.onPress as (e: unknown) => void)({ nativeEvent: { coordinate: water } });
  });
  expect(onPressMap).toHaveBeenCalledWith(water);
});

it('draws no pin when there is none', async () => {
  const t = await draw({ pin: null });
  expect(markers(t)).toHaveLength(MARKS.length);
});

it('fills the square of a centre you have dived with', async () => {
  const styles = makeStyles('light');
  const filled = await draw({ marks: [{ ...CENTRE, dived: true }], region: FRAMED });
  expect(filled.root?.queryAll((n) => stylesOf(n).includes(styles.mapSquareDived)) ?? []).not.toHaveLength(0);
  const plain = await draw({ marks: [CENTRE], region: FRAMED });
  expect(plain.root?.queryAll((n) => stylesOf(n).includes(styles.mapSquareDived)) ?? []).toHaveLength(0);
});

/**
 * **Your sites’ icon in the filter is the map's own pill with Ponor's mark in it** (#158, the owner's
 * pick 5 A). #84 drew the pill with a figure, a 3, and the owner read it as a count that matched
 * nothing. The mark is the Dives tab's own picture, so it says *your dives* and no number.
 */
it.each([false, true])('draws your sites’ filter icon as the pill with the mark in it (on: %s)', async (on) => {
  const styles = makeStyles('light');
  const t = await render(<MapKindGlyph kind="mine" on={on} scheme="light" />);
  // The pill is the icon's own root, and `queryAll` walks only what is under a node.
  const all = t.root === null ? [] : [t.root, ...t.root.queryAll(() => true)];
  const pill = all.filter((n) => typeof n.type === 'string' && stylesOf(n).includes(styles.mapCount));
  expect(pill).toHaveLength(1);
  expect(textIn(pill[0] as NonNullable<typeof t.root>)).toEqual([]);
  const mark = pill[0]?.queryAll((n) => n.type === 'Image') ?? [];
  expect(mark).toHaveLength(1);
  expect(stylesOf(mark[0] as NonNullable<typeof t.root>)).toContain(styles.mapKindMark);
  expect(stylesOf(pill[0] as NonNullable<typeof t.root>).includes(styles.mapKindMineOn)).toBe(on);
  expect(stylesOf(mark[0] as NonNullable<typeof t.root>).includes(styles.mapKindMarkOn)).toBe(on);
});

// ---------------------------------------------------------------------------------------
// Issue #113 — only the marks near where the camera is are drawn
// ---------------------------------------------------------------------------------------

/** A community site far north of `REGION` — Lake Constance, hundreds of maps away. */
const FAR: MapMark = {
  kind: 'community',
  key: 'far',
  label: 'Überlingen, dive site',
  name: 'Überlingen',
  point: { latitude: 47.7, longitude: 9.2 },
};

const FAR_AWAY: MapRegion = { latitude: 47.7, longitude: 9.2, latitudeDelta: 0.5, longitudeDelta: 0.5 };

const coordinates = (t: RenderResult) => markers(t).map((m) => m.props.coordinate as unknown);

/**
 * **A mark far from the camera is not drawn at all** — the whole of issue #113: every mark is a
 * native view and the map's set of them is handed over again at each settle, so a catalogue's
 * worth of marks cost the same zoomed into one bay as at the whole world. Which marks are near
 * enough is `inDrawnArea`'s rule (domain/mapDrawn.ts, which owns its tests); this pins that the
 * map asks it.
 */
it('draws the marks near the camera and not one far from it', async () => {
  const t = await draw({ marks: [MARKS[0]!, FAR] });
  expect(coordinates(t)).toEqual([MARKS[0]!.point]);
});

it('draws the chosen mark wherever it is', async () => {
  const t = await draw({ marks: [MARKS[0]!, FAR], selected: { kind: 'community', key: FAR.key } });
  expect(coordinates(t)).toEqual([MARKS[0]!.point, FAR.point]);
});

it('draws the marks near where the camera settles', async () => {
  const t = await draw({ marks: [MARKS[0]!, FAR] });
  await act(async () => {
    (mapView(t).props.onRegionChangeComplete as (region: MapRegion, details: unknown) => void)(FAR_AWAY, {});
  });
  expect(coordinates(t)).toEqual([FAR.point]);
});

it('draws the marks near where the camera is told to fly, before it lands', async () => {
  const handle = createRef<DiveMapHandle>();
  const t = await render(
    <DiveMap
      ref={handle}
      scheme="light"
      region={REGION}
      onRegionSettled={() => {}}
      marks={[MARKS[0]!, FAR]}
      selected={null}
      onSelect={() => {}}
      showsUserLocation={false}
    />,
  );
  await act(async () => {
    handle.current?.moveTo(FAR_AWAY);
  });
  expect(coordinates(t)).toEqual([FAR.point]);
});

/**
 * **Zoomed out, a community mark that would cover another by more than half waits for a closer
 * zoom** (#113, the owner's pick B). Which marks wait, and until when, is `appearSteps`' rule
 * (domain/mapDrawn.ts, which owns its tests); this pins that the map asks it, in the owner's order
 * — the diver's own places, then sites, then centres.
 */
const ZOOMED_OUT: MapRegion = { latitude: 43, longitude: 16, latitudeDelta: 8, longitudeDelta: 8 };
const ZOOMED_IN: MapRegion = { latitude: 43, longitude: 16, latitudeDelta: 0.01, longitudeDelta: 0.01 };
const beside = (m: MapMark, key: string, dLongitude = 0.001): MapMark =>
  ({ ...m, key, point: { latitude: 43, longitude: 16 + dLongitude } }) as MapMark;
const SITE_HERE: MapMark = { ...SITE, point: { latitude: 43, longitude: 16 } };

it('draws one of two crowded community marks zoomed out, and both closer in', async () => {
  const t = await draw({ region: ZOOMED_OUT, marks: [SITE_HERE, beside(SITE, 'c2')] });
  expect(markers(t)).toHaveLength(1);
  await act(async () => {
    (mapView(t).props.onRegionChangeComplete as (region: MapRegion, details: unknown) => void)(ZOOMED_IN, {});
  });
  expect(markers(t)).toHaveLength(2);
});

it('gives a site the room before a centre', async () => {
  const t = await draw({ region: ZOOMED_OUT, marks: [beside(CENTRE, 'shop'), SITE_HERE] });
  expect(markers(t).map((m) => m.props.accessibilityLabel as unknown)).toEqual([SITE.label]);
});

/**
 * **Centres wait for a closer zoom while the sites are on** (#158, the owner's pick 1 B): zoomed out
 * the map says where to dive, and a shop is the next question. The step is the thinning's own
 * (`CENTRES_FROM_STEP`), so a wide window and a phone hold them back at the same density.
 */
const settle = (t: RenderResult, region: MapRegion) =>
  act(async () => {
    (mapView(t).props.onRegionChangeComplete as (region: MapRegion, details: unknown) => void)(region, {});
  });
const COUNTRY: MapRegion = { latitude: 43, longitude: 16, latitudeDelta: 12, longitudeDelta: 12 };
const COAST: MapRegion = { latitude: 44.5, longitude: 18, latitudeDelta: 1, longitudeDelta: 1 };
/** Far enough from the site that only the wait can keep it off the map, never the crowding. */
const SHOP: MapMark = { ...CENTRE, point: { latitude: 44.5, longitude: 18 } };

it('holds the centres back zoomed out, and draws them closer in', async () => {
  const t = await draw({ region: COUNTRY, marks: [SITE_HERE, SHOP], centresWait: true });
  expect(markers(t).map((m) => m.props.accessibilityLabel as unknown)).toEqual([SITE.label]);
  await settle(t, COAST);
  expect(markers(t).map((m) => m.props.accessibilityLabel as unknown)).toEqual([CENTRE.label]);
});

it('draws the centres at every zoom on a map that does not hold them back', async () => {
  const t = await draw({ region: COUNTRY, marks: [SHOP] });
  expect(markers(t)).toHaveLength(1);
});

it('draws a chosen centre at any zoom', async () => {
  const t = await draw({ region: COUNTRY, marks: [SITE_HERE, SHOP], centresWait: true, selected: { kind: 'centers', key: SHOP.key } });
  expect(markers(t)).toHaveLength(2);
});

/**
 * **A pressed mark comes out from under its sheet** (#158): how far is `riseFor`'s (domain/mapFocus.ts);
 * this pins that the phone's map is asked where the mark is and where its own middle is, in its own
 * pixels, and goes up by just that much. Read off a region instead, both were wrong on a map zoomed out
 * to a continent (review of PR #187), because neither platform's region holds the latitude of the middle.
 */
describe('a mark under its sheet', () => {
  const SIZE = { width: 400, height: 700 };
  const SHEET = { height: 300, left: 0, right: 400 };
  /** A thousand points to a degree, about a middle that stands 40 above the view's: Apple Maps centres
   * on what the safe area leaves (#30). */
  const MIDDLE = { x: 200, y: 310 };
  const point = (c: { latitude: number; longitude: number }, camera: MapRegion) => ({
    x: MIDDLE.x + (c.longitude - camera.longitude) * 1000,
    y: MIDDLE.y - (c.latitude - camera.latitude) * 1000,
  });
  const standing = async () => {
    const handle = createRef<DiveMapHandle>();
    const t = await render(
      <DiveMap ref={handle} scheme="light" region={REGION} onRegionSettled={() => {}} marks={MARKS} selected={null} onSelect={() => {}} showsUserLocation={false} />,
    );
    await act(async () => {
      (mapView(t).props.onLayout as (event: unknown) => void)({ nativeEvent: { layout: SIZE } });
    });
    return { handle, t };
  };
  const at = (x: number, y: number) => ({ latitude: REGION.latitude - (y - MIDDLE.y) / 1000, longitude: REGION.longitude + (x - MIDDLE.x) / 1000 });
  beforeEach(() => {
    mockPixels.map = { point, coordinate: (p: { x: number; y: number }, camera: MapRegion) => ({ latitude: camera.latitude - (p.y - MIDDLE.y) / 1000, longitude: camera.longitude + (p.x - MIDDLE.x) / 1000 }) };
  });
  afterEach(() => {
    mockPixels.map = null;
  });

  it('goes straight up until it stands 44 clear', async () => {
    const { handle, t } = await standing();
    await settle(t, REGION);
    const low = at(250, 600);
    await act(async () => handle.current?.reveal(low, SHEET));
    expect(point(low, cameraOf(t)).y).toBeCloseTo(700 - 300 - 44, 6);
    expect(cameraOf(t).longitude).toBeCloseTo(REGION.longitude, 9);
  });

  // Apple's camera is a height in metres, and a map at one height is drawn larger nearer a pole.
  it('keeps its zoom, though the camera came to another latitude', async () => {
    const { handle, t } = await standing();
    await settle(t, REGION);
    await act(async () => handle.current?.reveal(at(250, 600), SHEET));
    const cosine = (degrees: number) => Math.cos((degrees * Math.PI) / 180);
    const { altitude, latitude } = cameraOf(t) as MapRegion & { altitude: number };
    expect(altitude).toBeCloseTo((1000 * cosine(latitude)) / cosine(REGION.latitude), 6);
  });

  it('stays for a mark that is clear, for one that is off the map, and before the map has said where it is', async () => {
    const { handle, t } = await standing();
    await act(async () => handle.current?.reveal(at(250, 600), SHEET));
    expect(cameraOf(t)).toBe(REGION);
    await settle(t, REGION);
    await act(async () => handle.current?.reveal(at(250, 300), SHEET));
    await act(async () => handle.current?.reveal(at(250, 3000), SHEET));
    expect(cameraOf(t)).toBe(REGION);
  });

  it('stays, and says nothing, on a map that has no answer', async () => {
    const { handle, t } = await standing();
    await settle(t, REGION);
    mockPixels.map = null;
    await act(async () => handle.current?.reveal(at(250, 600), SHEET));
    expect(cameraOf(t)).toBe(REGION);
  });
});

it('draws your own places at every zoom, however crowded', async () => {
  const mine = (key: string, d: number) => ({ ...MARKS[0]!, key, point: { latitude: 43, longitude: 16 + d } }) as MapMark;
  const t = await draw({ region: ZOOMED_OUT, marks: [SITE_HERE, mine('site:a', 0.0005), mine('site:b', 0.001)] });
  expect(markers(t).map((m) => m.props.accessibilityLabel as unknown)).toEqual([MARKS[0]!.label, MARKS[0]!.label]);
});

it('draws the chosen mark however crowded', async () => {
  const crowded = beside(SITE, 'c2');
  const t = await draw({ region: ZOOMED_OUT, marks: [SITE_HERE, crowded], selected: { kind: 'community', key: 'c2' } });
  expect(markers(t)).toHaveLength(2);
});

/**
 * **A region Android reports across 180° is put right before anything measures it** (review of PR
 * #124): react-native-maps' Android event gives the width as the north-east corner's longitude
 * less the south-west corner's, negative across the antimeridian, and the marks near the camera
 * would all have been judged out of it.
 */
it('draws the marks near a camera Android reports across 180°, and hands on the region put right', async () => {
  const settled = jest.fn();
  const taveuni: MapMark = { ...SITE, key: 'taveuni', point: { latitude: -16.8, longitude: 179.95 } };
  const t = await draw({ marks: [taveuni], onRegionSettled: settled });
  const reported: MapRegion = { latitude: -16.8, longitude: 180, latitudeDelta: 4, longitudeDelta: -356 };
  await act(async () => {
    (mapView(t).props.onRegionChangeComplete as (region: MapRegion, details: unknown) => void)(reported, {});
  });
  expect(coordinates(t)).toEqual([taveuni.point]);
  expect(settled).toHaveBeenLastCalledWith({ ...reported, longitudeDelta: 4 });
});

/**
 * **A place still in review draws hollow and dashed** (#56): the admin area's map shows a
 * neighbouring place that is not published yet. The flag is the admin's alone, so it changes the
 * look and nothing else — the Map tab's filter is still the three kinds.
 */
it.each([
  ['a community site', { ...SITE, inReview: true }, 'mapDot', 'mapDotInReview'],
  ['a dive centre', { ...CENTRE, inReview: true }, 'mapSquare', 'mapSquareInReview'],
] as const)('draws %s in review hollow and dashed', async (_label, mark, base, review) => {
  const styles = makeStyles('light') as unknown as Record<string, Record<string, unknown>>;
  // The edge keeps the base shape's own `fg` width and colour; the flag only dashes it and hollows the fill.
  expect(styles[review]).toMatchObject({ borderStyle: 'dashed', backgroundColor: themeFor('light').bg });
  expect(styles[base]?.borderColor).toBe(themeFor('light').fg);
  const hit = async (m: MapMark) => (await draw({ marks: [m], region: FRAMED })).root?.queryAll((n) => stylesOf(n).includes(styles[review])) ?? [];
  expect(await hit(mark)).not.toHaveLength(0);
  expect(await hit(mark.kind === 'community' ? SITE : CENTRE)).toHaveLength(0);
  const t = await draw({ marks: [mark], region: FRAMED });
  expect(t.root?.queryAll((n) => stylesOf(n).includes(styles[base])) ?? []).not.toHaveLength(0);
});
