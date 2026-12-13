import { render } from '@testing-library/react-native';

import { setActiveLanguage } from '../i18n';
import { unexpectedGraphics } from '../testing/unexpectedGraphics';
import { StartPage } from './StartPage';

// #151, frame 5 of the canvas's strip 9: the web app's start, which drew nothing before.
describe('StartPage (#151)', () => {
  afterEach(() => setActiveLanguage('en'));

  it('says the logbook is opening, beside the turning ring, under the mark’s word', async () => {
    const t = await render(<StartPage scheme="light" />);
    expect(t.getByText('Ponor')).toBeTruthy();
    expect(t.getByText('Opening your logbook…')).toBeTruthy();
    expect(t.getAllByTestId('busy-ring')).toHaveLength(1);
  });

  it('says it in Czech', async () => {
    setActiveLanguage('cs');
    const t = await render(<StartPage scheme="dark" />);
    expect(t.getByText('Otevírám váš deník…')).toBeTruthy();
  });

  // `useColorScheme()` reports light under Jest, and the ring reads it itself; the page takes the
  // scheme it is given. The light sheet is the one both rendered with here.
  it('draws nothing but the ring, in the theme’s own ink', async () => {
    const t = await render(<StartPage scheme="light" />);
    expect(unexpectedGraphics(t, 'light')).toEqual([]);
  });
});
