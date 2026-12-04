import { FIELD_INFO_STEPS } from '../components/InfoSheet';
import { formatDaysSince, formatDiveCount, formatPendingChanges } from '../format/display';
import { cs } from './cs';
import { en } from './en';
import {
  activeLanguage,
  deviceLanguage,
  i18next,
  isLanguagePreference,
  LANGUAGE_PREFERENCES,
  LANGUAGES,
  languageLabel,
  resolveLanguage,
  setActiveLanguage,
  t,
} from './index';

/**
 * The translation machinery itself: that the two resource files hold the same keys, that Czech's
 * four plural forms are actually reached, and that a language change is visible to the
 * formatters (§0.5, §3, §4).
 *
 * **Every test here restores English**, because `en.ts` is the app and the rest of this suite
 * asserts it. The instance is a module global by design (see `src/i18n`'s docblock), so a test
 * that left the app in Czech would leak into whatever ran next in the same worker.
 */
afterEach(() => {
  setActiveLanguage('en');
});

// ---------------------------------------------------------------------------------------
// The two resource files hold the same keys
// ---------------------------------------------------------------------------------------

const PLURAL_SUFFIX = /_(?:one|two|few|many|other)$/u;

/**
 * Every dotted path to a string in a resource tree, with plural suffixes stripped off the last
 * segment — `count.dives_few` and `count.dives_other` are both `count.dives`, which is the
 * whole point: English writes two forms of that key and Czech four, and a comparison that saw
 * the suffixes would report every plural in the app as a mismatch and nothing else.
 *
 * Deduplicated for the same reason.
 */
function keyPaths(node: unknown, prefix = ''): string[] {
  if (typeof node === 'string') return [prefix];
  if (node === null || typeof node !== 'object') return [];
  return Object.entries(node).flatMap(([key, value]) =>
    keyPaths(value, prefix === '' ? key.replace(PLURAL_SUFFIX, '') : `${prefix}.${key.replace(PLURAL_SUFFIX, '')}`),
  );
}

function keySet(node: unknown): string[] {
  return [...new Set(keyPaths(node))].sort();
}

const EN_KEYS = keySet(en.translation);
const CS_KEYS = keySet(cs.translation);

/**
 * **This assertion is trivially satisfiable by two empty objects, so it is floored first.**
 *
 * A parity test between two resource files passes perfectly when both are `{}` — and it would
 * also pass if `keyPaths` above quietly stopped recursing, which is the likelier accident since
 * it is the only clever thing in this file. So the floor names real keys from three different
 * depths and holds the total against a number the app is well past. Without these lines the
 * comparison below proves that two things are equal and nothing about what they are.
 */
it('walks both resource files deeply enough for the comparison below to mean anything', () => {
  expect(EN_KEYS).toContain('dives.title');
  expect(EN_KEYS).toContain('count.dives');
  expect(EN_KEYS).toContain('vocabulary.entry.shore');
  expect(EN_KEYS).toContain('date.month.aug');
  // M3h's own namespaces, named here rather than left to the total: the floor is what stops a
  // parity test passing over two empty objects, and a floor that only knew M3g's key set would
  // stay green over a `field` or `group` block deleted from both files at once.
  expect(EN_KEYS).toContain('field.maxDepth');
  expect(EN_KEYS).toContain('group.gas');
  expect(EN_KEYS).toContain('map.noCentrePositions');
  expect(EN_KEYS).toContain('auth.emailRequired');
  expect(EN_KEYS.length).toBeGreaterThan(350);
  expect(CS_KEYS.length).toBe(EN_KEYS.length);
});

it('gives every English key a Czech one', () => {
  expect(CS_KEYS.filter((key) => !EN_KEYS.includes(key))).toEqual([]);
  expect(EN_KEYS.filter((key) => !CS_KEYS.includes(key))).toEqual([]);
});

/**
 * **And the comparison above can fail**, which is the half a parity test never demonstrates
 * about itself. A key removed from one side has to show up as a difference; if `keyPaths`
 * flattened wrongly, or the plural stripping ate a real key, the test above would be green over
 * two identical mistakes.
 */
it('reports a key that exists on only one side', () => {
  const shortened = { ...cs.translation, dives: { ...cs.translation.dives, title: undefined } };
  expect(EN_KEYS.filter((key) => !keySet(shortened).includes(key))).toEqual(['dives.title']);
});

// ---------------------------------------------------------------------------------------
// Czech has four plural forms, and this is the reason the milestone exists
// ---------------------------------------------------------------------------------------

/**
 * The dependency the four forms actually rest on. i18next picks a plural category through
 * `Intl.PluralRules`, and on a runtime built without ICU it silently answers `other` for every
 * count — which reads as *5 ponory* for one dive, in Czech, with nothing failing anywhere.
 * Pinned so the failure is a red test rather than a screenshot.
 */
it('has a plural rule for Czech at all', () => {
  const rule = new Intl.PluralRules('cs');
  expect([rule.select(1), rule.select(3), rule.select(1.5), rule.select(5)]).toEqual([
    'one',
    'few',
    'many',
    'other',
  ]);
});

/**
 * **The test the whole task is for.** English needs one comparison and Czech needs four
 * branches: 1 ponor, 2–4 ponory, a fraction is 1,5 ponoru, and 0 or 5-and-up is ponorů.
 *
 * Asserted at four counts rather than at one, because a test that renders a single Czech string
 * proves the key resolved and says nothing at all about the rule — `formatDiveCount` under
 * English's own two-form rule would produce *5 ponory* here and pass any test that only looked
 * at 1 and 2.
 */
it('declines a dive count through all four Czech forms', () => {
  setActiveLanguage('cs');
  expect(formatDiveCount(1)).toBe('1 ponor');
  expect(formatDiveCount(2)).toBe('2 ponory');
  expect(formatDiveCount(4)).toBe('4 ponory');
  expect(formatDiveCount(1.5)).toBe('1,5 ponoru');
  expect(formatDiveCount(5)).toBe('5 ponorů');
  expect(formatDiveCount(0)).toBe('0 ponorů');
});

/**
 * The same rule stated as an inequality, so it cannot be satisfied by four keys that happen to
 * hold the same word. Under English's two-form rule `few` and `other` are one branch, which is
 * exactly the failure this milestone exists to prevent.
 */
it('does not give 2–4 and 5-and-up the same Czech word', () => {
  setActiveLanguage('cs');
  expect(formatDiveCount(2)).not.toBe(formatDiveCount(5));
  expect(formatDiveCount(1)).not.toBe(formatDiveCount(2));
  expect(formatDiveCount(1.5)).not.toBe(formatDiveCount(1));
});

/** English is unchanged by any of it — two forms, split on 1, exactly as the app shipped. */
it('leaves English on its own two forms', () => {
  expect(formatDiveCount(1)).toBe('1 dive');
  expect(formatDiveCount(2)).toBe('2 dives');
  expect(formatDiveCount(5)).toBe('5 dives');
  expect(formatDiveCount(0)).toBe('0 dives');
});

/** §7.5's pending indicator declines its verb as well as its noun — *změna čeká* against
 * *změny čekají* — which a two-form language never has to think about. */
it('declines the pending-changes line through all four forms', () => {
  setActiveLanguage('cs');
  expect(formatPendingChanges(1)).toBe('1 změna čeká na synchronizaci');
  expect(formatPendingChanges(3)).toBe('3 změny čekají na synchronizaci');
  expect(formatPendingChanges(5)).toBe('5 změn čeká na synchronizaci');
  expect(formatPendingChanges(3)).not.toBe(formatPendingChanges(5));
});

/** §3's currency, whose Czech is instrumental after *před* and therefore a different set of
 * endings again. */
it('declines “days ago” through all four forms', () => {
  setActiveLanguage('cs');
  expect(formatDaysSince(1)).toBe('Včera');
  expect(formatDaysSince(2)).toBe('před 2 dny');
  expect(formatDaysSince(5)).toBe('před 5 dny');
  expect(formatDaysSince(0)).toBe('Dnes');
});

/**
 * **§7.4's adoption sentence reaches all four Czech forms, and the participle moves with the
 * noun** — *byl přidán* · *byly přidány* · *bylo přidáno*. English moves only its verb, so a
 * test that looked at 1 and 2 would be satisfied by a two-form rule and would say nothing about
 * 5, which is where the participle changes again.
 */
it('declines the adoption sentence through all four Czech forms', () => {
  setActiveLanguage('cs');
  expect(t('account.adopted', { count: 1 })).toBe(
    'Z tohoto telefonu byl do vašeho deníku přidán 1 ponor.',
  );
  expect(t('account.adopted', { count: 3 })).toBe(
    'Z tohoto telefonu byly do vašeho deníku přidány 3 ponory.',
  );
  expect(t('account.adopted', { count: 5 })).toBe(
    'Z tohoto telefonu bylo do vašeho deníku přidáno 5 ponorů.',
  );
  expect(t('account.adopted', { count: 1.5 })).toBe(
    'Z tohoto telefonu bylo do vašeho deníku přidáno 1,5 ponoru.',
  );
  // Stated as inequalities too, so four keys holding one sentence could not satisfy it.
  expect(t('account.adopted', { count: 3 })).not.toBe(t('account.adopted', { count: 5 }));
  expect(t('account.adopted', { count: 1 })).not.toBe(t('account.adopted', { count: 3 }));
});

/**
 * The browser build's own count (`DiveMap.web.tsx`), which Jest never renders — its platform is
 * iOS, so the `.web` file has no reachable caller here. The **rule** is still reachable, and it
 * is the sharper of the two: *místo* is neuter, so 2–4 takes *byla připnuta* where 1 and 5 take
 * *bylo připnuto* — a distinction English's "1 place / N places" has no room for.
 */
it('declines the browser map’s place count through all four Czech forms', () => {
  setActiveLanguage('cs');
  expect(t('map.webPlaces', { count: 1 })).toBe('Připnulo by se sem 1 místo.');
  expect(t('map.webPlaces', { count: 3 })).toBe('Připnula by se sem 3 místa.');
  expect(t('map.webPlaces', { count: 12 })).toBe('Připnulo by se sem 12 míst.');
  expect(t('map.webPlaces', { count: 3 })).not.toBe(t('map.webPlaces', { count: 12 }));
});

/** And English is exactly the two sentences that shipped, at the one count that used to be a
 * literal `'1 place would be pinned here.'` and the one that was a template. */
it('leaves the browser map’s English count on its own two forms', () => {
  expect(t('map.webPlaces', { count: 1 })).toBe('1 place would be pinned here.');
  expect(t('map.webPlaces', { count: 4 })).toBe('4 places would be pinned here.');
});

/**
 * **A key Czech declines and English does not, resolved in English.**
 *
 * Two places rely on i18next falling back from a missing `_one`/`_other` to the bare key, one
 * each way round. `figure.coverage`: Czech needs four forms of it (the `z`/`ze` alternation) and
 * English needs none, and adding two identical English forms would have invented a plural the
 * app never had. Czech `site.prefillNote`: English moves its verb with the count
 * (`_one`/`_other`), Czech has only the bare key. If that fallback ever stops working the
 * English map summary (or the Czech site note) renders the key itself, which nothing else here
 * would catch.
 */
it('resolves an English key that only Czech declines', () => {
  const rendered = t('figure.coverage', { onMap: 7, total: '24 dives', count: 24 });
  expect(rendered).toBe('7 of 24 dives');
  expect(rendered).not.toContain('figure.coverage');
});

it('resolves Czech site.prefillNote, which has only the bare key, at one and many', () => {
  setActiveLanguage('cs');
  for (const count of [1, 2]) {
    const rendered = t('site.prefillNote', { rows: 'Vstup', count });
    expect(rendered).toBe(
      'Vstup se vyplní, když u ponoru změníte lokalitu na tuto, místo toho, co tam už bylo.',
    );
    expect(rendered).not.toBe(t('site.prefillNote', { rows: 'Vstup', count, lng: 'en' }));
    expect(rendered).not.toContain('site.prefillNote');
  }
});

/**
 * **The rule the `figure` formatter can be forgotten at**, so it is checked rather than
 * remembered. A template writing a bare `{{count}}` interpolates through `String(value)`, which
 * renders a Czech fraction as *1.5 ponoru* — the right word beside an English decimal point,
 * on the one plural form a Czech `many` exists for. There is nothing at any one template to
 * make that visible, so the whole set is swept.
 */
it.each([
  ['en', en],
  ['cs', cs],
])('spells every interpolated count as a figure in %s', (_language, resource) => {
  const strings = allStrings(resource.translation);
  expect(strings.filter((line) => line.includes('{{count, figure}}')).length).toBeGreaterThan(5);
  expect(strings.filter((line) => /\{\{count\}\}/u.test(line))).toEqual([]);
});

/** Every string in a resource tree, for the sweeps above and below. */
function allStrings(node: unknown): string[] {
  if (typeof node === 'string') return [node];
  if (node === null || typeof node !== 'object') return [];
  return Object.values(node).flatMap(allStrings);
}

// ---------------------------------------------------------------------------------------
// #8: a failure the app cannot diagnose is not blamed on the diver's connection
// ---------------------------------------------------------------------------------------

/**
 * **No sentence tells the diver to wait until they are online** (#8). Each one that did fired on a
 * failure the app cannot diagnose: no answer at all, or a 5xx from the server, comes back the same
 * way when the phone is offline and when the server is down. When the free Supabase project was
 * paused, the owner went off checking their own connection. A sentence may name both causes, or
 * none, but never claim one.
 *
 * Swept by the word rather than the old phrase (PR #73's review), so *once you're online*, *when
 * you're back online* or *až budete zase připojeni* cannot slip back in. No string in either
 * language uses *online* for anything else; Czech's *připojení* is allowed as a noun, as the
 * sign-in sentence names it as one cause of two, and the verb is caught in any form (below).
 *
 * **Nor to connect** (#74): *Connect and try again* and *connect, and it goes up on the next
 * sync* made the same claim in other words, on refusals that fire whatever stopped the push.
 * Every form of the verb is caught. In English that is *connect*, *connects*, *connected*,
 * *connecting* and each with *re-*; the noun *connection* is not caught, since the sign-in
 * sentence names it as one cause of two. In Czech it is any word on the stem *připoj-* (*připojte
 * se*, *až se připojíte*, *připojit*, *připoj se*, *až budete připojeni*) except the noun
 * *připojení*, in any case, for the same reason. Matched with the `u` flag, since `\w` stops at
 * a diacritic.
 */
it('never tells the diver to wait until they are online, or to connect', () => {
  // **#93's quiet line is held out, and that is an open question rather than a ruling.** The
  // site page's *History, conditions and sources load when you're online.* is the wording the
  // owner agreed on the board (strip 7) and the plan's copy table, and it fires on a fetch that
  // failed — the very failure this test exists for, since a paused server fails it too. Until
  // the owner rules on it, the exemption names that one key in each language and nothing else.
  const pending = new Set<string>([en.translation.site.quietLine, cs.translation.site.quietLine]);
  expect(
    allStrings(en).filter((text) => !pending.has(text) && /\bonline\b|\b(re)?connect(s|ed|ing)?\b/i.test(text)),
  ).toEqual([]);
  expect(allStrings(cs).filter((text) => !pending.has(text) && /\bonline\b|připoj(?!ení)\p{L}*/iu.test(text))).toEqual([]);
});

// ---------------------------------------------------------------------------------------
// §1: never block
// ---------------------------------------------------------------------------------------

/**
 * A string the active language does not hold renders the English one, never a blank and never
 * the key. The parity test above means the app cannot currently reach this — which is exactly
 * why the mechanism is proved with a key added at runtime rather than left to be discovered by
 * the first diver who hits it.
 */
it('falls back to English rather than to a blank when Czech has no word', () => {
  i18next.addResource('en', 'translation', 'probe.onlyInEnglish', 'Only in English');
  setActiveLanguage('cs');
  expect(i18next.t('probe.onlyInEnglish')).toBe('Only in English');
});

/**
 * **No vocabulary value renders as its own key**, in either language — the one failure mode
 * translating `format/display.ts`'s `capitalize` family introduced. i18next answers a missing
 * key with the key itself, so a mistyped or forgotten vocabulary entry would put the literal
 * text `vocabulary.suit.semidry` on a dive detail, and every existing test would still pass
 * because none of them asserts that word.
 */
it.each(LANGUAGES)('resolves every vocabulary word in %s', (language) => {
  setActiveLanguage(language);
  const keys = EN_KEYS.filter((key) => key.startsWith('vocabulary.'));
  expect(keys.length).toBeGreaterThan(30);
  for (const key of keys) {
    const value = i18next.t(key);
    expect(value).not.toBe(key);
    expect(value).not.toBe('');
  }
});

// ---------------------------------------------------------------------------------------
// The preference, the device, and what each option is called
// ---------------------------------------------------------------------------------------

it('offers the device alongside both languages, in that order', () => {
  expect(LANGUAGE_PREFERENCES).toEqual(['system', 'en', 'cs']);
});

it('accepts only a preference this build has', () => {
  expect(isLanguagePreference('cs')).toBe(true);
  expect(isLanguagePreference('system')).toBe(true);
  // A language a future build might offer, and the two shapes a `text` column can hand back.
  expect(isLanguagePreference('de')).toBe(false);
  expect(isLanguagePreference(undefined)).toBe(false);
  expect(isLanguagePreference('')).toBe(false);
});

/** `__mocks__/expo-localization.js` pins the device to English for the whole suite; what is
 * asserted here is that the resolution reads it at all. */
it('resolves the device preference through the phone and the other two through themselves', () => {
  expect(deviceLanguage()).toBe('en');
  expect(resolveLanguage('system')).toBe('en');
  expect(resolveLanguage('cs')).toBe('cs');
  expect(resolveLanguage('en')).toBe('en');
});

/**
 * A language is named in itself, and that is the row's one rule: a diver who has landed in a
 * language they cannot read has to be able to find the way out. So *Čeština* stays *Čeština*
 * on an English screen, and *English* stays *English* on a Czech one — only *Device* moves.
 */
it('names each language in itself and translates only the device option', () => {
  expect(languageLabel('en')).toBe('English');
  expect(languageLabel('cs')).toBe('Čeština');
  expect(languageLabel('system')).toBe('Device');
  setActiveLanguage('cs');
  expect(languageLabel('en')).toBe('English');
  expect(languageLabel('cs')).toBe('Čeština');
  expect(languageLabel('system')).toBe('Zařízení');
});

it('changes the active language, and reports it', () => {
  expect(activeLanguage()).toBe('en');
  setActiveLanguage('cs');
  expect(activeLanguage()).toBe('cs');
  expect(t('dives.title')).toBe('Ponory');
});

// A closed group on the New site / New centre page says what it holds between its title and its
// chevron, on one line at 402 pt; a longer one is cut with an ellipsis (the Czech *Kontakt* hint
// was). 28 characters is the longest that fits there beside the widest title.
describe('closed-group hints', () => {
  const keys = ['siteHint', 'altNamesHint', 'contactHint', 'servicesHint'] as const;
  it.each([
    ['en', en],
    ['cs', cs],
  ] as const)('are short enough to fit (%s)', (_name, resource) => {
    const newPlace = resource.translation.newPlace as Record<string, string>;
    for (const key of keys) {
      expect(newPlace[key]?.length).toBeLessThanOrEqual(28);
    }
  });
});

// Issue #46: every field that carries an ⓘ has a sentence in both languages, and a scale has one
// per step it stores — keyed by the option values, so a step the chips offer cannot go unexplained.
it.each([
  ['en', en],
  ['cs', cs],
] as const)('gives every explained field and every scale step a sentence (%s)', (_name, resource) => {
  const fields = ['timeIn', 'avgDepth', 'gas', 'cylinder', 'pressure', 'visibility', 'waves', 'current', 'surge', 'weighting'];
  const info = resource.translation.info.field as Record<string, { lead: string; steps?: Record<string, string> }>;
  expect(Object.keys(info).sort()).toEqual([...fields].sort());
  for (const field of fields) expect(info[field]?.lead.length).toBeGreaterThan(0);
  for (const [scale, steps] of Object.entries(FIELD_INFO_STEPS)) {
    expect(Object.keys(info[scale]?.steps ?? {}).sort()).toEqual([...steps].sort());
  }
});
