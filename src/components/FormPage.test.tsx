import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { fireEvent, render, type RenderResult } from '@testing-library/react-native';
import { Platform, Text } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { useKeyboardShown } from '../hooks/useKeyboardShown';
import { makeStyles } from '../theme/styles';
import { FormField } from './FormField';
import { FormPage } from './FormPage';

jest.mock('../hooks/useKeyboardShown', () => ({ useKeyboardShown: jest.fn(() => false) }));
const keyboard = useKeyboardShown as jest.Mock;
afterEach(() => {
  keyboard.mockReturnValue(false);
  jest.restoreAllMocks();
});

const styles = makeStyles('light');
const at = async (shown: boolean, bottom = 34, children = <Text>last field</Text>) => {
  keyboard.mockReturnValue(shown);
  return render(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 402, height: 874 }, insets: { top: 62, left: 0, right: 0, bottom } }}>
      <FormPage
        scheme="light"
        top={<Text>way out</Text>}
        notice={<Text>it failed</Text>}
        footer={<Text>save</Text>}
        scrollStyle={styles.formScroll}
        contentStyle={styles.formScrollContent}
      >
        {children}
      </FormPage>
    </SafeAreaProvider>,
  );
};
const scroll = (t: RenderResult) => {
  const [found] = t.container.queryAll((n) => n.props.contentContainerStyle !== undefined);
  if (!found) throw new Error('no scroll');
  return found;
};
const wordsIn = (n: ReturnType<typeof scroll>) => n.queryAll((k) => k.type === 'Text').map((k) => k.children.join(''));
const footer = (t: RenderResult) => {
  const [found] = t.container.queryAll((n) => [n.props.style].flat(5).includes(styles.formFooter));
  if (!found) throw new Error('no footer');
  return found;
};

// The rule #154 settled: Save stands at the bottom of the screen, and is the page's last thing while
// the keyboard is up, so the form has the room over the keys.
it('stands the footer under the scroll while the keyboard is away', async () => {
  const t = await at(false);
  expect(wordsIn(scroll(t))).toEqual(['last field']);
  expect(wordsIn(footer(t))).toEqual(['save']);
});

it('puts the notice and the footer at the end of the page while the keyboard is up', async () => {
  const t = await at(true);
  expect(wordsIn(scroll(t))).toEqual(['last field', 'it failed', 'save']);
  expect([footer(t).props.style].flat(5)).toContain(styles.formFooterInPage);
});

// The pinned footer clears the home indicator; on the page the page's own end does.
it('spends the device’s inset only on the pinned footer', async () => {
  const padding = (t: RenderResult) =>
    ([footer(t).props.style].flat(5).filter(Boolean) as { paddingBottom?: number }[]).reduce<number | undefined>((was, s) => s.paddingBottom ?? was, undefined);
  expect(padding(await at(false, 34))).toBe(58);
  expect(padding(await at(false, 0))).toBe(24);
  expect(padding(await at(true, 34))).toBe(0);
});

it('closes the keyboard on a drag, and leaves it up for a press on a control', async () => {
  const t = await at(false);
  expect(scroll(t).props.keyboardDismissMode).toBe('on-drag');
  expect(scroll(t).props.keyboardShouldPersistTaps).toBe('handled');
});

// `react-native-web` answers `on-drag` on every scroll, the browser's own to a focused field included,
// and takes the focus out of it.
it('asks for no drag in a browser', async () => {
  jest.replaceProperty(Platform, 'OS', 'web');
  expect(scroll(await at(false)).props.keyboardDismissMode).toBe('none');
});

// On a small iPhone five names run under the bar. The drag that reaches the last of them used to close
// the keyboard, the field lost its focus, and the list went with it.
it('lets a drag scroll an open list of suggestions, and closes the keyboard again once it is gone', async () => {
  const names = (label: string, suggestions: { value: string; id: null }[]) => (
    <FormField label={label} value="" onChange={() => {}} scheme="light" suggestions={suggestions} />
  );
  const t = await at(
    true,
    34,
    <>
      {names('Buddy', [{ value: 'Petr', id: null }])}
      {names('Guide', [{ value: 'Ana', id: null }])}
      {names('Title', [])}
    </>,
  );
  const mode = () => scroll(t).props.keyboardDismissMode;
  expect(mode()).toBe('on-drag');
  await fireEvent(t.getByLabelText('Buddy'), 'focus');
  expect(mode()).toBe('none');
  // The old field's blur can come after the new one's focus.
  await fireEvent(t.getByLabelText('Guide'), 'focus');
  await fireEvent(t.getByLabelText('Buddy'), 'blur');
  expect(mode()).toBe('none');
  await fireEvent(t.getByLabelText('Guide'), 'blur');
  await fireEvent(t.getByLabelText('Title'), 'focus');
  expect(mode()).toBe('on-drag');
});

/**
 * **A page with a text field is a `FormPage`** (#154). The last rule about the keyboard was written
 * screen by screen, and the gear and certification pages never got it: their Save sat behind the keys
 * for a month. This reads the source, because such a page draws perfectly well until someone types.
 */
it('is the page of every screen with a text field', () => {
  const root = join(__dirname, '..');
  const sources = ['screens', 'components'].flatMap((dir) =>
    readdirSync(join(root, dir))
      .filter((file) => file.endsWith('.tsx') && !file.includes('.test.'))
      .map((file) => ({ file, text: readFileSync(join(root, dir, file), 'utf8') })),
  );
  const draws = (name: string) => sources.filter(({ text }) => new RegExp(`<${name}\\b`).test(text)).map(({ file }) => file);

  // The fields themselves, and the dive form's rows, which stand on its page.
  const PARTS = ['DiveFormGasFields.tsx', 'DiveFormOnThisDive.tsx', 'DiveFormTextField.tsx', 'WalkField.tsx'];
  const withFields = [...new Set([...draws('FormField'), ...draws('WalkField'), ...draws('ControlledTextField')])].filter((file) => !PARTS.includes(file));
  expect(withFields.length).toBeGreaterThan(6);
  const pages = draws('FormPage');
  expect(withFields.filter((file) => !pages.includes(file))).toEqual([]);

  // The footer ends the page while the keyboard is up, and leaves the clearance under it to the page
  // (`formFooterInPage`), so a page with a footer has some.
  const contents = sources
    .filter(({ file, text }) => pages.includes(file) && /\bfooter=/.test(text))
    .map(({ file, text }) => [file, /contentStyle=\{styles\.(\w+)\}/.exec(text)?.[1]] as const);
  expect(contents.length).toBeGreaterThan(5);
  const bottom = (name: string | undefined) => (styles[name as keyof typeof styles] as { paddingBottom?: number } | undefined)?.paddingBottom ?? 0;
  expect(contents.filter(([, name]) => bottom(name) < 20)).toEqual([]);

  // The search pages lift a field of their own; nothing else answers the keyboard by itself.
  const SEARCHES = ['DiveCentersScreen.tsx', 'DiveSitesScreen.tsx', 'PlacePickerScreen.tsx', 'SearchScreen.tsx'];
  expect(draws('KeyboardAvoidingView').filter((file) => !SEARCHES.includes(file))).toEqual(['FormPage.tsx']);
});
