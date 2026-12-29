import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { setActiveLanguage } from '../i18n';
import { tokens } from '../theme/tokens';
// Two files, the phone's and the browser's: the linter resolves the first to the second.
/* eslint-disable import/no-duplicates */
import { confirmationRedirect } from './authRedirect';
import { confirmationRedirect as redirectInTheBrowser } from './authRedirect.web';
/* eslint-enable import/no-duplicates */

/**
 * **The two mails the auth server sends, held to the app they come from** (#14).
 *
 * `supabase/mail/confirm.html` and `reset.html` are what the owner pastes into Supabase, and nothing
 * there can tell him that a template has fallen behind: a Czech address the app no longer sends
 * would quietly turn every mail English, and a colour the app has changed would stay. So this reads
 * the files themselves. The auth server runs them through Go's `html/template`; the reader below
 * knows exactly the four forms these files use and throws on any other, so a template that has
 * learnt something new fails here until the reader is taught it. That the real one reads them the
 * same way was tried on Supabase's own auth server (the PR records it).
 */
const ROOT = join(__dirname, '..', '..');
const read = (file: string) => readFileSync(join(ROOT, file), 'utf8');

const MAILS = { confirm: read('supabase/mail/confirm.html'), reset: read('supabase/mail/reset.html') };
type Mail = keyof typeof MAILS;
const KINDS: Mail[] = ['confirm', 'reset'];
const LINK = 'https://example.com/auth/v1/verify?token=pkce_1&type=signup';

const CONDITION = /\{\{ if eq \.RedirectTo ("[^"]*"(?: "[^"]*")*) \}\}([\s\S]*?)\{\{ else \}\}([\s\S]*?)\{\{ end \}\}/g;

/** A template as the auth server would fill it in for one redirect address. */
function filled(template: string, redirectTo: string): string {
  const out = template
    .replace(CONDITION, (_all, addresses: string, yes: string, no: string) =>
      addresses.split(' ').some((address) => address === `"${redirectTo}"`) ? yes : no,
    )
    .replace(/\{\{ \.ConfirmationURL \}\}/g, LINK.replace(/&/g, '&amp;'));
  const left = /\{\{.*?\}\}/.exec(out);
  if (left) throw new Error(`The reader has not been taught ${left[0]}`);
  return out;
}

/** The words of a filled-in mail: no styles, no tags, entities read. */
function words(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/g, '')
    // A span stands inside a word or round one: *e-mail* kept on one line, room after a *ď*.
    .replace(/<\/?span[^>]*>/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&(?:#847|zwnj);/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ');
}

const SENTENCES: Record<'en' | 'cs', Record<Mail, string[]>> = {
  en: {
    confirm: [
      'Open the link on the device you signed up on.',
      'Confirm your email',
      'You created a Ponor account with this address. Open the link on the device you signed up on, and you’re signed in.',
      'Confirm email',
      'The link works once. Didn’t create an account? Ignore this mail and nothing happens.',
      'Ponor, your dive log. Something wrong? Reply to this mail.',
    ],
    reset: [
      'Open the link on the device you asked from.',
      'Choose a new password',
      'You asked for a new password for this address. Open the link on the device you asked from, and Ponor lets you choose one.',
      'The link works once. Didn’t ask for it? Ignore this mail and your password stays as it is.',
      'Ponor, your dive log. Something wrong? Reply to this mail.',
    ],
  },
  cs: {
    confirm: [
      'Odkaz otevřete na zařízení, kde jste účet zakládali.',
      'Potvrďte svůj e-mail',
      'S touto adresou jste si vytvořili účet v Ponoru. Otevřete odkaz na zařízení, kde jste účet zakládali, a budete přihlášeni.',
      'Potvrdit e-mail',
      'Odkaz funguje jen jednou. Účet jste nezakládali? E-mail ignorujte a nic se nestane.',
      'Ponor, váš potápěčský deník. Něco nefunguje? Odpovězte na tento e-mail.',
    ],
    reset: [
      'Odkaz otevřete na zařízení, ze kterého jste o heslo žádali.',
      'Zvolte si nové heslo',
      'Požádali jste o nové heslo k účtu s touto adresou. Otevřete odkaz na zařízení, ze kterého jste žádali, a Ponor vás nechá zvolit nové.',
      'Zvolit nové heslo',
      'Odkaz funguje jen jednou. Nežádali jste o něj? E-mail ignorujte, heslo zůstane stejné.',
      'Ponor, váš potápěčský deník. Něco nefunguje? Odpovězte na tento e-mail.',
    ],
  },
};
const SUBJECTS = {
  en: { confirm: 'Confirm your email for Ponor', reset: 'Choose a new Ponor password' },
  cs: { confirm: 'Potvrďte svůj e-mail pro Ponor', reset: 'Nové heslo do Ponoru' },
};

/** What each platform sends in one language: the app itself, asked. */
function redirects(language: 'en' | 'cs'): string[] {
  setActiveLanguage(language);
  const sent = [confirmationRedirect(), redirectInTheBrowser()];
  setActiveLanguage('en');
  return sent;
}

beforeAll(() => {
  process.env.EXPO_BASE_URL = '/app';
  Object.assign(globalThis, { window: { ...globalThis.window, location: { origin: 'https://ponor.app' } } });
});
afterAll(() => {
  delete process.env.EXPO_BASE_URL;
});

/** Every line of supabase/README.md that gives a template's subject to paste. */
function subjectLines(label: string): string[] {
  const lines = read('supabase/README.md')
    .split('\n')
    .filter((candidate) => candidate.startsWith(label));
  if (lines.length === 0) throw new Error(`No "${label}" subject in supabase/README.md`);
  return lines.map((line) => line.slice(label.length).trim());
}

/** The two subjects as *Applying #14* gives them to paste. */
const subjectLine = (mail: Mail) => subjectLines(mail === 'confirm' ? 'Confirm sign up:' : 'Reset password:')[0] as string;

// A new password is asked for as a magic link since #176, and builds before it still ask for a reset:
// one mail, under two of Supabase's templates.
it('gives the new password’s subject for both of the templates its mail stands under', () => {
  const given = [...subjectLines('Reset password:'), ...subjectLines('Magic link:')];
  expect(given.length).toBeGreaterThanOrEqual(3); // both in *Applying #14*, and *Applying #176*'s one
  expect(new Set(given).size).toBe(1);
});

describe.each(KINDS)('the %s mail', (mail) => {
  const template = MAILS[mail];

  it('is Czech for exactly the addresses a Czech app sends, and in its subject too', () => {
    const czech = redirects('cs').map((address) => `"${address}"`).join(' ');
    const conditions = [...template.matchAll(CONDITION), ...subjectLine(mail).matchAll(CONDITION)].map((match) => match[1]);
    expect(conditions.length).toBeGreaterThanOrEqual(3); // the title, the body, the subject
    expect([...new Set(conditions)]).toEqual([czech]);
  });

  it.each(['en', 'cs'] as const)('says the approved words in %s, and none of the other language’s', (language) => {
    const other = language === 'en' ? 'cs' : 'en';
    for (const address of redirects(language)) {
      const html = filled(template, address);
      const said = words(html);
      for (const sentence of SENTENCES[language][mail]) expect(said).toContain(sentence);
      for (const sentence of SENTENCES[other][mail]) expect(said).not.toContain(sentence);
      expect(html).toContain(`<title>${SUBJECTS[language][mail]}</title>`);
      expect(html).toMatch(new RegExp(`<table[^>]* lang="${language}"`));
      expect(filled(subjectLine(mail), address)).toBe(SUBJECTS[language][mail]);
    }
  });

  it('is English for any address it does not know, such as a pull request’s preview', () => {
    expect(words(filled(template, 'https://preview.example.com/?lang=cs'))).toContain(SENTENCES.en[mail][1]);
  });

  it('has one link, the one the auth server made, and loads nothing but from ponor.app/app/mail/', () => {
    for (const address of [...redirects('en'), ...redirects('cs')]) {
      const html = filled(template, address);
      expect([...html.matchAll(/href="([^"]*)"/g)].map((match) => match[1])).toEqual([LINK.replace(/&/g, '&amp;')]);
      const loaded = [...html.matchAll(/https?:\/\/[^"')\s]+/g)].map((match) => match[0]).filter((url) => !url.startsWith('https://example.com/'));
      expect(loaded.length).toBeGreaterThan(0);
      for (const url of loaded) expect(url).toMatch(/^https:\/\/ponor\.app\/app\/mail\/[A-Za-z-]+\.(png|ttf)$/);
      for (const url of loaded) expect(readFileSync(join(ROOT, 'public', new URL(url).pathname.replace('/app/', ''))).length).toBeGreaterThan(0);
      // A blocked picture keeps its place and says the name.
      expect(html).toMatch(/<img src="https:\/\/ponor\.app\/app\/mail\/icon\.png" width="44" height="44" alt="Ponor"/);
    }
  });

  it('wears the app’s own colours, the dark ones only where a program asks for dark', () => {
    const dark = /@media \(prefers-color-scheme: dark\) \{([\s\S]*?)\n {4}\}/.exec(template)?.[1] ?? '';
    const light = template.replace(dark, '');
    const colours = (text: string) => [...new Set([...text.matchAll(/#[0-9A-Fa-f]{6}\b/g)].map((match) => match[0].toUpperCase()))];
    const own = (theme: typeof tokens.light) => [theme.bg, theme.surface, theme.border, theme.fg, theme.fgMuted, theme.action, theme.actionFg];
    expect(colours(dark).filter((colour) => !own(tokens.dark).includes(colour))).toEqual([]);
    expect(colours(light).filter((colour) => !own(tokens.light).includes(colour))).toEqual([]);
    expect(colours(dark).length).toBeGreaterThan(4);
    expect(colours(light).length).toBeGreaterThan(4);
  });

  // Outlook on Windows draws a mail with Word's engine, which keeps padding on a table cell and drops
  // it on a block or a link. The spaces between the lines therefore sit on cells, and the button's
  // cell carries its padding a second time in Outlook's own property, with the link's taken back, or
  // the button there is as thin as its words (the review of this branch, 2026-12-13).
  it('keeps its spaces where Outlook on Windows reads them', () => {
    const body = template.slice(template.indexOf('<body'));
    const spaced = [...body.matchAll(/<(\w+)[^>]* style="([^"]*)"/g)].filter(([, , style]) => /(?:^|;)(?:padding|margin)[a-z-]*:(?!0[;"])/.test(style ?? ''));
    expect([...new Set(spaced.map(([, tag]) => tag))].sort()).toEqual(['a', 'td']);
    expect(body.match(/<td class="action"[^>]*mso-padding-alt:15px 24px;[^>]*><a class="action-word"[^>]*padding:15px 24px;mso-padding-alt:0;/g)).toHaveLength(2);
  });

  it('is the same markup in both languages', () => {
    const [body] = [...template.matchAll(CONDITION)].slice(-1);
    const bare = (html: string) => html.replace(/ lang="\w\w"/g, '').replace(/<span[^>]*>|<\/span>/g, '').replace(/>[^<]+</g, '><');
    expect(bare(body?.[2] ?? 'no Czech')).toBe(bare(body?.[3] ?? 'no English'));
  });

  it('is short enough for Gmail, which cuts a mail at 102 KB', () => {
    expect(Buffer.byteLength(template)).toBeLessThan(102_400);
  });
});

it('the two mails differ in their words and nothing else', () => {
  const bare = (html: string) => html.replace(/<span[^>]*>|<\/span>/g, '').replace(/<!--[\s\S]*?-->/g, '').replace(/>[^<]+</g, '><');
  const style = (html: string) => /<style>[\s\S]*<\/style>/.exec(html)?.[0];
  expect(bare(MAILS.confirm)).toBe(bare(MAILS.reset));
  expect(style(MAILS.confirm)).toBe(style(MAILS.reset));
});

it('the web app lets a mail program load the mails’ fonts from another origin, and nothing else', () => {
  const rules = read('public/_headers').split(/\n(?=\/)/);
  expect(rules.filter((rule) => rule.includes('Access-Control-Allow-Origin')).map((rule) => rule.trim())).toEqual([
    '/app/mail/*\n  Access-Control-Allow-Origin: *',
  ]);
});
