import { describe, expect, it } from 'vitest';

import { answerHeaders, KEPT } from './answerHeaders';

describe('what every answer carries (#181)', () => {
  it.each([200, 202, 301, 404, 410])('is kept 10 minutes by Cloudflare and not by browsers: %i', (status) => {
    expect(answerHeaders({ preview: false, status })).toEqual({
      'Cloudflare-CDN-Cache-Control': 'public, max-age=600, stale-if-error=86400',
      'Cache-Control': 'public, max-age=0',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
    });
  });

  it.each([500, 503])('is kept by nobody when it went wrong: %i', (status) => {
    expect(answerHeaders({ preview: false, status })).toMatchObject({
      'Cloudflare-CDN-Cache-Control': 'no-store',
      'Cache-Control': 'no-store',
    });
  });

  it.each([200, 301, 404, 410, 503])('keeps search engines away from a preview alone: %i', (status) => {
    expect(answerHeaders({ preview: true, status })['X-Robots-Tag']).toBe('noindex');
    expect(answerHeaders({ preview: false, status })).not.toHaveProperty('X-Robots-Tag');
  });

  it('lets a page be kept for less, and what nobody keeps a browser does not either', () => {
    expect(answerHeaders({ preview: false, status: 200, own: 'public, max-age=600' })).toMatchObject({ [KEPT]: 'public, max-age=600', 'Cache-Control': 'public, max-age=0' });
    expect(answerHeaders({ preview: false, status: 302, own: 'no-store' })).toMatchObject({ [KEPT]: 'no-store', 'Cache-Control': 'no-store' });
    expect(answerHeaders({ preview: false, status: 503, own: 'public, max-age=600' })).toMatchObject({ [KEPT]: 'no-store', 'Cache-Control': 'no-store' });
  });
});
