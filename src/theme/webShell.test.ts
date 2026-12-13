import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { tokens } from './tokens';

/**
 * **The web page before the app runs** (#151): `public/index.html` is the template Expo builds the
 * browser's one page from, and until the bundle has loaded it is all there is. It paints the theme's
 * ground, light and dark by the browser's own setting, as `resolveScheme` does once the app runs, so
 * the first visit is not a white page that turns dark. An HTML file cannot read `tokens.js`, so its
 * two colours are literals, and this is what keeps them the tokens' own.
 */
const html = readFileSync(join(__dirname, '..', '..', 'public', 'index.html'), 'utf8');

/** The rules of the page's one style element, with comments taken out. */
const css = (html.match(/<style id="ponor-ground">([\s\S]*?)<\/style>/)?.[1] ?? '').replace(/\/\*[\s\S]*?\*\//g, '');

describe('the web page before the app runs (#151)', () => {
  it('paints the light ground, and the dark one when the browser asks for dark', () => {
    const [plain, dark] = css.split('@media (prefers-color-scheme: dark)');
    expect(plain).toContain(`background-color: ${tokens.light.bg};`);
    expect(dark).toContain(`background-color: ${tokens.dark.bg};`);
  });

  it('keeps what Expo’s own template carries: the language, the title, the reset and the root', () => {
    expect(html).toContain('<html lang="%LANG_ISO_CODE%">');
    expect(html).toContain('<title>%WEB_TITLE%</title>');
    expect(html).toContain('<style id="expo-reset">');
    expect(html).toContain('<div id="root"></div>');
  });

  // The CSP (`public/_headers`) lets no inline script run, so the page can hold styles alone.
  it('holds no script of its own', () => {
    expect(html).not.toMatch(/<script/i);
  });
});
