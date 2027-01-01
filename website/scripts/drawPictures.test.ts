import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, inject, it } from 'vitest';

import type { PlacesFile } from '../app/placesFile';
import { COUNTRY_NAMES } from '../../src/i18n/countryNames';
import { drawPictures, fileOf, type PicturedPlace, placesIn } from './drawPictures.mjs';
import { countryOnMap, ENOUGH, landAround, landToKnowBy } from './pictures/land.mjs';
import { pictureOf, SIZE } from './pictures/picture.mjs';
import { canDraw, fitted, plain, widthOf } from './pictures/words.mjs';

const THISTLEGORM: PicturedPlace = { end: '42d4ef96207f', name: 'SS Thistlegorm', depth: '17–30 m', kind: 'wreck', mark: null, where: 'Red Sea, Egypt', country: 'Egypt', latitude: 27.814, longitude: 33.92 };
const AT = { at: { x: 600, y: 315 }, size: { width: 1200, height: 630 } };
/** The words of a picture, line by line. */
const said = (svg: string | null) => [...(svg ?? '').matchAll(/<text[^>]*>([^<]*)</g)].map((match) => match[1]);
const sizeOf = (png: Buffer) => [png.readUInt32BE(16), png.readUInt32BE(20)];

describe('a site’s own picture for a shared link (#181)', () => {
  it('says what a row of a list says, in the panel of its page', () => {
    expect(said(pictureOf(THISTLEGORM))).toEqual(['PONOR', 'SS', 'Thistlegorm', '17–30 m', 'Wreck', 'Red Sea, Egypt']);
    expect(said(pictureOf({ ...THISTLEGORM, name: 'Blue Hole', depth: null, kind: null, where: null }))).toEqual(['PONOR', 'Blue Hole']);
  });

  it('says that diving is prohibited there, or that nobody has confirmed it, whatever else it has to say', () => {
    expect(said(pictureOf({ ...THISTLEGORM, mark: 'unconfirmed' }))).toContain('Wreck · unconfirmed');
    expect(said(pictureOf({ ...THISTLEGORM, kind: null, mark: 'diving prohibited' }))).toContain('Diving prohibited');
    const everything = pictureOf({ ...THISTLEGORM, kind: 'blue water, canyon, drift, muck, pinnacle, reef, swim-through, wall, wreck', mark: 'diving prohibited' });
    expect(said(everything).slice(-3)).toEqual([expect.stringMatching(/^Blue water, canyon.*…$/), 'Diving prohibited', 'Red Sea, Egypt']);
  });

  it('is a picture as large as messages want it, smaller than some of them take, and the same each time', async () => {
    const [one, again] = [await fileOf(THISTLEGORM), await fileOf(THISTLEGORM)];
    expect(sizeOf(one!)).toEqual([1200, 630]);
    expect(one!.length).toBeLessThan(100_000);
    expect(one!.equals(again!)).toBe(true);
  });

  it('is none for a name in letters Ponor’s typeface does not have', async () => {
    expect(canDraw('Šumná Železná Þingvellir “Ørn” № 1')).toBe(true);
    for (const name of ['イナンビシ', 'Long beach ⛱️', ' ']) expect(await fileOf({ ...THISTLEGORM, name })).toBeNull();
    for (const more of [{ kind: 'ラグーン' }, { where: 'البحر الأحمر' }]) expect(await fileOf({ ...THISTLEGORM, ...more })).toBeNull();
  });

  // One such letter in the catalogue would stop every deploy.
  it('is drawn with what has no shape left out', async () => {
    expect(plain(' Blue\u0000\u0007 \u200bHole\u202e\n ')).toBe('Blue Hole');
    expect(await fileOf({ ...THISTLEGORM, name: 'Blue\u0001Hole\ud800'.replace('\ud800', ''), kind: 're\u0002ef', where: 'Red\u000bSea' })).not.toBeNull();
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
      expect(fitted('Blue Hole', look)).toMatchObject({ size: 84, lines: ['Blue Hole'] });
      expect(fitted('MUSA Cancun Underwater Museum of Art', look).size).toBeLessThan(84);
    });

    it('are parted within one only when there is no other way', () => {
      expect(fitted('Hemishofen-Rheinklingen', { ...look, sizes: [46] }).lines).toEqual(['Hemishofen-', 'Rheinklingen']);
      expect(fitted('The T-AO-129 Wreck', { ...look, sizes: [84] }).lines).not.toContain('The T-');
      expect(fitted('Wolfgangsee - Fürbergbucht/Falkenstein', { ...look, sizes: [46] }).lines.join('|')).toBe('Wolfgangsee -|Fürbergbucht/|Falkenstein');
    });

    it.each(['Millstätter See - Bucht von Döbriach;Millstätter See - Bucht von Seeboden, und noch viel mehr davon', 'Kelpstone'.repeat(10), 'A '.repeat(200)])('keep to the panel: %s', (words) => {
      const { lines } = fitted(words, look);
      expect(lines.length).toBeLessThanOrEqual(3);
      expect(wide(words)).toBeLessThanOrEqual(472);
      expect(lines.at(-1)).toMatch(/…$/);
    });
  });

  describe('its map', () => {
    const names = (latitude: number, longitude: number, kilometres = 1_000) => landAround({ ...AT, latitude, longitude, kilometres }).countries.map(({ name }) => name);

    it('has the countries around the place, and only those', () => {
      const around = names(27.814, 33.92);
      expect(around).toEqual(expect.arrayContaining(['Egypt', 'Saudi Arabia', 'Israel']));
      expect(around).not.toEqual(expect.arrayContaining(['Russia']));
      expect(around).not.toContain('Brazil');
    });

    it('has land on both sides of the 180th meridian', () => {
      // Taveuni in Fiji lies on it.
      const fiji = landAround({ ...AT, latitude: -16.85, longitude: 179.95, kilometres: 1_000 }).countries.find(({ name }) => name === 'Fiji');
      const across = [...(fiji?.path ?? '').matchAll(/[ML](-?[\d.]+) /g)].map((match) => Number(match[1]));
      expect([Math.min(...across) < 560, Math.max(...across) > 640]).toEqual([true, true]);
      expect(Math.max(...across.map(Math.abs))).toBeLessThan(3_000);
    });

    // Beside the panel, as in a picture.
    const beside = { at: { x: 904, y: 315 }, size: SIZE, from: 608 };
    it.each([
      ['the open sea', -40, -120],
      ['Bermuda, an islet that the place’s own dot covers', 32.2, -64.9],
      ['Kwajalein, a few specks', 8.8, 167.7],
      ['New Mexico, land and nothing else', 34.9, -104.7],
    ])('goes out until there is something to know the place by: %s', (_, latitude, longitude) => {
      expect(landAround({ ...beside, latitude, longitude, kilometres: 1_000 }).seen).toBeLessThan(ENOUGH);
      const { seen, kilometres } = landToKnowBy({ ...beside, latitude, longitude });
      expect(kilometres).toBeGreaterThan(1_000);
      expect(seen).toBeGreaterThan(kilometres === 9_000 ? 0 : ENOUGH);
    });

    it('stays near where there is enough', () => {
      expect(landToKnowBy({ ...beside, latitude: 27.814, longitude: 33.92 }).kilometres).toBe(1_000);
    });

    it('has the great lakes of the world as water', () => {
      // The Algoma lies in Lake Superior.
      const { lakes } = landAround({ ...AT, latitude: 48.1, longitude: -88.5, kilometres: 1_000 });
      expect(lakes).not.toBe('');
      expect(pictureOf({ ...THISTLEGORM, latitude: 48.1, longitude: -88.5, country: 'United States' })).toContain(`<path d="${landToKnowBy({ ...beside, latitude: 48.1, longitude: -88.5 }).lakes}" fill="#C3C9CB"`);
      expect(landAround({ ...AT, latitude: 27.814, longitude: 33.92, kilometres: 300 }).lakes).toBe('');
    });

    it('tells the country’s own land from the others’', () => {
      const white = (svg: string | null) => [...(svg ?? '').matchAll(/<path d="[^"]*" fill="#FFFFFF"/g)].length;
      expect(white(pictureOf(THISTLEGORM))).toBeGreaterThan(0);
      expect(pictureOf(THISTLEGORM)).toContain('fill="#F4F5F2"');
      // A country the map has under no name of ours: nothing is told apart, and nothing is wrong.
      expect(pictureOf({ ...THISTLEGORM, country: 'Atlantis' })).not.toContain('fill="#F4F5F2"');
    });

    it('knows every country by our name of it, but for two it does not have and a land held by two', () => {
      expect([...new Set(Object.values(COUNTRY_NAMES.en))].filter((country) => countryOnMap(country) === null)).toEqual(['Bouvet Island', 'Sark', 'Western Sahara']);
      expect(countryOnMap('Atlantis')).toBeNull();
    });

    it('has Crimea as Ukraine’s', () => {
      // Three hundred kilometres around its middle there is no other coast.
      const shown = (latitude: number, longitude: number, kilometres: number) =>
        landAround({ ...AT, latitude, longitude, kilometres }).countries.filter(({ path }) => [...path.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].some(([, x, y]) => Number(x) > 0 && Number(x) < 1200 && Number(y) > 0 && Number(y) < 630)).map(({ name }) => name);
      expect(shown(45.1, 34.1, 250)).toEqual(['Ukraine']);
      expect(shown(44.7, 37.8, 100)).toEqual(['Russia']);
    });

    // Were only their names changed, a border would still part them.
    it('has it in one piece with the rest of Ukraine, and the north of Cyprus with the rest of Cyprus', () => {
      const pieces = (country: string, latitude: number, longitude: number, kilometres: number) => {
        const path = landAround({ ...AT, latitude, longitude, kilometres }).countries.find(({ name }) => name === country)?.path ?? '';
        // Nothing smaller than a third of the picture: there are islets.
        return path.split('Z').filter((one) => {
          const across = [...one.matchAll(/[ML](-?[\d.]+) /g)].map((match) => Number(match[1]));
          return Math.max(...across) - Math.min(...across) > 400;
        }).length;
      };
      expect(pieces('Ukraine', 46.1, 33.7, 600)).toBe(1);
      expect(pieces('Cyprus', 35.1, 33.3, 300)).toBe(1);
      expect(names(35.1, 33.3, 300)).not.toContain('N. Cyprus');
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
    const { asked, drawn } = await drawPictures({ file: some, into });
    const files = readdirSync(into).sort();
    expect([asked, drawn]).toEqual([places.length, files.length]);
    expect(files).toEqual(places.filter(({ name }) => canDraw(name)).map(({ end }) => `${end}.png`).sort());
    expect(sizeOf(readFileSync(join(into, files[0]!)))).toEqual([SIZE.width, SIZE.height]);
  });

  // A row is read by where in it a thing stands, and a wrong one would be as good a picture.
  it('say of each what its row says', () => {
    const file: PlacesFile = {
      regions: [['Long Bay', '/region/long-bay'], ['Red Sea', '/region/red-sea']],
      countries: [['Austria', '/country/austria', 0], ['Egypt', '/country/egypt', 2]],
      kinds: { wreck: 'wreck', reef: 'reef' },
      sites: [
        ['/site/ss-thistlegorm-42d4ef96207f', 'SS Thistlegorm', '', 27.814, 33.92, 1, ['reef', 'wreck'], '17–30 m', 1, 1, 'unconfirmed'],
        ['/site/x-42d4ef962080', 'X', '', null, null, 1, [], '', -1, -1, ''],
        ['/site/y-42d4ef962081', 'Y', '', -1, 2, 1, [], '', -1, -1, ''],
      ] as unknown as PlacesFile['sites'],
    } as PlacesFile;
    expect(placesIn(file)).toEqual([
      { end: '42d4ef96207f', name: 'SS Thistlegorm', depth: '17–30 m', kind: 'reef, wreck', mark: 'unconfirmed', where: 'Red Sea, Egypt', country: 'Egypt', latitude: 27.814, longitude: 33.92 },
      { end: '42d4ef962081', name: 'Y', depth: null, kind: null, mark: null, where: null, country: null, latitude: -1, longitude: 2 },
    ]);
  });

  it('are as the website’s own list has them: a ban too', async () => {
    const file = await read();
    const row = file.sites.find((one) => one[10] === 'diving prohibited')!;
    const banned = placesIn(file).find(({ end }) => row[0].endsWith(end))!;
    expect(said(pictureOf(banned)).join(' ')).toMatch(/diving prohibited/i);
    expect([banned.name, banned.latitude, banned.longitude]).toEqual([row[1], row[3], row[4]]);
  });

  it('stop the deploy when one cannot be written', async () => {
    const file = await read();
    const lost = { ...file, countries: [], sites: file.sites.slice(0, 2).map(([, ...rest]) => ['/site/no/such/folder', ...rest]) } as PlacesFile;
    await expect(drawPictures({ file: lost, into })).rejects.toThrow('ENOENT');
  });

  it('are not drawn from a list that is not whole: what is up would be taken down for it', async () => {
    const file = await read();
    expect(() => placesIn({ ...file, sites: [] })).toThrow('has 0 sites');
    expect(() => placesIn({ ...file, sites: file.sites.slice(0, 3) })).toThrow('has 3 sites');
    expect(placesIn(file).length).toBeGreaterThan(50);
  });
});
