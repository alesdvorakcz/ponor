import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import mockSafeAreaContext from 'react-native-safe-area-context/jest/mock';

import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useWindowLayout } from '../hooks/useWideLayout';
import { PairingSheet } from '../screens/AddProfileGas';
import { makeStyles } from '../theme/styles';
import { ActionsSheet } from './ActionsSheet';
import { ConfirmSheet } from './ConfirmSheet';
import { InfoSheetProvider, useInfoSheet } from './InfoSheet';
import { MapLayersSheet } from './MapLayersSheet';
import { PictureSheet } from './place/PictureSheet';

jest.mock('react-native-safe-area-context', () => mockSafeAreaContext);
jest.mock('../hooks/useWideLayout', () => ({ ...jest.requireActual('../hooks/useWideLayout'), useWindowLayout: jest.fn() }));

const windowed = useWindowLayout as jest.Mock;
/** An iPad held upright: not wide enough for a list beside a dive, and no phone either. */
const UPRIGHT = { wide: false, rail: 'narrow', pane: 762 };
const PHONE = { wide: false, rail: 'none', pane: 393 };
const styles = makeStyles('dark');
const nothing = () => {};
const PICTURE = { file: 'a.webp', width: 4, height: 4, top: 1, preview: null, kind: 'model', year: 2007, author: 'Peripitus', licence: 'CC BY-SA 4.0', licenceUrl: 'https://creativecommons.org/licenses/by-sa/4.0/', source: 'https://commons.wikimedia.org/wiki/File:A.jpg' };

function Explained() {
  const { open } = useInfoSheet();
  return <Pressable accessibilityRole="button" accessibilityLabel="explain" onPress={() => open({ kind: 'field', key: 'timeIn' })} />;
}

/** Every sheet the app has, open. */
const SHEETS: [string, () => Promise<unknown>][] = [
  ['a record’s ⋯', async () => render(<ActionsSheet scheme="dark" visible title="Vis" actions={[{ key: 'a', label: 'Delete dive', glyph: { ios: 'trash', android: 'delete' }, onPress: nothing }]} onClose={nothing} />)],
  ['whose a picture is', async () => render(<PictureSheet scheme="dark" visible plain={false} picture={PICTURE} onClose={nothing} />)],
  ['a question with one act', async () => render(<ConfirmSheet scheme="dark" visible line="Divers will see it." actions={[{ key: 'share', label: 'Share', onAction: nothing }]} onClose={nothing} />)],
  ['what the map shows', async () => render(<MapLayersSheet scheme="dark" visible rows={[{ key: 'dives', glyph: <Text>g</Text>, name: 'Your dives', meta: null, label: 'Your dives', on: true, onPress: nothing } as never]} onClose={nothing} />)],
  ['the pairing of a gas', async () => render(<PairingSheet gas={0} tanks={[]} gases={[{} as never]} pairing={['leave' as never]} styles={styles} onPick={nothing} onClose={nothing} />)],
  [
    'a field’s explanation',
    async () => {
      await render(
        <InfoSheetProvider scheme="dark">
          <View>
            <Explained />
          </View>
        </InfoSheetProvider>,
      );
      await act(async () => fireEvent.press(screen.getByLabelText('explain')));
    },
  ],
];

/** The sheet itself: the view a screen reader is kept inside. */
function frame() {
  const [node] = screen.container.queryAll((n) => n.props.accessibilityViewIsModal === true);
  if (node === undefined) throw new Error('no sheet is open');
  return StyleSheet.flatten(node.props.style as never) as Record<string, unknown>;
}

describe.each(SHEETS)('%s (#143)', (_name, open) => {
  it('is a card in the middle of any window with the rail', async () => {
    windowed.mockReturnValue(UPRIGHT);
    await open();
    expect(frame()).toMatchObject({
      position: 'absolute',
      width: 400,
      left: '50%',
      bottom: '50%',
      right: 'auto',
      transform: [{ translateX: -200 }, { translateY: '50%' }],
    });
  });

  it('is the phone’s sheet along the bottom of any other', async () => {
    windowed.mockReturnValue(PHONE);
    await open();
    expect(frame()).toMatchObject({ left: 8, right: 8 });
    expect(frame().width).toBeUndefined();
    expect(frame().transform).toBeUndefined();
  });
});

// A sheet added later would run the width of a laptop and nothing would say so.
it('covers every sheet the app raises', () => {
  const root = join(__dirname, '..');
  const raising = readdirSync(root, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.tsx') && !file.includes('.test.'))
    .filter((file) => /<Modal\b/.test(readFileSync(join(root, file), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '')));
  expect(raising).toHaveLength(SHEETS.length);
  for (const file of raising) expect([file, readFileSync(join(root, file), 'utf8').includes('useSheetCard(')]).toEqual([file, true]);
});
