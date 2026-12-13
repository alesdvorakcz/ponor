import { act, render, screen } from '@testing-library/react-native';
import { useEffect } from 'react';
import { Text, useWindowDimensions } from 'react-native';

import { AppWindow } from './AppWindow';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ __esModule: true, default: jest.fn() }));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaProvider: ({ children }: { children: unknown }) => children }));
let mockCover: (covered: boolean) => void = () => {};
jest.mock('./AppRail', () => {
  const { Text: MockText } = jest.requireActual('react-native');
  return {
    AppRail: ({ rail, foldable, onCover }: { rail: string; foldable: boolean; onCover: (covered: boolean) => void }) => {
      mockCover = onCover;
      return <MockText>{`rail ${rail} ${String(foldable)}`}</MockText>;
    },
  };
});

const size = (width: number, height: number) =>
  (useWindowDimensions as jest.Mock).mockReturnValue({ width, height, scale: 2, fontScale: 1 });
const mounted = jest.fn();
const unmounted = jest.fn();
/** Every page there is, and a half-written dive with them. */
function Pages() {
  useEffect(() => {
    mounted();
    return unmounted;
  }, []);
  return <Text>pages</Text>;
}
const app = () => (
  <AppWindow scheme="dark">
    <Pages />
  </AppWindow>
);

beforeEach(() => jest.clearAllMocks());

describe('the window (#143)', () => {
  it('draws the rail beside the pages where there is one', async () => {
    size(1210, 834);
    await render(app());
    expect(screen.getByText('rail full true')).toBeTruthy();
    expect(screen.getByText('pages')).toBeTruthy();
  });

  it('is the pages alone on a phone', async () => {
    size(393, 852);
    await render(app());
    expect(screen.queryByText(/^rail/)).toBeNull();
    expect(screen.getByText('pages')).toBeTruthy();
  });

  it('keeps every page mounted while an iPad turns, both ways', async () => {
    size(1210, 834);
    const t = await render(app());
    size(834, 1210);
    await t.rerender(app());
    expect(screen.getByText('rail narrow false')).toBeTruthy();
    size(1210, 834);
    await t.rerender(app());
    expect(screen.getByText('rail full true')).toBeTruthy();
    expect([mounted.mock.calls.length, unmounted.mock.calls.length]).toEqual([1, 0]);
  });

  it('keeps every page mounted while a window is dragged down to a phone’s width', async () => {
    size(834, 1210);
    const t = await render(app());
    size(500, 1210);
    await t.rerender(app());
    expect(screen.queryByText(/^rail/)).toBeNull();
    expect([mounted.mock.calls.length, unmounted.mock.calls.length]).toEqual([1, 0]);
  });

  // The drawer lies over them: the Tab key and a screen reader must not go on reading underneath.
  it('takes the pages out of reach while the rail lies over them, and keeps them', async () => {
    size(834, 1210);
    await render(app());
    const pages = () => screen.getByTestId('app-pages', { includeHiddenElements: true });
    expect(pages().props.inert).toBeUndefined();
    await act(async () => mockCover(true));
    expect(pages().props.inert).toBe(true);
    await act(async () => mockCover(false));
    expect(pages().props.inert).toBeUndefined();
    expect([mounted.mock.calls.length, unmounted.mock.calls.length]).toEqual([1, 0]);
  });

  it('says where there is a fold to offer', async () => {
    size(1080, 810);
    await render(app());
    expect(screen.getByText('rail narrow false')).toBeTruthy();
  });
});
