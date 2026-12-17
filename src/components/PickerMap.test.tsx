import { act, fireEvent, render, type RenderResult } from '@testing-library/react-native';

import { regionFor } from '../domain/mapSites';
import { zoomTowards } from '../domain/pickerMap';
import { type PickerMapPlace } from '../domain/placePicker';
import { formatCoordinates } from '../format/display';
import { makeStyles } from '../theme/styles';
import { PickerMap } from './PickerMap';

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

function picker(region = CLOSE, onCreateAt = jest.fn(), near: { latitude: number; longitude: number } | null = null) {
  return (
    <PickerMap
      kind="site"
      scheme="light"
      places={[VIS]}
      region={region}
      query=""
      near={near}
      wording={{ siteName: '', nearRadiusKm: 50, system: 'metric' }}
      onUse={() => {}}
      onCreateAt={onCreateAt}
      bottomInset={34}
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

// ***Near me* moves the map** (#30, final review): the diver who presses it while the map is open
// expects to see what is near them, not only a distance on a card. A fix the map opened on is
// where it already is.
it('moves to the diver when Near me finds them while the map is open', async () => {
  const t = await draw();
  const fix = { latitude: 43.2, longitude: 16.5 };
  await t.rerender(picker(CLOSE, jest.fn(), fix));
  expect(mapView(t).props.__camera).toEqual(zoomTowards(fix));
});

it('does not move for a fix it already had when it opened', async () => {
  const fix = { latitude: 43.2, longitude: 16.5 };
  const t = await render(picker(CLOSE, jest.fn(), fix));
  await t.rerender(picker(CLOSE, jest.fn(), fix));
  expect(mapView(t).props.__camera).toEqual(CLOSE);
});

// **Rows that land after the letters are framed too** (#30, final review): a signed-in diver's
// search also asks the online catalogue, whose rows reach the map a moment after the query does.
// A query that has found nothing yet is still waiting for them.
it('frames what a search found when its rows land after the query', async () => {
  const kut: PickerMapPlace = { ...VIS, row: { ...VIS.row, id: 'kut', name: 'Kut' }, point: { latitude: 43.3, longitude: 16.6 } };
  const searching = (query: string, places: PickerMapPlace[]) => (
    <PickerMap
      kind="site"
      scheme="light"
      places={places}
      region={CLOSE}
      query={query}
      near={null}
      wording={{ siteName: '', nearRadiusKm: 50, system: 'metric' }}
      onUse={() => {}}
      onCreateAt={() => {}}
      bottomInset={34}
    />
  );
  const t = await render(searching('', [VIS]));
  await t.rerender(searching('kut', []));
  expect(mapView(t).props.__camera).toEqual(CLOSE);
  await t.rerender(searching('kut', [kut]));
  expect(mapView(t).props.__camera).toEqual(regionFor([kut.point]));
});
