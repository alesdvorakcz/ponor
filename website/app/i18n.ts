import type { TranslationKey, TranslationValues } from '@app/i18n';
import { en } from '@app/i18n/en';
import i18next from 'i18next';

export type { TranslationKey, TranslationValues };

/**
 * **The app's words, on the website** (#181): what a file of the app gets here when it asks for
 * `../i18n` (`appSources.ts`), and what the website asks for itself.
 *
 * The words are the app's one file, `src/i18n/en.ts`, and so are the types of its keys. What is
 * left out is what only an app has: the phone's language, the switch between two, and React's
 * subscription to it. The website is in English until it gets Czech pages of their own addresses.
 *
 * The app's `browser` words are left out too. They speak of a logbook kept *in this browser*, and
 * the website keeps nothing.
 */
const words = i18next.createInstance();

// `initAsync: false` and `escapeValue: false` for the app's reasons (src/i18n/index.ts): a word is
// needed on the next line, and React does the escaping.
void words.init({
  lng: 'en',
  resources: { en },
  initAsync: false,
  interpolation: { escapeValue: false },
});

// `{{count, figure}}`, as the app registers it: never grouped, with the language's own decimal mark.
words.services.formatter?.add('figure', (value: unknown) =>
  typeof value === 'number' ? String(value).replace('.', decimalSeparator()) : String(value),
);

export function t(key: TranslationKey, values?: TranslationValues): string {
  return words.t(key, values);
}

export function activeLanguage(): 'en' {
  return 'en';
}

export function decimalSeparator(): string {
  return t('figure.decimalSeparator');
}
