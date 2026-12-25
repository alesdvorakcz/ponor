import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

import type { depthScale as DepthScale, tokens as Tokens } from '@app/theme/tokens';
import { describe, expect, it } from 'vitest';

import { themeCss } from '../scripts/writeThemeCss.mjs';

// The app's tokens are a CommonJS file, which its own build tools read as well.
const { depthScale, tokens } = createRequire(import.meta.url)('../../src/theme/tokens.js') as {
  depthScale: typeof DepthScale;
  tokens: typeof Tokens;
};

const written = readFileSync(new URL('./theme.css', import.meta.url), 'utf8');

/** `theme.css` is written from the app's tokens and committed, so a token changed there has to be
 * written out again here (`npm run theme`). */
describe('the app’s colours on the website (#181)', () => {
  it('is what the tokens give today', () => {
    expect(written).toBe(themeCss());
  });

  it('is light, and dark where the browser asks for it', () => {
    const [light = '', dark = ''] = written.split('@media (prefers-color-scheme: dark)');
    expect(light).toContain(`--bg: ${tokens.light.bg};`);
    expect(light).toContain(`--map-label-fg: ${tokens.light.mapLabelFg};`);
    expect(light).toContain(`--band-6: ${depthScale.light[5]};`);
    expect(dark).toContain(`--bg: ${tokens.dark.bg};`);
    expect(dark).toContain(`--action-fg: ${tokens.dark.actionFg};`);
    expect(dark).toContain(`--band-1: ${depthScale.dark[0]};`);
  });

  it('is dark in the closing band, whatever the page is', () => {
    const [, band = ''] = written.split('.on-dark {');
    expect(band).toContain(`--bg: ${tokens.dark.bg};`);
    expect(band).toContain(`--band-4: ${depthScale.dark[3]};`);
  });
});
