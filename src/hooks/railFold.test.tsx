import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Pressable, Text, useWindowDimensions } from 'react-native';

import { setRailFolded } from '../db/settings';
import { useStoredRailFold } from '../db/useStoredRailFold';
import { RailFoldProvider, useRailFold } from './railFold';
import { useWindowLayout } from './useWideLayout';

jest.mock('../db/client', () => ({ db: 'the app’s database' }));
jest.mock('../db/settings', () => ({ setRailFolded: jest.fn() }));
jest.mock('../db/useStoredRailFold', () => ({ useStoredRailFold: jest.fn() }));
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ __esModule: true, default: jest.fn() }));

const stored = (answer: boolean | undefined) => (useStoredRailFold as jest.Mock).mockReturnValue(answer);

/** Two readers, as the app has: the rail itself, and a page asking how wide it is. */
function Page() {
  const { rail, pane } = useWindowLayout();
  return <Text>{`${rail} ${String(pane)}`}</Text>;
}
function Control() {
  const { folded, toggle } = useRailFold();
  return <Pressable accessibilityRole="button" accessibilityLabel={folded ? 'unfold' : 'fold'} onPress={toggle} />;
}
const app = () =>
  render(
    <RailFoldProvider waiting={<Text>waiting</Text>}>
      <Control />
      <Page />
    </RailFoldProvider>,
  );

beforeEach(() => {
  jest.clearAllMocks();
  (useWindowDimensions as jest.Mock).mockReturnValue({ width: 1210, height: 834, scale: 2, fontScale: 1 });
  (setRailFolded as jest.Mock).mockResolvedValue(undefined);
  stored(false);
});

describe('folding the rail by hand (#143)', () => {
  it('gives its width to the page, at once and for every reader', async () => {
    await app();
    expect(screen.getByText('full 990')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'fold' }));
    expect(screen.getByText('narrow 1138')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'unfold' }));
    expect(screen.getByText('full 990')).toBeTruthy();
    expect((setRailFolded as jest.Mock).mock.calls).toEqual([['the app’s database', true], ['the app’s database', false]]);
  });

  it('opens as it was left', async () => {
    stored(true);
    await app();
    expect(screen.getByText('narrow 1138')).toBeTruthy();
  });

  // The rail must not open wide and fold itself a moment later: nothing is drawn until the answer.
  it('waits for the stored answer', async () => {
    stored(undefined);
    const t = await app();
    expect(screen.getByText('waiting')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
    stored(true);
    await t.rerender(
      <RailFoldProvider waiting={<Text>waiting</Text>}>
        <Control />
        <Page />
      </RailFoldProvider>,
    );
    expect(screen.getByText('narrow 1138')).toBeTruthy();
  });

  // Found on an iPad: drawing a list and a dive again takes longer than a frame, and the rail waited
  // for it. It sets out by itself and the page follows, drawn once and not twice.
  it('is heard by the rail first and by the page after it', async () => {
    const heard: string[] = [];
    const Rail = () => {
      heard.push(`rail ${String(useRailFold().folded)}`);
      return <Control />;
    };
    const Pages = () => {
      heard.push(`page ${useWindowLayout().rail}`);
      return null;
    };
    const tree = () => (
      <RailFoldProvider waiting={null}>
        <Rail />
        <Pages />
      </RailFoldProvider>
    );
    await render(tree());
    heard.length = 0;
    await fireEvent.press(screen.getByRole('button', { name: 'fold' }));
    expect(heard).toEqual(['rail true', 'page narrow']);
  });

  it('is never heard the old way first when the app opens folded', async () => {
    const heard: string[] = [];
    const Pages = () => {
      heard.push(useWindowLayout().rail);
      return null;
    };
    const tree = () => (
      <RailFoldProvider waiting={null}>
        <Pages />
      </RailFoldProvider>
    );
    stored(undefined);
    const t = await render(tree());
    stored(true);
    await t.rerender(tree());
    expect(new Set(heard)).toEqual(new Set(['narrow']));
  });

  // A phone's start must not wait for a choice it has no use for, and once the app is on screen
  // nothing takes it off: a window dragged wider before the read answered keeps every page.
  it('waits for nothing where there is no fold to offer, and never takes the app back', async () => {
    (useWindowDimensions as jest.Mock).mockReturnValue({ width: 393, height: 852, scale: 3, fontScale: 1 });
    stored(undefined);
    const t = await app();
    expect(screen.getByText('none 393')).toBeTruthy();
    (useWindowDimensions as jest.Mock).mockReturnValue({ width: 1210, height: 834, scale: 2, fontScale: 1 });
    await t.rerender(
      <RailFoldProvider waiting={<Text>waiting</Text>}>
        <Control />
        <Page />
      </RailFoldProvider>,
    );
    expect(screen.getByText('full 990')).toBeTruthy();
  });

  it('still folds when the choice cannot be stored', async () => {
    (setRailFolded as jest.Mock).mockRejectedValue(new Error('disk'));
    await app();
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'fold' })));
    expect(screen.getByText('narrow 1138')).toBeTruthy();
  });

  // Under 1,100 there is nothing to choose, and the choice waits for a window that has room.
  it('means nothing where the full rail does not fit', async () => {
    (useWindowDimensions as jest.Mock).mockReturnValue({ width: 1080, height: 810, scale: 2, fontScale: 1 });
    stored(false);
    await app();
    expect(screen.getByText('narrow 1008')).toBeTruthy();
  });
});

// A screen rendered by itself, as every screen's own suite does.
it('is open where nothing provides it', async () => {
  await render(<Page />);
  expect(screen.getByText('full 990')).toBeTruthy();
});
