// The package's own official Jest mock, imported first and named `mock...` for the
// babel-plugin-jest-hoist reason SettingsScreen.test.tsx records: this page asks the device for its
// insets, and has no SafeAreaProvider when rendered bare here.
import mockSafeAreaContext from 'react-native-safe-area-context/jest/mock';

import { act, cleanup, fireEvent, render, type RenderResult } from '@testing-library/react-native';

import { makeStyles } from '../theme/styles';
import { openContactUrl } from '../platform/openContact';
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

afterEach(() => {
  cleanup();
  (openContactUrl as jest.Mock).mockClear();
});

function textIn(t: RenderResult): string[] {
  return (t.root ? t.root.queryAll((n) => n.type === 'Text') : [])
    .flatMap((n) => n.children)
    .filter((c): c is string => typeof c === 'string');
}

// The page of Settings that Help (#57, §6.7) became (#163): one row, the support address.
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
    expect(group.props.style).toBe(makeStyles('light').settingsValueEnd);
    expect(group.children[group.children.length - 1]).toBe(mark);
    expect(group.queryAll((n: any) => n.type === 'Text').map((n: any) => n.props.children)).toEqual(['support@ponor.app']);
  });
});
