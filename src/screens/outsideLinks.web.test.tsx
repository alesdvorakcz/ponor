// What a browser is given for the app's rows that lead out of it (#15): the browser's twin of
// `outsideLink`, under the screens themselves, since Jest would otherwise take the phone's.
import mockSafeAreaContext from 'react-native-safe-area-context/jest/mock';

import { cleanup, render, type RenderResult } from '@testing-library/react-native';

import { SourcesSection } from '../components/site/SourcesSection';
import { setActiveLanguage } from '../i18n';
import { makeStyles } from '../theme/styles';
import AboutScreen from './AboutScreen';

jest.mock('react-native-safe-area-context', () => mockSafeAreaContext);
jest.mock('../platform/outsideLink', () => jest.requireActual('../platform/outsideLink.web'));
jest.mock('../platform/appVersion', () => ({ appVersion: () => '0.1.0 (18)' }));
jest.mock('expo-router', () => ({
  router: { back: jest.fn(), canGoBack: jest.fn(() => true), replace: jest.fn(), push: jest.fn() },
}));

const links = (t: RenderResult) =>
  t.root!.queryAll((n) => n.props?.accessibilityRole === 'link').map((n) => [n.props.href, n.props.hrefAttrs?.target]);

afterEach(async () => {
  await cleanup();
  setActiveLanguage('en');
});

describe('the rows that lead out of the app, in a browser', () => {
  it.each([
    ['en', 'https://ponor.app/privacy'],
    ['cs', 'https://ponor.app/cs/privacy'],
  ] as const)('About’s Privacy is a real link to the page in %s', async (language, address) => {
    setActiveLanguage(language);
    expect(links(await render(<AboutScreen />))).toEqual([[address, '_blank']]);
  });

  it('a site’s source is one too', async () => {
    const source = { n: 1, kind: 'article', url: 'https://wrecks.example/1', title: 'A wreck', publisher: null, readAt: '2026-12-01' };
    const t = await render(<SourcesSection sources={[source]} credit={[]} styles={makeStyles('light')} scheme="light" />);
    expect(links(t)).toEqual([['https://wrecks.example/1', '_blank']]);
  });
});
