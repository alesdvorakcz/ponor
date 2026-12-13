/**
 * @jest-environment ./jest/timeZoneEnvironment.js
 * @jest-environment-options {"timeZone": "Pacific/Kiritimati"}
 */

// The package's own official Jest mock, imported first and named `mock...` for the
// babel-plugin-jest-hoist reason DiveFormScreen.test.tsx's preamble documents.
import mockSafeAreaContext from 'react-native-safe-area-context/jest/mock';

import { render, type RenderResult } from '@testing-library/react-native';

import { dive } from '../domain/diveFixture';
import { useDives } from '../db/useDives';
import DivesScreen from './DivesScreen';

jest.mock('react-native-safe-area-context', () => mockSafeAreaContext);
jest.mock('../db/useDives', () => ({ useDives: jest.fn() }));
jest.mock('../db/useDiveSampleShapes', () => ({
  useDiveSampleShapes: jest.fn(() => ({ shapes: new Map(), resolved: true, error: undefined })),
}));
jest.mock('../db/useDiveSamples', () => ({
  useDiveSamples: jest.fn(() => ({ samples: null, resolved: true, error: undefined })),
}));
jest.mock('../db/useDiveSite', () => ({ useDiveSite: jest.fn(() => null) }));
jest.mock('../db/useGearItems', () => ({
  useGearItems: jest.fn(() => ({ items: [], resolved: true, error: undefined })),
}));
jest.mock('../db/useUnitSystem', () => ({ useUnitSystem: jest.fn(() => 'metric') }));
jest.mock('../cloud/usePendingChanges', () => ({ usePendingChanges: jest.fn(() => 0) }));
jest.mock('../cloud/useAuthSession', () => ({
  useAuthSession: jest.fn(() => ({ session: null, resolved: true })),
}));
jest.mock('../cloud/accountOffer', () => ({ offersAccount: jest.fn(() => false) }));
jest.mock('../cloud/syncEngine', () => ({
  syncEngine: { request: jest.fn(), requestAfterSave: jest.fn(), runExclusive: jest.fn(), stop: jest.fn() },
}));
jest.mock('../db/dives', () => ({ reorderDivesForDate: jest.fn(), softDeleteDive: jest.fn() }));
jest.mock('../hooks/useWideLayout', () => ({
  ...jest.requireActual('../hooks/useWideLayout'),
  useWindowLayout: () => ({ wide: false, rail: 'none', pane: 393 }),
}));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), canGoBack: jest.fn(), replace: jest.fn() },
  useLocalSearchParams: jest.fn(),
}));

function textIn(t: RenderResult): string[] {
  return t.root!
    .queryAll((n) => n.type === 'Text')
    .flatMap((n) => n.children)
    .filter((c): c is string => typeof c === 'string');
}

/** 00:30 on 2 December 2026 on the clock a diver in this zone is looking at: still 1 December in UTC. */
const NIGHT_LOCAL = new Date(2026, 11, 2, 0, 30);

const CLOCK_ONLY = [
  'hrtime', 'nextTick', 'performance', 'queueMicrotask',
  'requestAnimationFrame', 'cancelAnimationFrame',
  'requestIdleCallback', 'cancelIdleCallback',
  'setImmediate', 'clearImmediate',
  'setInterval', 'clearInterval',
  'setTimeout', 'clearTimeout',
] as const;

/**
 * "Today" for the missing tag is the diver's own calendar day (`todayCalendarDate`), not the UTC
 * one. Forced into the furthest zone east of Greenwich, where at 00:30 the two days disagree:
 * a dive dated the local tomorrow is ahead and still tagged, and the 30-day window's far edge
 * sits a whole day away from where a UTC reading would put it. See `jest/timeZoneEnvironment.js`
 * for why the zone is forced rather than inherited.
 */
describe('the missing tag, forced into Pacific/Kiritimati (UTC+14)', () => {
  beforeEach(() => {
    jest.useFakeTimers({ now: NIGHT_LOCAL, doNotFake: [...CLOCK_ONLY] });
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  function stub(dives: ReturnType<typeof dive>[]) {
    (useDives as jest.Mock).mockImplementation(() => ({
      resolved: true,
      dives: [...dives],
      numbers: new Map(dives.map((d, i) => [d.id, i + 1])),
      error: undefined,
    }));
  }

  it('is really running in that zone, with a UTC day behind the local one', () => {
    expect(-NIGHT_LOCAL.getTimezoneOffset()).toBe(14 * 60);
    expect(NIGHT_LOCAL.toISOString().slice(0, 10)).toBe('2026-12-01');
  });

  it('tags a dive dated the local tomorrow: ahead is inside, not dropped', async () => {
    stub([dive({ id: 'ahead', date: '2026-12-03' })]);
    expect(textIn(await render(<DivesScreen />)).some((line) => line.startsWith('Missing: site'))).toBe(true);
  });

  it('measures the 30 days from the local day: 1 November is already 31 days back', async () => {
    stub([dive({ id: 'edge', date: '2026-11-01' })]);
    expect(textIn(await render(<DivesScreen />)).filter((line) => line.startsWith('Missing'))).toEqual([]);
  });
});
