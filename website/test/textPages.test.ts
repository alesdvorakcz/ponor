import { cs } from '@app/i18n/cs';
import { en } from '@app/i18n/en';
import { describe, expect, inject, it } from 'vitest';

import { decoded, readPage } from './readPage';

const website = inject('website');
const pageAt = (path: string) => readPage(website + path);
const mainOf = (body: string) => /<main[^>]*>([\s\S]*?)<\/main>/.exec(body)?.[1] ?? '';

/** The pages of words (#15): what each is called, and where its other language is. */
const PAGES: [path: string, title: string, lang: string, other: string | null][] = [
  ['/about', 'What is Ponor', 'en', null],
  ['/support', 'Contact', 'en', '/cs/support'],
  ['/privacy', 'Privacy', 'en', '/cs/privacy'],
  ['/cs/support', 'Kontakt', 'cs', '/support'],
  ['/cs/privacy', 'Soukromí', 'cs', '/privacy'],
];

/** Every string a diver can read in the app, in one language. */
const wordsIn = (value: unknown): string[] => (typeof value === 'string' ? [value] : typeof value === 'object' && value !== null ? Object.values(value).flatMap(wordsIn) : []);
const APP = { en: new Set(wordsIn(en)), cs: new Set(wordsIn(cs)) };

describe('the pages of words (#15, #181)', () => {
  it.each(PAGES)('%s is there, says what it is and has one address', async (path, title, lang) => {
    const { status, html, body } = await pageAt(path);
    expect(status).toBe(200);
    expect(body.match(/<h1[^>]*>([^<]*)<\/h1>/g)).toEqual([expect.stringContaining(`>${title}<`)]);
    expect(body).toContain(`lang="${lang}"`);
    expect(html).toContain(`<title>${title} · Ponor</title>`);
    expect(html).toMatch(/<meta name="description" content="[^"]{60,170}"\/>/);
    expect(html).toContain(`<link rel="canonical" href="https://ponor.app${path}"/>`);
  });

  it.each(PAGES)('%s leads to its other language, for a reader and for a search engine', async (path, _title, _lang, other) => {
    const { html, body } = await pageAt(path);
    const alternates = [...html.matchAll(/<link rel="alternate" hrefLang="([^"]*)" href="([^"]*)"\/>/gi)].map(([, lang, href]) => [lang, href]);
    if (other === null) return expect(alternates).toEqual([]);
    const [english, czech] = path.startsWith('/cs/') ? [other, path] : [path, other];
    expect(alternates).toEqual([['en', `https://ponor.app${english}`], ['cs', `https://ponor.app${czech}`]]);
    expect(mainOf(body)).toContain(`href="${other}"`);
  });

  it.each([['/support', '/cs/support'], ['/privacy', '/cs/privacy']])('%s says as much in Czech', async (english, czech) => {
    // The same headings, paragraphs and points in the same order, and the same people named.
    const shape = async (path: string) => {
      const main = mainOf((await pageAt(path)).body);
      const links = [...main.matchAll(/href="(https?:[^"]*|mailto:[^"]*)"/g)].map((match) => (match[1] ?? '').replace(/(uoou\.gov\.cz)\/en$/, '$1'));
      return { parts: [...main.matchAll(/<(h2|p|li)[ >]/g)].map((match) => match[1]), links };
    };
    const said = await shape(english);
    expect(said.parts.length).toBeGreaterThan(5);
    expect(await shape(czech)).toEqual(said);
  });

  it.each([['/support', 'en'], ['/privacy', 'en'], ['/cs/support', 'cs'], ['/cs/privacy', 'cs']] as const)(
    '%s calls every button and page of the app what the app calls it',
    async (path, lang) => {
      const named = [...mainOf((await pageAt(path)).body).matchAll(/<em>([^<]*)<\/em>/g)].flatMap((match) => decoded(match[1] ?? '').split(' › '));
      expect(named.length).toBeGreaterThan(0);
      for (const name of named) expect(APP[lang], name).toContain(name);
    },
  );

  it.each([['en', en.translation], ['cs', cs.translation]] as const)('has the page the app leads to in %s', async (lang, words) => {
    const { origin, pathname } = new URL(words.settings.privacyUrl);
    expect(origin).toBe('https://ponor.app');
    const { status, body } = await pageAt(pathname);
    expect(status).toBe(200);
    expect(body).toContain(`lang="${lang}"`);
    expect(body).toMatch(new RegExp(`<h1[^>]*>${words.settings.privacy}<`));
  });

  it('are led to from the foot of every page', async () => {
    const { links } = await pageAt('/about');
    expect(links).toEqual(expect.arrayContaining(['/about', '/support', '/privacy', '/app/', 'https://github.com/alesdvorakcz/ponor']));
  });

  it('says when the privacy page last changed, the same day in both languages', async () => {
    expect((await pageAt('/privacy')).words).toContain('Last changed on 31 December 2026.');
    expect((await pageAt('/cs/privacy')).words).toContain('Naposledy změněno 31. prosince 2026.');
  });
});
