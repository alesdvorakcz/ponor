import { formatCreditLine, formatSiteRange } from '@app/format/display';
import { describe, expect, it } from 'vitest';

import { activeLanguage, decimalSeparator, t } from './i18n';

/**
 * The website speaks with the app's words: the app's formatters run here as they are, and the
 * `../i18n` they import is this folder's own module (`appSources.ts`), because the app's asks the
 * phone what language it is in.
 */
describe('the app’s words on the website (#181)', () => {
  it('writes a depth range as the app does', () => {
    expect(formatSiteRange(17, 30, 'depth', 'metric')).toBe('17–30 m');
    expect(formatSiteRange(null, 18.5, 'depth', 'metric')).toBe('18.5 m');
  });

  it('fills a sentence in, with its date and its plural', () => {
    expect(formatCreditLine({ kind: 'researched', at: '2026-12-01', count: 6 })).toMatch(
      /^Researched 1 Dec 2026 from 6 sources\./,
    );
    expect(formatCreditLine({ kind: 'researched', at: '2026-12-01', count: 1 })).toMatch(/from 1 source\./);
  });

  it('never groups a figure', () => {
    expect(t('count.sites', { count: 1234 })).toBe('1234 sites');
    expect(t('count.sites', { count: 1 })).toBe('1 site');
  });

  it('leaves what it is given as it is: React escapes, not i18next', () => {
    expect(t('site.sourceRead', { date: 'O’Neil & <b>' })).toContain('O’Neil & <b>');
  });

  it('is in English', () => {
    expect(activeLanguage()).toBe('en');
    expect(decimalSeparator()).toBe('.');
  });
});
