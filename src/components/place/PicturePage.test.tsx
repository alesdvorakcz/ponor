import mockSafeAreaContext from 'react-native-safe-area-context/jest/mock';

import { fireEvent, render, screen } from '@testing-library/react-native';
import { StatusBar } from 'expo-status-bar';
import { Platform, StyleSheet, Text } from 'react-native';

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
  plain: false,
  uri: 'file:///buffalo.webp',
  failed: false,
  onUnreadable: jest.fn(),
  ...over,
});
const pageOf = (picture: ShownPicture | null) => (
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
    </PicturePage>
);
const page = (picture: ShownPicture | null) => render(pageOf(picture));
const PREVIEW = 'data:image/webp;base64,UklGRg==';
const barGround = () => screen.container.queryAll((node) => [node.props.style].flat(3).includes(styles.pictureBarGround));
/** Every picture drawn, the bar's ground first and then the page's own. */
const images = () => screen.container.queryAll((node) => node.type === 'Image').map((node) => node.props.source.uri ?? node.props.source[0]?.uri);

beforeEach(() => {
  jest.clearAllMocks();
  windowed.mockReturnValue(PHONE);
  focused.mockReturnValue(true);
});

describe('a page with a picture (#267)', () => {
  it('draws the kept file with its credit, the bar and the phone’s clock light over it', async () => {
    await page(shown());
    // The preview stays under the file, which the phone still has to read and draw.
    expect(images()).toEqual([PREVIEW, 'file:///buffalo.webp', PREVIEW, 'file:///buffalo.webp']);
    expect(screen.getByText('Model of the ship · 2007 · Peripitus · CC BY-SA 4.0')).toBeTruthy();
    expect(screen.getByText('bar dark over the picture')).toBeTruthy();
    expect(StatusBar).toHaveBeenCalledWith(expect.objectContaining({ style: 'light' }), undefined);
  });

  // Tab brings a row to the top of what scrolls, and on this page that is behind the bar: *Show on map* was all under it.
  it('keeps what Tab brings into view clear of the bar, in a browser', async () => {
    const scroller = () => (StyleSheet.flatten(screen.container.queryAll((node) => node.type === 'RCTScrollView').at(0)!.props.style) ?? {}) as Record<string, unknown>;
    await page(shown());
    expect(scroller()).not.toHaveProperty('scrollPaddingTop');
    const web = jest.replaceProperty(Platform, 'OS', 'web');
    await page(shown());
    expect(scroller().scrollPaddingTop).toBe(StyleSheet.flatten(barGround().at(0)?.props.style).paddingTop);
    web.restore();
  });

  it('leaves the clock alone while another page is in front', async () => {
    focused.mockReturnValue(false);
    await page(shown());
    expect(StatusBar).not.toHaveBeenCalled();
  });

  it('keeps the whole picture’s height before the file is there, with the preview in it', async () => {
    await page(shown({ uri: null }));
    expect(images()).toEqual([PREVIEW, PREVIEW]);
    const ratios = screen.container.queryAll((node) => node.type === 'View').map((node) => (StyleSheet.flatten(node.props.style) as { aspectRatio?: number } | undefined)?.aspectRatio);
    expect(ratios).toContain(1320 / (1360 - 370));
    expect(screen.queryByText(/couldn’t be loaded/)).toBeNull();
  });

  it('says so when it cannot be had, and keeps the preview and the credit', async () => {
    await page(shown({ uri: null, failed: true }));
    expect(screen.getByText('The picture couldn’t be loaded right now.')).toBeTruthy();
    expect(images()).toEqual([PREVIEW, PREVIEW]);
    expect(screen.getByText(/Peripitus/)).toBeTruthy();
    // A label takes the place of every word inside what it names, so the sentence is in it.
    expect(screen.getByRole('button', { name: /CC BY-SA 4\.0\. The picture couldn’t be loaded right now\.$/ })).toBeTruthy();
  });

  it('hands back a file it cannot draw', async () => {
    const onUnreadable = jest.fn();
    await page(shown({ onUnreadable }));
    await fireEvent(screen.container.queryAll((node) => node.type === 'Image').at(-1)!, 'error');
    expect(onUnreadable).toHaveBeenCalled();
  });

  it('comes after the bar in the order it is read', async () => {
    await page(shown());
    expect(screen.container.queryAll((node) => node.type === 'Text').map((node) => node.children[0])).toEqual(['bar dark over the picture', 'Model of the ship · 2007 · Peripitus · CC BY-SA 4.0', 'HMS Buffalo', 'foot']);
  });

  it('gives the bar the page’s ground once the picture has gone from under it, and takes it back', async () => {
    await page(shown());
    const [ground] = screen.container.queryAll((node) => [node.props.style].flat(3).includes(styles.picture));
    await fireEvent(ground!, 'layout', { nativeEvent: { layout: { height: 400 } } });
    const scrolled = (y: number) => fireEvent.scroll(screen.container.queryAll((node) => node.type === 'RCTScrollView')[0]!, { nativeEvent: { contentOffset: { x: 0, y } } });
    await scrolled(200);
    expect(screen.getByText('bar dark over the picture')).toBeTruthy();
    // The dark top stands still behind the bar while there is a picture under it, and goes with it.
    expect(barGround()).toHaveLength(1);
    await scrolled(390);
    expect(screen.getByText('bar light on the page')).toBeTruthy();
    expect(barGround()).toHaveLength(0);
    await scrolled(0);
    expect(screen.getByText('bar dark over the picture')).toBeTruthy();
  });

  it('knows where the page stands when a window is made narrow under it', async () => {
    const scrolled = (y: number) => fireEvent.scroll(screen.container.queryAll((node) => node.type === 'RCTScrollView')[0]!, { nativeEvent: { contentOffset: { x: 0, y } } });
    windowed.mockReturnValue(TABLET);
    const { rerender } = await page(shown());
    await scrolled(2000);
    windowed.mockReturnValue(PHONE);
    await rerender(pageOf(shown()));
    const [ground] = screen.container.queryAll((node) => [node.props.style].flat(3).includes(styles.picture));
    await fireEvent(ground!, 'layout', { nativeEvent: { layout: { height: 400 } } });
    expect(screen.getByText('bar light on the page')).toBeTruthy();
  });

  it('says whose it is, with the licence and the original as links', async () => {
    await page(shown());
    await fireEvent.press(screen.getByLabelText('Picture of HMS Buffalo. Model of the ship · 2007 · Peripitus · CC BY-SA 4.0'));
    for (const line of ['Model of the ship', 'Peripitus', 'author · 2007', 'Ponor ran the picture’s top edge on under the bar. Where needed, it also made the picture smaller and trimmed its edges.']) expect(screen.getByText(line)).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('CC BY-SA 4.0, licence'));
    expect(openWebsite).toHaveBeenLastCalledWith('https://creativecommons.org/licenses/by-sa/4.0/');
    await fireEvent.press(screen.getByLabelText('Wikimedia Commons, the original, in full size'));
    expect(openWebsite).toHaveBeenLastCalledWith('https://commons.wikimedia.org/wiki/File:Buffalo.jpg');
  });

  it('calls an original that is not on Wikimedia Commons by where it is', async () => {
    const source = 'https://ian.umces.edu/media-library/cave/';
    await page(shown({ picture: { ...shown().picture, source } }));
    await fireEvent.press(screen.getByLabelText(/^Picture of HMS Buffalo\./));
    expect(screen.queryByText('Wikimedia Commons')).toBeNull();
    await fireEvent.press(screen.getByLabelText('ian.umces.edu, the original, in full size'));
    expect(openWebsite).toHaveBeenLastCalledWith(source);
  });

  it('does not say of a card’s picture that its top runs on under the bar', async () => {
    windowed.mockReturnValue(TABLET);
    await page(shown({ plain: true }));
    await fireEvent.press(screen.getByLabelText(/^Picture of HMS Buffalo/));
    expect(screen.getByText('Where needed, Ponor made the picture smaller and trimmed its edges.')).toBeTruthy();
    expect(screen.queryByText(/under the bar/)).toBeNull();
  });

  it('lays the plain file of a card on the picture’s own shape, and the preview, which has the blurred top, as on a phone', async () => {
    windowed.mockReturnValue(TABLET);
    await page(shown({ plain: true, uri: 'https://ponor.app/photos/buffalo-plain.webp' }));
    const shapes = screen.container.queryAll((node) => node.type === 'Image').map((node) => StyleSheet.flatten(node.props.style).aspectRatio);
    expect(shapes).toEqual([1320 / 1360, 1320 / 990]);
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

