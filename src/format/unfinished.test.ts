import { setActiveLanguage } from '../i18n';
import { missingLine, missingSentence } from './unfinished';

afterEach(() => setActiveLanguage('en'));

describe('missingSentence', () => {
  it('names one missing basic in its short word', () => {
    expect(missingSentence(['site'])).toBe('Missing: site');
  });

  it('joins several with a comma, in the order given', () => {
    expect(missingSentence(['maxDepth', 'duration', 'endPressure'])).toBe('Missing: depth, duration, end pressure');
  });

  it('folds both pressures into one word', () => {
    expect(missingSentence(['site', 'startPressure', 'endPressure'])).toBe('Missing: site, pressures');
    expect(missingSentence(['startPressure', 'endPressure'])).toBe('Missing: pressures');
  });

  it('says the same in Czech', () => {
    setActiveLanguage('cs');
    expect(missingSentence(['site'])).toBe('Chybí: lokalita');
    expect(missingSentence(['maxDepth', 'startPressure', 'endPressure'])).toBe('Chybí: hloubka, tlaky');
  });
});

describe('missingLine', () => {
  it('uses the long words joined by a middot', () => {
    expect(missingLine(['maxDepth', 'duration', 'endPressure'])).toBe('max depth · duration · end pressure');
  });

  it('folds both pressures into one word', () => {
    expect(missingLine(['site', 'startPressure', 'endPressure'])).toBe('site · pressures');
  });

  it('says the same in Czech', () => {
    setActiveLanguage('cs');
    expect(missingLine(['maxDepth', 'duration'])).toBe('max. hloubka · doba');
  });
});
