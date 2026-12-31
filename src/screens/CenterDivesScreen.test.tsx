// The package's own official Jest mock, imported first and named `mock…` for the
// babel-plugin-jest-hoist reason every screen suite in this repo records.
import mockSafeAreaContext from 'react-native-safe-area-context/jest/mock';

import { cleanup, fireEvent, render, type RenderResult } from '@testing-library/react-native';
import { router, useLocalSearchParams } from 'expo-router';

import { useDives, type DiveListState } from '../db/useDives';
import { useDiveSampleShapes } from '../db/useDiveSampleShapes';
import { useDiveCenters, type DiveCenterListState } from '../db/useDiveCenters';
import { assignDiveNumbers } from '../domain/diveNumber';
import { dive } from '../domain/diveFixture';
import { catalogueUnreadable, logbookUnreadable } from '../domain/logbook';
import { type Dive, type DiveCenter } from '../domain/types';
import { setActiveLanguage } from '../i18n';
import { unexpectedGraphics } from '../testing/unexpectedGraphics';
import { makeStyles } from '../theme/styles';
import CenterDivesScreen from './CenterDivesScreen';

jest.mock('react-native-safe-area-context', () => mockSafeAreaContext);
jest.mock('../db/useDiveCenters', () => ({ useDiveCenters: jest.fn() }));
jest.mock('../db/useDives', () => ({ useDives: jest.fn() }));
jest.mock('../db/useDiveSampleShapes', () => ({ useDiveSampleShapes: jest.fn() }));
jest.mock('../db/useUnitSystem', () => ({ useUnitSystem: jest.fn(() => 'metric') }));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), canGoBack: jest.fn(() => true), replace: jest.fn() },
  useLocalSearchParams: jest.fn(),
}));

const mockUseDiveCenters = useDiveCenters as jest.MockedFunction<typeof useDiveCenters>;
const mockUseDives = useDives as jest.MockedFunction<typeof useDives>;
const mockUseDiveSampleShapes = useDiveSampleShapes as jest.MockedFunction<typeof useDiveSampleShapes>;
const mockParams = useLocalSearchParams as jest.MockedFunction<typeof useLocalSearchParams>;

/**
 * **Every dive with one centre** (`/center/[id]/dives`, #166): the page the centre page's *All N dives
 * with them* row opens — *Back*, the title, the centre's name, and every dive with it in the logbook's
 * own order, newest first, each opening its dive. The centre page's three not-found states.
 */

const nautica = (over: Partial<DiveCenter> = {}): DiveCenter => ({
  id: 'c1',
  name: 'Nautica Vis',
  country: null,
  latitude: null,
  longitude: null,
  website: null,
  address: null,
  phone: null,
  email: null,
  openingHours: null,
  services: [],
  agencies: [],
  siteIds: [],
  description: null,
  source: null,
  rejectedAt: null,
  rejectionNote: null,
  createdBy: null,
  status: 'active',
  mergedInto: null,
  createdAt: '2026-08-16T00:00:00.000Z',
  updatedAt: '2026-08-16T00:00:00.000Z',
  deletedAt: null,
  dirty: false,
  ...over,
});

function catalogueState(centers: DiveCenter[], over: Partial<DiveCenterListState> = {}): DiveCenterListState {
  return { centers, resolved: true, error: undefined, ...over };
}

function divesState(dives: Dive[], over: Partial<DiveListState> = {}): DiveListState {
  return { dives, numbers: assignDiveNumbers(dives, 0), resolved: true, error: undefined, settingsError: undefined, ...over };
}

const withThem = (over: Partial<Dive> = {}) => dive({ centerId: 'c1', centerName: 'Nautica Vis', ...over });

/** The logbook as `useDives` hands it over: newest first. One dive with another centre, one by the name alone. */
const LOGBOOK = [
  withThem({ id: 'd4', date: '2026-06-03', maxDepthM: 27.4 }),
  dive({ id: 'elsewhere', centerId: 'c2', centerName: 'Aqua Split', date: '2026-06-02', maxDepthM: 31.6 }),
  withThem({ id: 'd3', date: '2026-06-02', maxDepthM: 18.9 }),
  dive({ id: 'd2', centerId: null, centerName: 'nautica vis', date: '2025-10-15', maxDepthM: 24.6 }),
];

beforeEach(() => {
  mockUseDiveCenters.mockReturnValue(catalogueState([nautica()]));
  mockUseDives.mockReturnValue(divesState(LOGBOOK));
  mockUseDiveSampleShapes.mockReturnValue({ shapes: new Map(), resolved: true, error: undefined });
  mockParams.mockReturnValue({ id: 'c1' });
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

const show = () => render(<CenterDivesScreen />);

it('names itself and the centre, then lists every dive with it, newest first', async () => {
  const t = await show();
  const lines = textIn(t);
  expect(lines).toContain('Your dives with them');
  expect(lines).toContain('Nautica Vis');
  expect(rows(t)).toHaveLength(3);
  const depths = ['27.4', '18.9', '24.6'].map((depth) => lines.indexOf(depth));
  expect(depths.every((at) => at >= 0)).toBe(true);
  expect([...depths].sort((a, b) => a - b)).toEqual(depths);
  expect(lines).not.toContain('31.6');
});

it('opens each dive from its row', async () => {
  const t = await show();
  await fireEvent.press(rows(t)[1]!);
  expect(router.push).toHaveBeenCalledWith('/dive/d3');
});

it('goes back to the page it came from, or to the centre from a cold link', async () => {
  const t = await show();
  const back = allNodes(t).find((n) => n.props?.accessibilityLabel === 'Go back')!;
  await fireEvent.press(back);
  expect(router.back).toHaveBeenCalledTimes(1);

  (router.canGoBack as jest.Mock).mockReturnValueOnce(false);
  await fireEvent.press(back);
  expect(router.replace).toHaveBeenCalledWith('/center/c1');
});

it('says the centre is not here once it has looked', async () => {
  mockUseDiveCenters.mockReturnValue(catalogueState([]));
  const lines = textIn(await show());
  expect(lines).toContain('Centre not found.');
  expect(lines).toContain('‹ Back');
});

it('states nothing about a catalogue it has not read yet', async () => {
  mockUseDiveCenters.mockReturnValue(catalogueState([], { resolved: false }));
  expect(textIn(await show())).toEqual(['‹ Back']);
});

it('reports a failed catalogue read rather than a missing centre', async () => {
  mockUseDiveCenters.mockReturnValue(catalogueState([], { error: new Error('nope') }));
  const lines = textIn(await show());
  expect(lines).toContain(catalogueUnreadable());
  expect(lines).not.toContain('Centre not found.');
});

it('reports a logbook it could not read under the centre’s name', async () => {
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
