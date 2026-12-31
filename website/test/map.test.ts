import { describe, expect, inject, it } from 'vitest';

import { centresFile } from '../app/centresFile';
import { placesFile } from '../app/placesFile';
import { CENTRES, PLACES } from './fakePlaces';
import { readPage } from './readPage';

const website = inject('website');
const asleep = inject('asleep');

describe('the map page (#181)', () => {
  it('leads to the regions and the countries without JavaScript, and needs no catalogue for it', async () => {
    for (const from of [website, asleep]) {
      const page = await readPage(`${from}/map?utm_source=x`);
      expect(page.status).toBe(200);
      expect(page.words).toMatch(/Every dive site on a map You can also go by region or by country\s?\./);
      expect(page.links).toEqual(expect.arrayContaining(['/regions', '/countries']));
      expect(page.html).toContain('<link rel="canonical" href="https://ponor.app/map"/>');
      expect(page.html).not.toContain('noindex');
    }
    const other = await fetch(`${website}/map/`, { redirect: 'manual' });
    expect([other.status, other.headers.get('location')]).toEqual([301, '/map']);
  });
});

describe('the file of every site (#181)', () => {
  it('has all of them, by name, and is kept as a page is', async () => {
    const answer = await fetch(`${website}/places.json`);
    expect(answer.status).toBe(200);
    expect(Object.fromEntries(answer.headers)).toMatchObject({
      'content-type': expect.stringMatching(/^application\/json/) as string,
      'cloudflare-cdn-cache-control': 'public, max-age=600, stale-if-error=86400',
      'x-content-type-options': 'nosniff',
    });
    const file = placesFile(await answer.json());
    expect(file.sites).toHaveLength(PLACES.length);
    expect(file.sites.find(([, name]) => name === 'Zátopek')).toEqual(['/site/zatopek-cc0000000002', 'Zátopek', ['Coral Garden', 'The Quarry'], 49.6, 15.2, 1, [], 0, expect.any(Number), expect.any(Number), 0]);
  });

  it('is not kept when the catalogue does not answer', async () => {
    const answer = await fetch(`${asleep}/places.json`);
    expect([answer.status, answer.headers.get('cloudflare-cdn-cache-control')]).toEqual([503, 'no-store']);
  });
});

describe('the file of every dive centre (#181)', () => {
  it('has all of them, and is kept as a page is', async () => {
    const answer = await fetch(`${website}/centres.json`);
    expect([answer.status, answer.headers.get('cloudflare-cdn-cache-control')]).toEqual([200, 'public, max-age=600, stale-if-error=86400']);
    const file = centresFile(await answer.json());
    expect(file.centres).toHaveLength(CENTRES.length);
    expect(file.centres.find(([, name]) => name === 'Bubble House')).toEqual(['/centre/bubble-house-ff0000000001', 'Bubble House', 10, 20, 'Courses, air', expect.any(Number)]);
  });

  it('is not kept when the catalogue does not answer', async () => {
    const answer = await fetch(`${asleep}/centres.json`);
    expect([answer.status, answer.headers.get('cloudflare-cdn-cache-control')]).toEqual([503, 'no-store']);
  });
});
