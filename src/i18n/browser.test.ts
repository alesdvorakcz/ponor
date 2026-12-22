import { Platform } from 'react-native';

import { csBrowser, enBrowser } from './browser';
import { cs } from './cs';
import { en } from './en';
import { setActiveLanguage, t } from './index';

/**
 * The browser's own sentences (#140, `i18n/browser.ts`): that each one stands in for a sentence
 * the phone has, in both languages, and that what a browser reads never says *phone* or *device*
 * where it means the browser.
 */
afterEach(() => {
  setActiveLanguage('en');
});

type Tree = { readonly [key: string]: unknown };

const PLURAL_SUFFIX = /_(?:one|two|few|many|other)$/u;

/** Every string in a tree by its dotted path, plural suffix kept: `account.adopted_few`. */
function flatten(node: Tree, prefix = ''): Map<string, string> {
  const out = new Map<string, string>();
  for (const [key, value] of Object.entries(node)) {
    const path = prefix === '' ? key : `${prefix}.${key}`;
    if (typeof value === 'string') out.set(path, value);
    else if (value !== null && typeof value === 'object') {
      for (const [inner, text] of flatten(value as Tree, path)) out.set(inner, text);
    }
  }
  return out;
}

const folded = (key: string): string => key.replace(PLURAL_SUFFIX, '');

const LANGUAGES = [
  { name: 'en', base: flatten(en.translation), browser: flatten(enBrowser) },
  { name: 'cs', base: flatten(cs.translation), browser: flatten(csBrowser) },
] as const;

/** What the browser reads: the phone's sentence, unless the browser has its own. */
function inTheBrowser(language: (typeof LANGUAGES)[number]): Map<string, string> {
  return new Map([...language.base, ...language.browser]);
}

it('holds enough sentences for the checks below to mean anything', () => {
  for (const { browser } of LANGUAGES) {
    expect(browser.size).toBeGreaterThan(50);
    expect([...browser.keys()]).toEqual(
      expect.arrayContaining(['empty.promise', 'form.positionDenied', 'picker.nearDenied', 'settings.languageDevice']),
    );
  }
});

it.each(LANGUAGES)('stands in only for sentences the phone has, form for form ($name)', ({ base, browser }) => {
  expect([...browser.keys()].filter((key) => !base.has(key))).toEqual([]);
  // A plural the browser rewrites, it rewrites in every form the phone has, or a Czech *few*
  // would read *telefon* in the middle of a browser's sentences.
  const keys = new Set([...browser.keys()].map(folded));
  for (const key of keys) {
    const forms = (tree: Map<string, string>) => [...tree.keys()].filter((path) => folded(path) === key).sort();
    expect([key, forms(browser)]).toEqual([key, forms(base)]);
  }
});

/**
 * **The same keys in both languages**, since i18next looks a key Czech's `browser` lacks up in
 * English's `browser` before it tries Czech's `translation`: a Czech diver would read English.
 */
it('holds the same sentences in English and Czech', () => {
  const [english, czech] = LANGUAGES.map(({ browser }) => [...new Set([...browser.keys()].map(folded))].sort());
  expect(czech).toEqual(english);
});

it.each(LANGUAGES)('keeps every placeholder of the phone’s sentence ($name)', ({ base, browser }) => {
  const placeholders = (text: string) => [...text.matchAll(/\{\{[^}]+\}\}/gu)].map(([match]) => match).sort();
  for (const [key, text] of browser) {
    expect([key, placeholders(text)]).toEqual([key, placeholders(base.get(key) ?? '')]);
  }
});

it.each(LANGUAGES)('changes every sentence it holds ($name)', ({ base, browser }) => {
  expect([...browser].filter(([key, text]) => base.get(key) === text).map(([key]) => key)).toEqual([]);
});

/**
 * **What a browser reads never says *phone* or *device* where it means the browser** — #140's
 * whole point, swept over every sentence rather than the ones the issue listed, so a new
 * sentence that says *this phone* fails here until it has a browser's version. Placeholders are
 * left out first: `{{device}}` is a dive computer's name.
 *
 * The words stay where they are true in a browser too, each named here with why, and each
 * checked to still say it, so an entry outlives nothing it was written for.
 */
const STILL_TRUE: Record<string, string> = {
  'accountPerks.devicesWord': 'the diver’s other devices',
  'accountPerks.devices': 'the diver’s other devices',
  'account.signedInSub': 'the diver’s other devices',
  'settings.startOverBody': 'the diver’s other devices',
  'settings.deleteAccountBody': 'every device',
  'field.phone': 'a telephone number',
  'admin.field.phone': 'a telephone number',
  'newPlace.contactHint': 'a telephone number',
  'map.webUnavailable': 'names the phone app on purpose',
  'settings.exportUnavailable': 'never shown there: a browser downloads the file (platform/shareFile.web.ts)',
};

const SAYS_PHONE = {
  en: /\b(?:phone|device)|\biOS\b|\bthe app\b/iu,
  cs: /telefon|zařízen|\biOS\b/iu,
} as const;

it.each(LANGUAGES)('never says phone or device where it means the browser ($name)', (language) => {
  const says = (text: string) => SAYS_PHONE[language.name].test(text.replace(/\{\{[^}]+\}\}/gu, ''));
  const read = inTheBrowser(language);
  expect([...read].filter(([key, text]) => says(text) && !(folded(key) in STILL_TRUE)).map(([key]) => key)).toEqual(
    [],
  );
  for (const key of Object.keys(STILL_TRUE)) {
    expect([key, [...read].some(([path, text]) => folded(path) === key && says(text))]).toEqual([key, true]);
  }
});

/**
 * **What a browser reads never sends the diver to the system's Settings, or to Location Services**:
 * a browser has neither, so a sentence that loses its browser's version would name a place that is
 * not there (*Settings will show it*) without saying *phone* at all. A capital *Settings* is the
 * system's or Ponor's own page; the browser's are its *settings*, or *Nastavení prohlížeče*.
 *
 * Each exception with why, and each checked to still say it in one language at least: Czech opens a
 * sentence with *Nastavení* where English does not.
 */
const NOT_THE_SYSTEM: Record<string, string> = {
  'tabs.settings': 'Ponor’s own tab',
  'settings.title': 'Ponor’s own page',
  'addProfile.severalBody': 'Ponor’s own page',
  'dives.settingsUnreadable': 'Ponor’s own settings',
  'account.noBackendRefused': 'the build’s Supabase settings',
  'settings.locationUnreachable': 'never shown there: a browser’s row has no press (PreferencesScreen)',
};

const SENDS_TO_SYSTEM = {
  en: /\bSettings\b|\bLocation Services\b/u,
  cs: /\bNastavení(?! prohlížeče)|[Pp]olohov\p{L}+ služ/u,
} as const;

it('never sends the diver to the system’s Settings', () => {
  const says = LANGUAGES.flatMap((language) =>
    [...inTheBrowser(language)].filter(([, text]) => SENDS_TO_SYSTEM[language.name].test(text)).map(([key]) => folded(key)),
  );
  expect([...new Set(says)].sort()).toEqual(Object.keys(NOT_THE_SYSTEM).sort());
});

/**
 * **What a browser reads never sends the diver out for more sky**: a computer's position comes from
 * the network. The phone's sentences are checked to still say it, so the sweep cannot go blind.
 */
const ASKS_FOR_SKY = { en: /\bsky\b/iu, cs: /\bobloh/iu } as const;

it.each(LANGUAGES)('never asks a browser for more sky ($name)', (language) => {
  const asks = (sentences: Map<string, string>) =>
    [...sentences].filter(([, text]) => ASKS_FOR_SKY[language.name].test(text)).map(([key]) => key);
  expect(asks(inTheBrowser(language))).toEqual([]);
  expect(asks(language.base).sort()).toEqual(['form.positionImprecise', 'form.positionTimedOut']);
});

/** The rules `i18n/index.test.ts` holds the phone's sentences to, held here too (#8, §0.5). */
it('never tells the diver to wait until they are online, or to connect', () => {
  expect([...flatten(enBrowser).values()].filter((text) => /\bonline\b|\b(re)?connect(s|ed|ing)?\b/i.test(text))).toEqual(
    [],
  );
  expect([...flatten(csBrowser).values()].filter((text) => /\bonline\b|připoj(?!ení)\p{L}*/iu.test(text))).toEqual([]);
});

it.each(LANGUAGES)('spells every interpolated count as a figure ($name)', ({ browser }) => {
  expect([...browser.values()].filter((text) => /\{\{count\}\}/u.test(text))).toEqual([]);
});

// ---------------------------------------------------------------------------------------
// What `t` answers
// ---------------------------------------------------------------------------------------

function inBrowser<T>(read: () => T): T {
  const os = jest.replaceProperty(Platform, 'OS', 'web');
  try {
    return read();
  } finally {
    os.restore();
  }
}

it('answers with the browser’s sentence in a browser and the phone’s on a phone', () => {
  expect(inBrowser(() => t('empty.promise'))).toBe(
    'Ponor keeps every dive in this browser and keeps working when the connection drops.',
  );
  expect(t('empty.promise')).toBe('Ponor keeps every dive on this phone and works with the boat out of signal.');
});

it('declines the browser’s Czech through all four forms', () => {
  setActiveLanguage('cs');
  expect(inBrowser(() => [1, 3, 1.5, 5].map((count) => t('account.adopted', { count })))).toEqual([
    'Z tohoto prohlížeče byl do vašeho deníku přidán 1 ponor.',
    'Z tohoto prohlížeče byly do vašeho deníku přidány 3 ponory.',
    'Z tohoto prohlížeče bylo do vašeho deníku přidáno 1,5 ponoru.',
    'Z tohoto prohlížeče bylo do vašeho deníku přidáno 5 ponorů.',
  ]);
});

/** A key the browser leaves alone is the phone's, in the language the app is in — not English's. */
it('answers every other key as the phone does, in the app’s language', () => {
  expect(inBrowser(() => t('dives.title'))).toBe('Dives');
  setActiveLanguage('cs');
  expect(inBrowser(() => t('dives.title'))).toBe('Ponory');
  expect(inBrowser(() => t('settings.languageDevice'))).toBe('Prohlížeč');
});
