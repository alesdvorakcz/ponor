import { setActiveLanguage } from '../i18n';
import { NO_FIGURES } from '../testing/reviewFixtures';
import { diversCurrent, diversVisibility, diversWater } from './diversFigures';

afterEach(() => setActiveLanguage('en'));

describe('what the divers’ dives come to', () => {
  it('gives the metres before the judged word, in the reader’s units', () => {
    const both = { ...NO_FIGURES, visibilityM: { low: 12, high: 28, dives: 18 }, visibility: { value: 'high' as const, dives: 30 } };
    expect(diversVisibility(both, 'metric')).toEqual({ beside: 'divers: 12–28 m · 18 dives', alone: '12–28 m', from: 'from divers · 18 dives' });
    expect(diversVisibility(both, 'imperial')?.alone).toBe('39–92 ft');
    expect(diversVisibility({ ...both, visibilityM: null }, 'metric')).toEqual({ beside: 'divers: mostly high · 30 dives', alone: 'Mostly high', from: 'from divers · 30 dives' });
  });

  it('words a level, none included, and the water', () => {
    expect(diversCurrent({ ...NO_FIGURES, current: { value: 0, dives: 3 } })?.beside).toBe('divers: mostly none · 3 dives');
    expect(diversWater({ ...NO_FIGURES, waterTempC: { low: 14, high: 26, dives: 74 } }, 'metric')?.beside).toBe('divers: 14–26 °C · 74 dives');
  });

  it('says nothing for what is missing, or for a value this build has no words for', () => {
    expect([diversVisibility(NO_FIGURES, 'metric'), diversCurrent(NO_FIGURES), diversWater(NO_FIGURES, 'metric')]).toEqual([null, null, null]);
    expect(diversCurrent({ ...NO_FIGURES, current: { value: 7, dives: 3 } })).toBeNull();
    expect(diversVisibility({ ...NO_FIGURES, visibility: { value: 'superb' as never, dives: 3 } }, 'metric')).toBeNull();
  });

  it('counts dives in Czech', () => {
    setActiveLanguage('cs');
    expect(diversCurrent({ ...NO_FIGURES, current: { value: 1, dives: 61 } })?.beside).toBe('potápěči: většinou slabý · 61 ponorů');
    expect(diversCurrent({ ...NO_FIGURES, current: { value: 1, dives: 3 } })?.from).toBe('od potápěčů · 3 ponory');
  });
});
