import { act, renderHook } from '@testing-library/react-native';

import { aroundRegion, EUROPE_AFRICA } from '../domain/mapOpening';
import { regionFor, type MapPoint } from '../domain/mapSites';
import { grantedPosition } from '../platform/location';
import { useOpeningView } from './useOpeningView';

jest.mock('../platform/location', () => ({ grantedPosition: jest.fn() }));
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ __esModule: true, default: () => ({ width: 393, height: 852, scale: 3, fontScale: 1 }) }));

const mockPosition = grantedPosition as jest.Mock;
const PRAGUE: MapPoint = { latitude: 50.087, longitude: 14.42 };
const SPLIT: MapPoint = { latitude: 43.51, longitude: 16.44 };
const QUARRIES = Array.from({ length: 12 }, (_, i): MapPoint => ({ latitude: 50 + i / 10, longitude: 14 }));

interface Props { ready: boolean; own: readonly MapPoint[]; sites: readonly MapPoint[] }
const open = (props: Props) => renderHook((p: Props) => useOpeningView(p), { initialProps: props });

beforeEach(() => {
  mockPosition.mockReset().mockResolvedValue(null);
});

it('opens on the diver’s own places, and does not look for the diver', async () => {
  const { result } = await open({ ready: true, own: [SPLIT], sites: QUARRIES });
  expect(result.current).toEqual({ region: regionFor([SPLIT]), around: null });
  expect(mockPosition).not.toHaveBeenCalled();
});

it('opens around the diver when there are no dives and the position is known', async () => {
  mockPosition.mockResolvedValue(PRAGUE);
  const { result } = await open({ ready: true, own: [], sites: QUARRIES });
  expect(result.current).toEqual({ region: aroundRegion(PRAGUE, QUARRIES), around: PRAGUE });
});

it('opens on Europe, Africa and the Red Sea when it is not', async () => {
  const { result } = await open({ ready: true, own: [], sites: QUARRIES });
  expect(result.current).toEqual({ region: EUROPE_AFRICA, around: null });
});

it('decides nothing until the logbook and the places have been read', async () => {
  const { result, rerender } = await open({ ready: false, own: [], sites: [] });
  expect(result.current).toEqual({ region: null, around: null });
  expect(mockPosition).not.toHaveBeenCalled();
  await rerender({ ready: true, own: [SPLIT], sites: QUARRIES });
  expect(result.current).toEqual({ region: regionFor([SPLIT]), around: null });
});

it('decides once: neither new places nor dives that arrive later move it', async () => {
  const { result, rerender } = await open({ ready: true, own: [], sites: [] });
  expect(result.current).toEqual({ region: EUROPE_AFRICA, around: null });
  await rerender({ ready: true, own: [SPLIT], sites: QUARRIES });
  expect(result.current).toEqual({ region: EUROPE_AFRICA, around: null });
  expect(mockPosition).toHaveBeenCalledTimes(1);
});

it('measures by the sites there are when the answer comes, not when it was asked for', async () => {
  let answer: (at: MapPoint | null) => void = () => {};
  mockPosition.mockReturnValue(new Promise((resolve) => (answer = resolve)));
  const { result, rerender } = await open({ ready: true, own: [], sites: [] });
  expect(result.current).toEqual({ region: null, around: null });
  await rerender({ ready: true, own: [], sites: QUARRIES });
  await act(async () => answer(PRAGUE));
  expect(result.current).toEqual({ region: aroundRegion(PRAGUE, QUARRIES), around: PRAGUE });
  expect(mockPosition).toHaveBeenCalledTimes(1);
});

it('drops an answer that comes after the diver has left, or after their dives did', async () => {
  let answer: (at: MapPoint | null) => void = () => {};
  mockPosition.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
  const left = await open({ ready: true, own: [], sites: QUARRIES });
  await left.unmount();
  await act(async () => answer(PRAGUE));
  expect(left.result.current.region).toBeNull();

  const { result, rerender } = await open({ ready: true, own: [], sites: QUARRIES });
  await rerender({ ready: true, own: [SPLIT], sites: QUARRIES });
  await act(async () => answer(PRAGUE));
  expect(result.current).toEqual({ region: regionFor([SPLIT]), around: null });
});
