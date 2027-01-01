// The package's own official Jest mock, imported first and named `mock…` for the
// babel-plugin-jest-hoist reason every screen suite in this repo records.
import mockSafeAreaContext from 'react-native-safe-area-context/jest/mock';

import { act, cleanup, fireEvent, render, type RenderResult } from '@testing-library/react-native';
import { router } from 'expo-router';

import { useDiveRegions, type DiveRegionListState } from '../db/useDiveRegions';
import { useDiveSites, type DiveSiteListState } from '../db/useDiveSites';
import { catalogueUnreadable } from '../domain/logbook';
import { type DiveRegion, type DiveSite } from '../domain/types';
import { setActiveLanguage } from '../i18n';
import { unexpectedGraphics } from '../testing/unexpectedGraphics';
import RegionsScreen from './RegionsScreen';

jest.mock('react-native-safe-area-context', () => mockSafeAreaContext);
jest.mock('../db/useDiveSites', () => ({ useDiveSites: jest.fn() }));
jest.mock('../db/useDiveRegions', () => ({ useDiveRegions: jest.fn() }));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), canGoBack: jest.fn(() => true), replace: jest.fn(), dismissTo: jest.fn() },
}));

const mockUseDiveSites = useDiveSites as jest.MockedFunction<typeof useDiveSites>;
const mockUseDiveRegions = useDiveRegions as jest.MockedFunction<typeof useDiveRegions>;

/**
 * **Regions** (`/regions`, #93 strip 8's pick A): the page the Sites directory's *Region* pill
 * opens — *All* and the total, then every region holding at least one of the phone's places,
 * alphabetically, each with its count. A choice goes back to the directory filtered to it.
 */

let seq = 0;
const place = (regionId: string | null): DiveSite => ({
  id: `s${String(seq++)}`,
  name: 'Somewhere',
  country: null,
  latitude: null,
  longitude: null,
  salinity: null,
  waterBody: null,
  entry: [],
  maxDepthM: null,
  siteTypes: [],
  suitableFor: null,
  altNames: [],
  description: null,
  wreckName: null,
  wreckSunkYear: null,
  regionId,
  minDepthM: null,
  research: null,
  notice: null,
  source: null,
  pictures: [],
  rejectedAt: null,
  rejectionNote: null,
  altitudeM: null,
  createdBy: null,
  status: 'active',
  mergedInto: null,
  createdAt: '2026-08-16T00:00:00.000Z',
  updatedAt: '2026-08-16T00:00:00.000Z',
  deletedAt: null,
  dirty: false,
});

const region = (id: string, name: string): DiveRegion => ({
  id,
  name,
  countries: [],
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  deletedAt: null,
});

function sitesState(sites: DiveSite[], over: Partial<DiveSiteListState> = {}): DiveSiteListState {
  return { sites, resolved: true, error: undefined, ...over };
}

function regionsState(regions: DiveRegion[], over: Partial<DiveRegionListState> = {}): DiveRegionListState {
  return { regions, byId: new Map(regions.map((r) => [r.id, r])), resolved: true, error: undefined, ...over };
}

const SITES = [
  place('r-red'),
  place('r-red'),
  place('r-red'),
  place('r-bali'),
  place('r-eu'),
  place('r-eu'),
  place(null),
];
const REGIONS = [
  region('r-red', 'Red Sea'),
  region('r-eu', 'Central European Lakes and Quarries'),
  region('r-bali', 'Bali'),
  region('r-azores', 'Azores'),
];

beforeEach(() => {
  mockUseDiveSites.mockReturnValue(sitesState(SITES));
  mockUseDiveRegions.mockReturnValue(regionsState(REGIONS));
  (router.dismissTo as jest.Mock).mockClear();
  (router.back as jest.Mock).mockClear();
});

function allNodes(t: RenderResult) {
  return t.root ? [t.root, ...t.root.queryAll(() => true)] : [];
}

function textIn(t: RenderResult): string[] {
  return allNodes(t)
    .filter((n) => n.type === 'Text')
    .flatMap((n) => n.children)
    .filter((c): c is string => typeof c === 'string');
}

function labelled(t: RenderResult, label: string) {
  const node = allNodes(t).find((n) => n.props?.accessibilityLabel === label);
  if (node === undefined) throw new Error(`the regions page rendered nothing labelled ${label}`);
  return node;
}

/** The rows a diver reads, top to bottom, by what each announces. */
function rowLabels(t: RenderResult): string[] {
  return allNodes(t)
    .filter((n) => n.props?.accessibilityRole === 'button' && typeof n.props?.accessibilityLabel === 'string')
    .map((n) => String(n.props.accessibilityLabel))
    .filter((label) => label !== 'Go back');
}

const show = () => render(<RegionsScreen />);

it('lists All and the total, then every region holding a place, alphabetically, with its count', async () => {
  const t = await show();
  expect(textIn(t)).toContain('Regions');
  expect(rowLabels(t)).toEqual([
    'All: 7 sites',
    'Bali: 1 site',
    'Central European Lakes and Quarries: 2 sites',
    'Red Sea: 3 sites',
  ]);
  const said = textIn(t);
  expect(said).toContain('All');
  expect(said).toContain('7');
  expect(said).toContain('3');
  // A region with nothing in it is not offered.
  expect(said).not.toContain('Azores');
});

it('goes back to the directory filtered to the region chosen', async () => {
  const t = await show();
  await fireEvent.press(labelled(t, 'Red Sea: 3 sites'));
  expect(router.dismissTo).toHaveBeenCalledWith('/sites?region=r-red');
});

it('goes back to the whole directory for All', async () => {
  const t = await show();
  await fireEvent.press(labelled(t, 'All: 7 sites'));
  expect(router.dismissTo).toHaveBeenCalledWith('/sites?region=');
});

it('encodes an id it hands to the route', async () => {
  mockUseDiveSites.mockReturnValue(sitesState([place('r one&two')]));
  mockUseDiveRegions.mockReturnValue(regionsState([region('r one&two', 'Odd')]));
  const t = await show();
  await fireEvent.press(labelled(t, 'Odd: 1 site'));
  expect(router.dismissTo).toHaveBeenCalledWith('/sites?region=r%20one%26two');
});

it('has a way back that changes nothing', async () => {
  const t = await show();
  await fireEvent.press(labelled(t, 'Go back'));
  expect(router.back).toHaveBeenCalled();
  expect(router.dismissTo).not.toHaveBeenCalled();
});

// §10: a screen with no answer must not state one.
it('states nothing before both reads have answered', async () => {
  mockUseDiveRegions.mockReturnValue(regionsState([], { resolved: false }));
  const t = await show();
  expect(rowLabels(t)).toEqual([]);
  expect(textIn(t).join(' ')).not.toContain('All');
  mockUseDiveRegions.mockReturnValue(regionsState(REGIONS));
  mockUseDiveSites.mockReturnValue(sitesState([], { resolved: false }));
  const u = await show();
  expect(rowLabels(u)).toEqual([]);
});

it('says the catalogue could not be read rather than offering a list of nothing', async () => {
  mockUseDiveSites.mockReturnValue(sitesState([], { error: new Error('nope') }));
  const t = await show();
  expect(textIn(t)).toContain(catalogueUnreadable());
  expect(rowLabels(t)).toEqual([]);
  mockUseDiveSites.mockReturnValue(sitesState(SITES));
  mockUseDiveRegions.mockReturnValue(regionsState([], { error: new Error('no table') }));
  const u = await show();
  expect(textIn(u)).toContain(catalogueUnreadable());
  expect(rowLabels(u)).toEqual([]);
});

it('paints nothing of its own', async () => {
  expect(unexpectedGraphics(await show(), 'light')).toEqual([]);
});

describe('in Czech', () => {
  beforeEach(() => setActiveLanguage('cs'));
  afterEach(async () => {
    await cleanup();
    setActiveLanguage('en');
  });

  it('heads the page and names All in Czech, the region names as stored', async () => {
    const t = await show();
    const said = textIn(t);
    expect(said).toContain('Regiony');
    expect(said).toContain('Všechny');
    expect(said).toContain('Red Sea');
  });

  it('repaints when the language changes under it', async () => {
    await cleanup();
    setActiveLanguage('en');
    const t = await show();
    expect(textIn(t)).toContain('Regions');
    await act(() => {
      setActiveLanguage('cs');
    });
    expect(textIn(t)).toContain('Regiony');
  });
});
