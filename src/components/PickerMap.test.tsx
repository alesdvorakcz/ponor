import { createRef, type Ref } from 'react';

import { act, fireEvent, render, type RenderResult } from '@testing-library/react-native';
import { useIsFocused } from 'expo-router';
import { BackHandler, Platform } from 'react-native';

import { type MapRegion } from '../domain/mapSites';
import { zoomTowards } from '../domain/pickerMap';
import { type PickerMapPlace, type PickerRow } from '../domain/placePicker';
import { formatCoordinates } from '../format/display';
import { makeStyles } from '../theme/styles';
import { PickerMap, type PickerMapHandle } from './PickerMap';

jest.mock('expo-router', () => ({
  // The map's page on screen; a test that pushes a page over it says when it is not.
  useIsFocused: jest.fn(() => true),
}));

const styles = makeStyles('light');
const WATER = { latitude: 43.09847, longitude: 16.24955 };
const OTHER_WATER = { latitude: 43.1, longitude: 16.26 };
const VIS: PickerMapPlace = {
  row: { id: 'vis', name: 'Vis', country: 'HR', provenance: 'community', dived: null, distanceKm: null, selected: false, alsoCalled: null, mark: null, description: null, point: null },
  group: 'other',
  point: { latitude: 43.06, longitude: 16.18 },
};
const CLOSE = zoomTowards(WATER);
const FAR = { latitude: 43, longitude: 16, latitudeDelta: 3, longitudeDelta: 3 };
/** Close enough to place a pin (`PLACING_MAX_DELTA`) and wide enough to hold Vis's mark too — at
 * `CLOSE` Vis is too far off the map to be drawn at all (#113). */
const BOTH = { latitude: 43.08, longitude: 16.215, latitudeDelta: 0.05, longitudeDelta: 0.05 };

type Node = NonNullable<RenderResult['root']>;
const allNodes = (t: RenderResult): Node[] => (t.root ? [t.root, ...t.root.queryAll(() => true)] : []);
const stylesOf = (n: Node) => [n.props?.style].flat(Infinity);
const mapView = (t: RenderResult) => allNodes(t).find((n) => n.props?.initialRegion !== undefined) as Node;
const pins = (t: RenderResult) =>
  allNodes(t).filter((n) => n.props?.coordinate !== undefined && n.queryAll((c) => stylesOf(c).includes(styles.mapDroppedPin)).length > 0);
const textIn = (t: RenderResult) =>
  allNodes(t)
    .filter((n) => n.type === 'Text')
    .flatMap((n) => n.children)
    .filter((c): c is string => typeof c === 'string');

function picker(
  region = CLOSE,
  onCreateAt = jest.fn(),
  {
    initialChosen,
    onPage = jest.fn(),
    places = [VIS],
    showsUserLocation = false,
    onCamera = () => {},
    onMoveStart = () => {},
    onTouched = () => {},
    ref,
  }: {
    initialChosen?: string | null;
    onPage?: (row: PickerRow) => void;
    places?: PickerMapPlace[];
    showsUserLocation?: boolean;
    onCamera?: (region: MapRegion) => void;
    onMoveStart?: () => void;
    onTouched?: () => void;
    ref?: Ref<PickerMapHandle>;
  } = {},
) {
  return (
    <PickerMap
      ref={ref}
      kind="site"
      scheme="light"
      places={places}
      region={region}
      initialChosen={initialChosen}
      wording={{ siteName: '', nearRadiusKm: 50, system: 'metric' }}
      onUse={() => {}}
      onPage={onPage}
      onCreateAt={onCreateAt}
      bottomInset={34}
      showsUserLocation={showsUserLocation}
      onCamera={onCamera}
      onMoveStart={onMoveStart}
      onTouched={onTouched}
    />
  );
}

function draw(region = CLOSE, onCreateAt = jest.fn()) {
  return render(picker(region, onCreateAt));
}

async function tapWater(t: RenderResult, point: { latitude: number; longitude: number }) {
  await act(async () => {
    (mapView(t).props.onPress as (e: unknown) => void)({ nativeEvent: { coordinate: point } });
  });
}

it('drops a pin where the water is tapped and offers to create a place there', async () => {
  const onCreateAt = jest.fn();
  const t = await draw(CLOSE, onCreateAt);
  await tapWater(t, WATER);
  expect(pins(t).map((p) => p.props.coordinate)).toEqual([WATER]);
  expect(textIn(t)).toEqual(expect.arrayContaining(['A new site here', formatCoordinates(WATER.latitude, WATER.longitude) as string]));
  await act(async () => {
    fireEvent.press(t.getByRole('button', { name: 'Create a site here' }));
  });
  expect(onCreateAt).toHaveBeenCalledWith(WATER);
});

/** #30's review focus: a pin dropped on a map showing a whole country would be kilometres off. */
it('flies in instead of pinning while zoomed out', async () => {
  const t = await draw(FAR);
  await tapWater(t, WATER);
  expect(pins(t)).toHaveLength(0);
  expect(mapView(t).props.__camera).toEqual(zoomTowards(WATER));
  // Flown in, the next tap pins.
  await tapWater(t, WATER);
  expect(pins(t)).toHaveLength(1);
});

it('moves the pin on a second tap and drops the chosen mark', async () => {
  const t = await draw(BOTH);
  const vis = allNodes(t).find((n) => n.props?.accessibilityLabel === 'Vis, dive site') as Node;
  await act(async () => {
    (vis.props.onPress as () => void)();
  });
  expect(textIn(t)).toContain('Use this site');
  await tapWater(t, WATER);
  await tapWater(t, OTHER_WATER);
  expect(pins(t).map((p) => p.props.coordinate)).toEqual([OTHER_WATER]);
  expect(textIn(t)).not.toContain('Use this site');
  expect(textIn(t)).toContain('Create a site here');
});

it('puts a pin away when a mark is chosen instead', async () => {
  const t = await draw(BOTH);
  await tapWater(t, WATER);
  const vis = allNodes(t).find((n) => n.props?.accessibilityLabel === 'Vis, dive site') as Node;
  await act(async () => {
    (vis.props.onPress as () => void)();
  });
  expect(pins(t)).toHaveLength(0);
  expect(textIn(t)).toContain('Use this site');
});

// A hint that wraps — the Czech one does on a phone — grows to the screen's column and no further
// (#30): its pill sits inside the row that stands on the column.
it('keeps the hint inside the screen’s column, however long its words', async () => {
  const t = await draw();
  expect(styles.pickerMapHintRow).toBeDefined();
  const rows = allNodes(t).filter((n) => typeof n.type === 'string' && stylesOf(n).includes(styles.pickerMapHintRow));
  expect(rows).toHaveLength(1);
  expect(rows[0]?.queryAll((c) => typeof c.type === 'string' && stylesOf(c).includes(styles.pickerMapHint))).toHaveLength(1);
});

// **The map page opens on a place the list's card asked to see** (#161): *Show on map ›* hands its id
// over, and the map opens with that place's card up — the camera clear of the card, by the rule a
// chosen mark follows (`CARD_REACH`): at `BOTH`, Vis stands nine tenths of the way down, under the
// card, so the map opens with it a quarter of the way down instead.
it('opens with initialChosen’s card open', async () => {
  const t = await render(picker(BOTH, jest.fn(), { initialChosen: 'vis' }));
  expect(textIn(t)).toEqual(expect.arrayContaining(['Vis', 'Use this site']));
  expect(textIn(t)).not.toContain('tap a mark to pick it · tap the water for a new one');
  expect(mapView(t).props.initialRegion).toEqual({ ...BOTH, latitude: expect.closeTo(VIS.point.latitude - BOTH.latitudeDelta / 4, 9) });
  // The mark is grown and haloed as chosen, as a tap on it would grow it.
  const vis = allNodes(t).find((n) => n.props?.accessibilityLabel === 'Vis, dive site') as Node;
  expect(vis.queryAll((c) => stylesOf(c).includes(styles.mapMarkHalo))).toHaveLength(1);
});

it('opens with nothing chosen for an id it does not draw', async () => {
  const t = await render(picker(BOTH, jest.fn(), { initialChosen: 'gone' }));
  expect(textIn(t)).not.toContain('Use this site');
  expect(mapView(t).props.initialRegion).toEqual(BOTH);
});

// A mark's card is the list's, less *Show on map ›* — the diver is on the map already (#161).
it('a place card offers its page', async () => {
  const onPage = jest.fn();
  const described: PickerMapPlace = { ...VIS, row: { ...VIS.row, description: 'A wall off the island’s west cape.' } };
  const t = await render(picker(BOTH, jest.fn(), { onPage, places: [described] }));
  const vis = allNodes(t).find((n) => n.props?.accessibilityLabel === 'Vis, dive site') as Node;
  await act(async () => {
    (vis.props.onPress as () => void)();
  });
  expect(textIn(t)).toEqual(expect.arrayContaining(['A wall off the island’s west cape.', 'See its page']));
  expect(textIn(t)).not.toContain('Show on map');
  await act(async () => {
    fireEvent.press(t.getByRole('button', { name: 'See its page' }));
  });
  expect(onPage).toHaveBeenCalledWith(described.row);
});

// --- Back and Esc ---------------------------------------------------------------------------------
//
// A card is the map's own state, which the router knows nothing of: Android's Back must put it away
// and not leave the page under it, as the list's card does (`useDismiss`). Heard only while a card is
// up and the map's page is the one on screen: the card stays up under a page pushed from it (*See its
// page*, *Create a site here*), and a listener kept there would shut a card nobody can see while the
// page on screen did not move.
describe('Back and Esc', () => {
  const held: (() => boolean)[] = [];
  let listen: jest.SpyInstance;
  beforeEach(() => {
    held.length = 0;
    listen = jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_name, handler) => {
      held.push(handler as () => boolean);
      return { remove: () => held.splice(held.indexOf(handler as () => boolean), 1) } as never;
    });
  });
  afterEach(() => {
    listen.mockRestore();
    (useIsFocused as jest.Mock).mockReturnValue(true);
  });

  async function back() {
    let handled = false;
    await act(async () => {
      handled = held.at(-1)!();
    });
    return handled;
  }

  it('Android’s Back closes a mark’s card before the page', async () => {
    const t = await render(picker(BOTH, jest.fn(), { initialChosen: 'vis' }));
    expect(textIn(t)).toContain('Use this site');
    expect(held).toHaveLength(1);
    expect(await back()).toBe(true);
    expect(textIn(t)).not.toContain('Use this site');
    expect(textIn(t)).toContain('tap a mark to pick it · tap the water for a new one');
    // With no card up, Back is the router's again.
    expect(held).toHaveLength(0);
  });

  it('Android’s Back puts a dropped pin and its card away', async () => {
    const t = await draw(CLOSE);
    expect(held).toHaveLength(0);
    await tapWater(t, WATER);
    expect(held).toHaveLength(1);
    expect(await back()).toBe(true);
    expect(pins(t)).toHaveLength(0);
    expect(textIn(t)).not.toContain('Create a site here');
    expect(held).toHaveLength(0);
  });

  it('is the page’s own Back while a page pushed from the card is on screen', async () => {
    const focused = useIsFocused as jest.Mock;
    const t = await render(picker(BOTH, jest.fn(), { initialChosen: 'vis' }));
    expect(held).toHaveLength(1);
    focused.mockReturnValue(false);
    await t.rerender(picker(BOTH, jest.fn(), { initialChosen: 'vis' }));
    expect(held).toHaveLength(0);
    expect(textIn(t)).toContain('Use this site');
    focused.mockReturnValue(true);
    await t.rerender(picker(BOTH, jest.fn(), { initialChosen: 'vis' }));
    expect(held).toHaveLength(1);
    expect(await back()).toBe(true);
    expect(textIn(t)).not.toContain('Use this site');
  });

  it('Esc in a browser closes the card', async () => {
    const os = jest.replaceProperty(Platform, 'OS', 'web');
    const document = { addEventListener: jest.fn(), removeEventListener: jest.fn() };
    (globalThis as { document?: unknown }).document = document;
    try {
      const t = await render(picker(BOTH, jest.fn(), { initialChosen: 'vis' }));
      const [name, onKey] = document.addEventListener.mock.calls.at(-1)! as [string, (event: { key: string }) => void];
      expect(name).toBe('keydown');
      await act(async () => {
        onKey({ key: 'Escape' });
      });
      expect(textIn(t)).not.toContain('Use this site');
      expect(document.removeEventListener).toHaveBeenCalledWith('keydown', onKey);
    } finally {
      os.restore();
      delete (globalThis as { document?: unknown }).document;
    }
  });
});

/** **What the page's *Show where I am* needs of the map** (#159): to send it somewhere, to know where it
 * stands, and to draw the phone's dot when the page may. */
describe('moved by the page', () => {
  const DIVER = { latitude: 43.2, longitude: 16.4 };
  const choose = async (t: RenderResult) => {
    const vis = allNodes(t).find((n) => n.props?.accessibilityLabel === 'Vis, dive site') as Node;
    await act(async () => {
      (vis.props.onPress as () => void)();
    });
  };

  it('goes there, and puts a mark’s card away', async () => {
    const ref = createRef<PickerMapHandle>();
    const t = await render(picker(BOTH, jest.fn(), { ref }));
    await choose(t);
    expect(textIn(t)).toContain('Use this site');
    await act(async () => ref.current?.goTo(zoomTowards(DIVER)));
    expect(mapView(t).props.__camera).toEqual(zoomTowards(DIVER));
    expect(textIn(t)).not.toContain('Use this site');
  });

  it('puts a dropped pin away too: its card would offer a place off the screen', async () => {
    const ref = createRef<PickerMapHandle>();
    const t = await render(picker(CLOSE, jest.fn(), { ref }));
    await tapWater(t, WATER);
    expect(pins(t)).toHaveLength(1);
    await act(async () => ref.current?.goTo(zoomTowards(DIVER)));
    expect(pins(t)).toHaveLength(0);
    expect(textIn(t)).not.toContain('Create a site here');
  });

  it('says where it stands as it opens, where it is going, and where a finger left it', async () => {
    const onCamera = jest.fn();
    const ref = createRef<PickerMapHandle>();
    const t = await render(picker(CLOSE, jest.fn(), { ref, onCamera }));
    expect(onCamera).toHaveBeenLastCalledWith(CLOSE);
    await act(async () => ref.current?.goTo(zoomTowards(DIVER)));
    expect(onCamera).toHaveBeenLastCalledWith(zoomTowards(DIVER));
    await act(async () => {
      (mapView(t).props.onRegionChangeComplete as (region: MapRegion, details: unknown) => void)(BOTH, {});
    });
    expect(onCamera).toHaveBeenLastCalledWith(BOTH);
  });

  it('says when it starts to move, and when a mark or the water is pressed on it', async () => {
    const onMoveStart = jest.fn();
    const onTouched = jest.fn();
    const t = await render(picker(BOTH, jest.fn(), { onMoveStart, onTouched }));
    await act(async () => (mapView(t).props.onRegionChangeStart as () => void)());
    expect(onMoveStart).toHaveBeenCalledTimes(1);
    expect(onTouched).not.toHaveBeenCalled();
    await choose(t);
    expect(onTouched).toHaveBeenCalledTimes(1);
    await tapWater(t, WATER);
    expect(onTouched).toHaveBeenCalledTimes(2);
  });

  it.each([true, false])('draws the phone’s dot when the page says so: %s', async (showsUserLocation) => {
    const t = await render(picker(CLOSE, jest.fn(), { showsUserLocation }));
    expect(mapView(t).props.showsUserLocation).toBe(showsUserLocation);
  });
});
