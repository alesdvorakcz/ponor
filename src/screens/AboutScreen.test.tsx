// The package's own official Jest mock, imported first and named `mock...` for the
// babel-plugin-jest-hoist reason SettingsScreen.test.tsx records: this page asks the device for its
// insets, and has no SafeAreaProvider when rendered bare here.
import mockSafeAreaContext from 'react-native-safe-area-context/jest/mock';

import { act, cleanup, fireEvent, render, type RenderResult } from '@testing-library/react-native';

import { setActiveLanguage } from '../i18n';
import { makeStyles } from '../theme/styles';
import { openContactUrl } from '../platform/openContact';
import { openWebsite } from '../platform/openWebsite';
import AboutScreen from './AboutScreen';

jest.mock('react-native-safe-area-context', () => mockSafeAreaContext);
jest.mock('expo-router', () => ({
  router: { back: jest.fn(), canGoBack: jest.fn(() => true), replace: jest.fn(), push: jest.fn() },
}));
// The mail app is outside Ponor: "it was asked for" is all this page can promise about it.
jest.mock('../platform/openContact', () => ({
  ...jest.requireActual('../platform/openContact'),
  openContactUrl: jest.fn(async () => {}),
}));

jest.mock('../platform/openWebsite', () => ({ ...jest.requireActual('../platform/openWebsite'), openWebsite: jest.fn(async () => {}) }));

jest.mock('../platform/appVersion', () => ({ appVersion: () => '0.1.0 (18)' }));

afterEach(() => {
  cleanup();
  (openContactUrl as jest.Mock).mockClear();
  (openWebsite as jest.Mock).mockClear();
});

function textIn(t: RenderResult): string[] {
  return (t.root ? t.root.queryAll((n) => n.type === 'Text') : [])
    .flatMap((n) => n.children)
    .filter((c): c is string => typeof c === 'string');
}

// The page of Settings that Help (#57, §6.7) became (#163): the support address, and which Ponor this is (#23).
describe('About', () => {
  it('is titled About and draws no Help heading', async () => {
    const t = await render(<AboutScreen />);
    const lines = textIn(t);
    expect(lines).toContain('About');
    expect(lines).not.toContain('Help');
  });

  it('says what Contact us is for', async () => {
    const t = await render(<AboutScreen />);
    const lines = textIn(t);
    expect(lines.indexOf('Contact us')).toBeGreaterThan(lines.indexOf('About'));
    expect(lines).toContain('Questions, problems, or something in the catalogue that shouldn’t be there.');
  });

  it('shows the address and opens a mail to it', async () => {
    const t = await render(<AboutScreen />);
    expect(textIn(t)).toContain('support@ponor.app');
    const [row] = t.root?.queryAll((n) => n.props?.accessibilityLabel === 'Contact us, support@ponor.app') ?? [];
    await act(async () => {
      fireEvent.press(row!);
    });
    expect(openContactUrl).toHaveBeenCalledWith('mailto:support@ponor.app');
  });

  // The App Store wants the privacy policy inside the app, easy to find (#15). Its name and ↗ alone: the
  // address is not one to copy, as the mail's is (board b15, pick 1 A).
  it.each([
    ['en', 'Privacy', 'Open Privacy on the web', 'https://ponor.app/privacy', 'Version'],
    ['cs', 'Soukromí', 'Otevřít Soukromí na webu', 'https://ponor.app/cs/privacy', 'Verze'],
  ] as const)('leads to the privacy page in the app’s language (%s), before the version', async (language, label, said, address, version) => {
    setActiveLanguage(language);
    try {
      const t = await render(<AboutScreen />);
      const lines = textIn(t);
      expect(lines.slice(-3)).toEqual([label, version, '0.1.0 (18)']);
      const [row] = t.root!.queryAll((n) => n.props?.accessibilityRole === 'link');
      expect(row!.queryAll((n) => n.type === 'Text').map((n) => n.children)).toEqual([[label]]);
      // Its name alone does not say that the press leaves Ponor, and the ↗ is not read out (§0.6).
      expect(row!.props.accessibilityLabel).toBe(said);
      expect(row!.queryAll((n) => n.props?.testID === 'row-mark-out')).toHaveLength(1);
      await act(async () => {
        fireEvent.press(row!);
      });
      expect(openWebsite).toHaveBeenCalledTimes(1);
      expect(openWebsite).toHaveBeenCalledWith(address);
      await cleanup();
    } finally {
      setActiveLanguage('en');
    }
  });

  // What we ask for first when something went wrong (#23): nothing to press, but it can be copied.
  it('ends with the version and the build, which can be selected', async () => {
    const t = await render(<AboutScreen />);
    const lines = textIn(t);
    expect(lines.slice(-2)).toEqual(['Version', '0.1.0 (18)']);
    const [value] = t.root!.queryAll((n) => n.type === 'Text' && n.children[0] === '0.1.0 (18)');
    expect(value!.props.selectable).toBe(true);
    // A fact to read, so its name is muted as *Signed in as*'s is; ink is a row that does something.
    const styles = makeStyles('light');
    const [label] = t.root!.queryAll((n) => n.type === 'Text' && n.children[0] === 'Version');
    expect([label!.props.style].flat()).toContain(styles.formFieldLabel);
    // At a large text size the value moves under its name, as the row above's does (#163).
    expect([value!.parent!.props.style].flat()).toContain(styles.settingsValueEndWrap);
    expect([value!.parent!.parent!.props.style].flat()).toEqual(expect.arrayContaining([styles.formFieldRow, styles.settingsValueRow]));
  });

  // #57's Help row opens the mail app: it leaves Ponor, so it ends in ↗ as Location access does,
  // the address and the mark one trailing group so the mark stands after the value.
  it('ends Contact us in ↗, after the address', async () => {
    const t = await render(<AboutScreen />);
    const node = t.root!.queryAll((n) => n.props?.accessibilityLabel === 'Contact us, support@ponor.app')[0]!;
    const marks = (testID: string) => node.queryAll((n: any) => n.props?.testID === testID);
    const [mark] = marks('row-mark-out');
    expect(marks('row-mark-out')).toHaveLength(1);
    expect(marks('row-mark-page')).toHaveLength(0);
    const group = mark!.parent!;
    expect([group.props.style].flat()).toContain(makeStyles('light').settingsValueEnd);
    expect(group.children[group.children.length - 1]).toBe(mark);
    expect(group.queryAll((n: any) => n.type === 'Text').map((n: any) => n.props.children)).toEqual(['support@ponor.app']);
  });

  // At a large text size the row broke as *Conta / ct us* and *support@po / nor.app*, its ↗ off the
  // screen (#163's large-text pass): the row wraps, so the address and ↗ move under the label instead.
  it('moves the address and its ↗ under the label when they do not fit beside it', async () => {
    const t = await render(<AboutScreen />);
    const styles = makeStyles('light');
    const node = t.root!.queryAll((n) => n.props?.accessibilityLabel === 'Contact us, support@ponor.app')[0]!;
    const [mark] = node.queryAll((n: any) => n.props?.testID === 'row-mark-out');
    const group = mark!.parent!;
    expect([group.props.style].flat()).toContain(styles.settingsValueEndWrap);
    expect([group.parent!.props.style].flat()).toEqual(expect.arrayContaining([styles.formFieldRow, styles.settingsValueRow]));
    // Centred in the row's 48 floor while it is one line, as the row was before it could wrap.
    expect(styles.settingsValueRow).toEqual({ flexWrap: 'wrap', alignContent: 'center' });
    expect(styles.settingsValueEndWrap).toEqual({ marginLeft: 'auto' });
  });
});
