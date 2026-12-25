import { describe, expect, it } from 'vitest';

import { answerHeaders } from './answerHeaders';

describe('what every answer carries (#181)', () => {
  it.each([200, 202, 301, 404, 410])('is kept 10 minutes by Cloudflare and not by browsers: %i', (status) => {
    expect(answerHeaders({ host: 'ponor.app', status })).toEqual({
      'Cloudflare-CDN-Cache-Control': 'public, max-age=600, stale-if-error=86400',
      'Cache-Control': 'public, max-age=0',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
    });
  });

  it.each([500, 503])('is kept by nobody when it went wrong: %i', (status) => {
    expect(answerHeaders({ host: 'ponor.app', status })).toMatchObject({
      'Cloudflare-CDN-Cache-Control': 'no-store',
      'Cache-Control': 'no-store',
    });
  });

  it('is for search engines at ponor.app alone, and never on a preview', () => {
    for (const host of ['ponor-website-preview.example.workers.dev', 'localhost:8787', 'www.ponor.app', 'ponor.app.example.com']) {
      expect(answerHeaders({ host, status: 200 })['X-Robots-Tag']).toBe('noindex');
    }
    expect(answerHeaders({ host: 'ponor.app', status: 503 })).not.toHaveProperty('X-Robots-Tag');
  });
});
