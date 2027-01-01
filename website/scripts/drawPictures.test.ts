import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, inject, it } from 'vitest';

import type { PlacesFile } from '../app/placesFile';
import { drawPictures, fileOf, type PicturedPlace, placesIn } from './drawPictures.mjs';
import { countryOnMap, landAround, landToKnowBy } from './pictures/land.mjs';
import { pictureOf, SIZE } from './pictures/picture.mjs';
import { canDraw, fitted, widthOf } from './pictures/words.mjs';

const THISTLEGORM: PicturedPlace = { end: '42d4ef96207f', name: 'SS Thistlegorm', depth: '17–30 m', kind: 'Wreck', where: 'Red Sea, Egypt', country: 'Egypt', latitude: 27.814, longitude: 33.92 };
const AT = { at: { x: 600, y: 315 }, size: { width: 1200, height: 630 } };
/** The words of a picture, line by line. */
const said = (svg: string | null) => [...(svg ?? '').matchAll(/<text[^>]*>([^<]*)</g)].map((match) => match[1]);
const sizeOf = (png: Buffer) => [png.readUInt32BE(16), png.readUInt32BE(20)];

describe('a site’s own picture for a shared link (#181)', () => {
  it('says what a row of a list says, in the panel of its page', () => {
    expect(said(pictureOf(THISTLEGORM))).toEqual(['PONOR', 'SS', 'Thistlegorm', '17–30 m', 'Wreck', 'Red Sea, Egypt']);
    expect(said(pictureOf({ ...THISTLEGORM, name: 'Blue Hole', depth: null, kind: null, where: null }))).toEqual(['PONOR', 'Blue Hole']);
  });

  it('is a picture as large as messages want it, smaller than some of them take, and the same each time', async () => {
    const [one, again] = [await fileOf(THISTLEGORM), await fileOf(THISTLEGORM)];
    expect(sizeOf(one!)).toEqual([1200, 630]);
    expect(one!.length).toBeLessThan(100_000);
    expect(one!.equals(again!)).toBe(true);
  });

  it('is none for a name in letters Ponor’s typeface does not have', async () => {
    expect(canDraw('Šumná Železná Þingvellir “Ørn” № 1')).toBe(true);
    for (const name of ['イナンビシ', 'Long beach ⛱️']) expect(await fileOf({ ...THISTLEGORM, name })).toBeNull();
  });

  it('shows what somebody wrote as it is, and runs none of it', () => {
    const svg = pictureOf({ ...THISTLEGORM, name: '<image href="x"/> & co' });
    expect(svg).not.toContain('<image');
    expect(said(svg).join(' ')).toContain('&lt;image href="x"/&gt; &amp; co');
  });

  describe('its words', () => {
    const look = { font: 'name' as const, tight: -0.03, sizes: [84, 60, 46], rows: 3, most: 472 };
    const wide = (words: string) => {
      const { size, lines } = fitted(words, look);
      return Math.max(...lines.map((line) => widthOf(line, { font: 'name', size, tight: -0.03 })));
    };

    it('get smaller before they are cut', () => {
      expect(fitted('Blue Hole', look)).toEqual({ size: 84, lines: ['Blue Hole'] });
      expect(fitted('MUSA Cancun Underwater Museum of Art', look).size).toBeLessThan(84);
    });

    it.each(['Millstätter See - Bucht von Döbriach;Millstätter See - Bucht von Seeboden, und noch viel mehr davon', 'Kelpstone'.repeat(10), 'A '.repeat(200)])('keep to the panel: %s', (words) => {
      const { lines } = fitted(words, look);
      expect(lines.length).toBeLessThanOrEqual(3);
      expect(wide(words)).toBeLessThanOrEqual(472);
      expect(lines.at(-1)).toMatch(/…$/);
    });
  });

  describe('its map', () => {
    const names = (latitude: number, longitude: number, kilometres = 1_000) => landAround({ ...AT, latitude, longitude, kilometres }).map(({ name }) => name);

    it('has the countries around the place, and only those', () => {
      const around = names(27.814, 33.92);
      expect(around).toEqual(expect.arrayContaining(['Egypt', 'Saudi Arabia', 'Israel']));
      expect(around).not.toEqual(expect.arrayContaining(['Russia']));
      expect(around).not.toContain('Brazil');
    });

    it('has land on both sides of the 180th meridian', () => {
      // Taveuni in Fiji lies on it.
      const fiji = landAround({ ...AT, latitude: -16.85, longitude: 179.95, kilometres: 1_000 }).find(({ name }) => name === 'Fiji');
      const across = [...(fiji?.path ?? '').matchAll(/[ML](-?[\d.]+) /g)].map((match) => Number(match[1]));
      expect([Math.min(...across) < 560, Math.max(...across) > 640]).toEqual([true, true]);
      expect(Math.max(...across.map(Math.abs))).toBeLessThan(3_000);
    });

    it('goes out to sea until there is a coast to know the place by', () => {
      const ocean = { ...AT, latitude: -40, longitude: -120 };
      const coast = (land: { seen: number }[]) => land.reduce((all, { seen }) => all + seen, 0);
      expect(coast(landAround({ ...ocean, kilometres: 1_000 }))).toBe(0);
      expect(coast(landToKnowBy(ocean))).toBeGreaterThan(40);
    });

    it('tells the country’s own land from the others’', () => {
      const white = (svg: string | null) => [...(svg ?? '').matchAll(/<path d="[^"]*" fill="#FFFFFF"/g)].length;
      expect(white(pictureOf(THISTLEGORM))).toBeGreaterThan(0);
      expect(pictureOf(THISTLEGORM)).toContain('fill="#F4F5F2"');
      // A country the map has under no name of ours: nothing is told apart, and nothing is wrong.
      expect(pictureOf({ ...THISTLEGORM, country: 'Atlantis' })).not.toContain('fill="#F4F5F2"');
    });

    it('knows our names of countries that are short on it', () => {
      for (const country of ['United States', 'Caribbean Netherlands', 'Türkiye', 'Cape Verde', 'Czechia', 'Réunion']) expect(countryOnMap(country)).not.toBeNull();
      expect(countryOnMap('Atlantis')).toBeNull();
    });

    it('has Crimea as Ukraine’s', () => {
      // Three hundred kilometres around its middle there is no other coast.
      expect(landAround({ ...AT, latitude: 45.1, longitude: 34.1, kilometres: 300 }).filter(({ seen }) => seen > 0).map(({ name }) => name)).toEqual(['Ukraine']);
    });
  });
});

describe('the pictures of all sites (#181)', () => {
  const into = mkdtempSync(join(tmpdir(), 'ponor-pictures-'));
  afterAll(() => rmSync(into, { recursive: true, force: true }));
  const read = async () => (await (await fetch(`${inject('website')}/places.json`)).json()) as PlacesFile;

  it('are of every place the website has with a position, each called by the end of its address', async () => {
    const file = await read();
    const some = { ...file, countries: [], sites: file.sites.slice(0, 12) };
    const places = placesIn(some);
    expect(await drawPictures({ file: some, into })).toBe(places.length);
    const files = readdirSync(into).sort();
    expect(files).toEqual(places.filter(({ name }) => canDraw(name)).map(({ end }) => `${end}.png`).sort());
    expect(sizeOf(readFileSync(join(into, files[0]!)))).toEqual([SIZE.width, SIZE.height]);
  });

  it('are not drawn from a list that is not whole: what is up would be taken down for it', async () => {
    const file = await read();
    expect(() => placesIn({ ...file, sites: [] })).toThrow('has 0 sites');
    expect(() => placesIn({ ...file, sites: file.sites.slice(0, 3) })).toThrow('has 3 sites');
    expect(placesIn(file).length).toBeGreaterThan(50);
  });
});
