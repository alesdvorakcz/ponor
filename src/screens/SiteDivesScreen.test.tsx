// The package's own official Jest mock, imported first and named `mock…` for the
// babel-plugin-jest-hoist reason every screen suite in this repo records.
import mockSafeAreaContext from 'react-native-safe-area-context/jest/mock';

import { cleanup, fireEvent, render, type RenderResult } from '@testing-library/react-native';
import { router, useLocalSearchParams } from 'expo-router';

import { useDives, type DiveListState } from '../db/useDives';
import { useDiveSampleShapes } from '../db/useDiveSampleShapes';
import { useDiveSites, type DiveSiteListState } from '../db/useDiveSites';
import { assignDiveNumbers } from '../domain/diveNumber';
import { dive } from '../domain/diveFixture';
import { catalogueUnreadable, logbookUnreadable } from '../domain/logbook';
import { type Dive, type DiveSite } from '../domain/types';
import { setActiveLanguage } from '../i18n';
import { unexpectedGraphics } from '../testing/unexpectedGraphics';
import { makeStyles } from '../theme/styles';
import SiteDivesScreen from './SiteDivesScreen';

jest.mock('react-native-safe-area-context', () => mockSafeAreaContext);
jest.mock('../db/useDiveSites', () => ({ useDiveSites: jest.fn() }));
jest.mock('../db/useDives', () => ({ useDives: jest.fn() }));
jest.mock('../db/useDiveSampleShapes', () => ({ useDiveSampleShapes: jest.fn() }));
jest.mock('../db/useUnitSystem', () => ({ useUnitSystem: jest.fn(() => 'metric') }));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), canGoBack: jest.fn(() => true), replace: jest.fn() },
  useLocalSearchParams: jest.fn(),
}));

const mockUseDiveSites = useDiveSites as jest.MockedFunction<typeof useDiveSites>;
const mockUseDives = useDives as jest.MockedFunction<typeof useDives>;
const mockUseDiveSampleShapes = useDiveSampleShapes as jest.MockedFunction<typeof useDiveSampleShapes>;
const mockParams = useLocalSearchParams as jest.MockedFunction<typeof useLocalSearchParams>;

/**
 * **Every dive at one place** (`/site/[id]/dives`, #93 strip 10): the page the site page's *All N
 * dives here* row opens — *Back*, the title, the place's name, and every dive there in the logbook's
 * own order, newest first, each opening its dive. The same three not-found states as the page.
 */

const liberty = (over: Partial<DiveSite> = {}): DiveSite => ({
  id: 's1',
  name: 'Liberty wreck',
  country: 'ID',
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
  regionId: null,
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
  ...over,
});

function catalogueState(sites: DiveSite[], over: Partial<DiveSiteListState> = {}): DiveSiteListState {
  return { sites, resolved: true, error: undefined, ...over };
}

function divesState(dives: Dive[], over: Partial<DiveListState> = {}): DiveListState {
  return { dives, numbers: assignDiveNumbers(dives, 0), resolved: true, error: undefined, settingsError: undefined, ...over };
}

const here = (over: Partial<Dive> = {}) => dive({ siteId: 's1', siteName: 'Liberty wreck', ...over });

/** The logbook as `useDives` hands it over: newest first. */
const LOGBOOK = [
  here({ id: 'd4', date: '2026-06-03', maxDepthM: 27.4 }),
  dive({ id: 'elsewhere', siteId: 's2', siteName: 'Drop-off', date: '2026-06-02', maxDepthM: 31.6 }),
  here({ id: 'd3', date: '2026-06-02', maxDepthM: 18.9 }),
  here({ id: 'd2', date: '2025-10-15', maxDepthM: 24.6 }),
  here({ id: 'd1', date: '2024-05-09', maxDepthM: 25.2 }),
];

beforeEach(() => {
  mockUseDiveSites.mockReturnValue(catalogueState([liberty()]));
  mockUseDives.mockReturnValue(divesState(LOGBOOK));
  mockUseDiveSampleShapes.mockReturnValue({ shapes: new Map(), resolved: true, error: undefined });
  mockParams.mockReturnValue({ id: 's1' });
  (router.push as jest.Mock).mockClear();
  (router.back as jest.Mock).mockClear();
  (router.replace as jest.Mock).mockClear();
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

const rows = (t: RenderResult) => {
  const style = makeStyles('light').diveRow;
  return allNodes(t).filter((n) => [n.props?.style].flat(5).includes(style));
};

const show = () => render(<SiteDivesScreen />);

it('names itself and the place, then lists every dive there, newest first', async () => {
  const t = await show();
  const lines = textIn(t);
  expect(lines).toContain('Your dives here');
  expect(lines).toContain('Liberty wreck');
  expect(rows(t)).toHaveLength(4);
  const depths = ['27.4', '18.9', '24.6', '25.2'].map((depth) => lines.indexOf(depth));
  expect(depths.every((at) => at >= 0)).toBe(true);
  expect([...depths].sort((a, b) => a - b)).toEqual(depths);
  expect(lines).not.toContain('31.6');
});

it('opens each dive from its row', async () => {
  const t = await show();
  await fireEvent.press(rows(t)[1]!);
  expect(router.push).toHaveBeenCalledWith('/dive/d3');
});

it('goes back to the place it came from, or to its page from a cold link', async () => {
  const t = await show();
  const back = allNodes(t).find((n) => n.props?.accessibilityLabel === 'Go back')!;
  await fireEvent.press(back);
  expect(router.back).toHaveBeenCalledTimes(1);

  (router.canGoBack as jest.Mock).mockReturnValueOnce(false);
  await fireEvent.press(back);
  expect(router.replace).toHaveBeenCalledWith('/site/s1');
});

it('says the place is not here once it has looked', async () => {
  mockUseDiveSites.mockReturnValue(catalogueState([]));
  const lines = textIn(await show());
  expect(lines).toContain('Site not found.');
  expect(lines).toContain('‹ Back');
});

it('states nothing about a catalogue it has not read yet', async () => {
  mockUseDiveSites.mockReturnValue(catalogueState([], { resolved: false }));
  expect(textIn(await show())).toEqual(['‹ Back']);
});

it('reports a failed catalogue read rather than a missing place', async () => {
  mockUseDiveSites.mockReturnValue(catalogueState([], { error: new Error('nope') }));
  const lines = textIn(await show());
  expect(lines).toContain(catalogueUnreadable());
  expect(lines).not.toContain('Site not found.');
});

it('reports a logbook it could not read under the place’s name', async () => {
  mockUseDives.mockReturnValue(divesState([], { error: new Error('nope') }));
  const t = await show();
  expect(textIn(t)).toContain(logbookUnreadable());
  expect(rows(t)).toHaveLength(0);
});

it('paints nothing of its own', async () => {
  expect(unexpectedGraphics(await show(), 'light')).toEqual([]);
});

it('names itself in Czech', async () => {
  setActiveLanguage('cs');
  try {
    expect(textIn(await show())).toContain('Vaše ponory');
  } finally {
    await cleanup();
    setActiveLanguage('en');
  }
});
