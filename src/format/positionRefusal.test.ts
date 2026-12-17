import { Platform } from 'react-native';

import { setActiveLanguage } from '../i18n';
import { COARSEST_USABLE_FIX_M, POSITION_REFUSALS } from '../platform/location';
import { positionRefusalSentence, roughPositionRefusalSentence } from './positionRefusal';

afterEach(() => {
  setActiveLanguage('en');
});

// Every refusal the device can give has its own sentence — a refusal with none would be a control that
// went quiet — and no two of them say the same thing.
it('says something different for every way of failing to get a pin', () => {
  const sentences = POSITION_REFUSALS.map(positionRefusalSentence);
  for (const sentence of sentences) expect(sentence.length).toBeGreaterThan(0);
  expect(new Set(sentences).size).toBe(POSITION_REFUSALS.length);
});

// The threshold comes from the one place that owns it, not from a figure retyped in the sentence.
it('names the threshold a rough fix missed', () => {
  expect(positionRefusalSentence('imprecise')).toContain(`${String(COARSEST_USABLE_FIX_M)} m`);
});

it('speaks the language the app is in', () => {
  const english = positionRefusalSentence('denied');
  setActiveLanguage('cs');
  expect(positionRefusalSentence('denied')).not.toBe(english);
});

// A pin that was refused sends the diver to the switch too: the browser has no Settings (#161).
it('sends a refused pin to the browser on the web, and to Settings on a phone', () => {
  expect(positionRefusalSentence('denied')).toContain('the device’s Settings');
  const os = jest.replaceProperty(Platform, 'OS', 'web');
  try {
    expect(positionRefusalSentence('denied')).toBe(
      'Ponor is not allowed to use your location. Allow it for this page in the browser, then tap again.',
    );
    setActiveLanguage('cs');
    expect(positionRefusalSentence('denied')).toBe(
      'Ponor nesmí používat vaši polohu. Povolte ji pro tuto stránku v prohlížeči a klepněte znovu.',
    );
  } finally {
    os.restore();
  }
});

// A map that asked and was refused sends the diver to the switch: the device's Settings on a phone,
// the page's permission in a browser, which has no Settings to go to (#161).
it('sends a refused map to the browser on the web, and to Settings on a phone', () => {
  expect(roughPositionRefusalSentence('denied')).toBe('Location is off for Ponor. Turn it on in the device’s Settings.');
  const os = jest.replaceProperty(Platform, 'OS', 'web');
  try {
    expect(roughPositionRefusalSentence('denied')).toBe('Location is blocked for this page. Allow it in the browser.');
    // Only the denial names a switch; the others say the same on every platform.
    expect(roughPositionRefusalSentence('failed')).toBe('Couldn’t find where you are. Try again.');
    setActiveLanguage('cs');
    expect(roughPositionRefusalSentence('denied')).toBe('Poloha je pro tuto stránku zablokovaná. Povolte ji v prohlížeči.');
  } finally {
    os.restore();
  }
});
