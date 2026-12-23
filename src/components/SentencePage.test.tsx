import { render } from '@testing-library/react-native';

import { t as say, setActiveLanguage } from '../i18n';
import { SentencePage } from './SentencePage';

// The page an older version of the web app shows over a logbook a newer one has had (#142).
describe('SentencePage', () => {
  afterEach(() => setActiveLanguage('en'));

  it.each([
    ['en', 'A newer version of Ponor has already opened this logbook. Try reloading the page in a few minutes.'],
    ['cs', 'Tento deník už otevřela novější verze Ponoru. Zkuste stránku načíst znovu za pár minut.'],
  ] as const)('says that a newer version has the logbook (%s)', async (language, sentence) => {
    setActiveLanguage(language);
    const t = await render(<SentencePage scheme="light" sentence={say('unreadable.newerVersion')} />);
    expect(t.getByText(sentence)).toBeTruthy();
  });
});
