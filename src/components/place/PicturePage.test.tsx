import mockSafeAreaContext from 'react-native-safe-area-context/jest/mock';

import { fireEvent, render, screen } from '@testing-library/react-native';
import { StatusBar } from 'expo-status-bar';
import { StyleSheet, Text } from 'react-native';

import { type ShownPicture } from '../../hooks/useSitePicture';
import { useWindowLayout } from '../../hooks/useWideLayout';
import { openWebsite } from '../../platform/openWebsite';
import { makeStyles } from '../../theme/styles';
import { PicturePage, type BarGround } from './PicturePage';

jest.mock('react-native-safe-area-context', () => mockSafeAreaContext);
jest.mock('expo-router', () => ({ useIsFocused: jest.fn(() => true) }));
jest.mock('expo-status-bar', () => ({ StatusBar: jest.fn(() => null) }));
jest.mock('../../hooks/useWideLayout', () => ({ ...jest.requireActual('../../hooks/useWideLayout'), useWindowLayout: jest.fn() }));
jest.mock('../../platform/openWebsite', () => ({ ...jest.requireActual('../../platform/openWebsite'), openWebsite: jest.fn() }));

const windowed = useWindowLayout as jest.Mock;
const focused = jest.requireMock('expo-router').useIsFocused as jest.Mock;
const PHONE = { wide: false, rail: 'none', pane: 393 };
const TABLET = { wide: true, rail: 'full', pane: 960 };
const styles = makeStyles('light');

const shown = (over: Partial<ShownPicture> = {}): ShownPicture => ({
  picture: {
    file: 'buffalo.webp', width: 1320, height: 1360, top: 370, preview: 'UklGRg==', kind: 'model', year: 2007, author: 'Peripitus',
    licence: 'CC BY-SA 4.0', licenceUrl: 'https://creativecommons.org/licenses/by-sa/4.0/', source: 'https://commons.wikimedia.org/wiki/File:Buffalo.jpg',
  },
  uri: 'file:///buffalo.webp',
  failed: false,
  ...over,
});
const page = (picture: ShownPicture | null) =>
  render(
    <PicturePage
      shown={picture}
      name="HMS Buffalo"
      scheme="light"
      bar={({ scheme, overPicture }: BarGround) => <Text>{`bar ${scheme} ${overPicture ? 'over the picture' : 'on the page'}`}</Text>}
      scrollStyle={null}
      contentStyle={null}
      foot={<Text>foot</Text>}
    >
      <Text>HMS Buffalo</Text>
    </PicturePage>,
  );
const images = () => screen.container.queryAll((node) => node.type === 'Image').map((node) => node.props.source.uri ?? node.props.source[0]?.uri);

beforeEach(() => {
  jest.clearAllMocks();
  windowed.mockReturnValue(PHONE);
  focused.mockReturnValue(true);
});

describe('a page with a picture (#267)', () => {
  it('draws the kept file with its credit, the bar and the phone’s clock light over it', async () => {
    await page(shown());
    expect(images()).toEqual(['file:///buffalo.webp']);
    expect(screen.getByText('Model of the ship · 2007 · Peripitus · CC BY-SA 4.0')).toBeTruthy();
    expect(screen.getByText('bar dark over the picture')).toBeTruthy();
    expect(StatusBar).toHaveBeenCalledWith(expect.objectContaining({ style: 'light' }), undefined);
  });

  it('leaves the clock alone while another page is in front', async () => {
    focused.mockReturnValue(false);
    await page(shown());
    expect(StatusBar).not.toHaveBeenCalled();
  });

  it('keeps the whole picture’s height before the file is there, with the preview in it', async () => {
    await page(shown({ uri: null }));
    expect(images()).toEqual(['data:image/webp;base64,UklGRg==']);
    const ratios = screen.container.queryAll((node) => node.type === 'View').map((node) => (StyleSheet.flatten(node.props.style) as { aspectRatio?: number } | undefined)?.aspectRatio);
    expect(ratios).toContain(1320 / (1360 - 370));
    expect(screen.queryByText(/couldn’t be loaded/)).toBeNull();
  });

  it('says so when it cannot be had, and keeps the preview and the credit', async () => {
    await page(shown({ uri: null, failed: true }));
    expect(screen.getByText('The picture couldn’t be loaded right now.')).toBeTruthy();
    expect(images()).toEqual(['data:image/webp;base64,UklGRg==']);
    expect(screen.getByText(/Peripitus/)).toBeTruthy();
  });

  it('gives the bar the page’s ground once the picture has gone from under it, and takes it back', async () => {
    await page(shown());
    const [ground] = screen.container.queryAll((node) => (StyleSheet.flatten(node.props.style) as { backgroundColor?: string } | undefined)?.backgroundColor === styles.picture.backgroundColor);
    await fireEvent(ground!, 'layout', { nativeEvent: { layout: { height: 400 } } });
    const scrolled = (y: number) => fireEvent.scroll(screen.container.queryAll((node) => node.type === 'RCTScrollView')[0]!, { nativeEvent: { contentOffset: { x: 0, y } } });
    await scrolled(200);
    expect(screen.getByText('bar dark over the picture')).toBeTruthy();
    await scrolled(390);
    expect(screen.getByText('bar light on the page')).toBeTruthy();
    await scrolled(0);
    expect(screen.getByText('bar dark over the picture')).toBeTruthy();
  });

  it('says whose it is, with the licence and the original as links', async () => {
    await page(shown());
    await fireEvent.press(screen.getByLabelText('Picture of HMS Buffalo. Model of the ship · 2007 · Peripitus · CC BY-SA 4.0'));
    for (const line of ['Model of the ship', 'Peripitus', 'author · 2007', 'Ponor made it smaller and continued its top edge under the bar.']) expect(screen.getByText(line)).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('CC BY-SA 4.0, licence'));
    expect(openWebsite).toHaveBeenLastCalledWith('https://creativecommons.org/licenses/by-sa/4.0/');
    await fireEvent.press(screen.getByLabelText('Wikimedia Commons, the original, in full size'));
    expect(openWebsite).toHaveBeenLastCalledWith('https://commons.wikimedia.org/wiki/File:Buffalo.jpg');
  });

  it('is a card in the page’s column beside the rail, under a bar of the page’s own', async () => {
    windowed.mockReturnValue(TABLET);
    await page(shown());
    expect(screen.getByText('bar light on the page')).toBeTruthy();
    expect(StatusBar).not.toHaveBeenCalled();
    const card = screen.container.queryAll((node) => [node.props.style].flat(3).includes(styles.pictureCard));
    expect(card).toHaveLength(1);
  });
});

it('lays a page without a picture out as before', async () => {
  await page(null);
  expect(images()).toEqual([]);
  expect(screen.getByText('bar light on the page')).toBeTruthy();
  expect(screen.getByText('foot')).toBeTruthy();
  expect(StatusBar).not.toHaveBeenCalled();
});

