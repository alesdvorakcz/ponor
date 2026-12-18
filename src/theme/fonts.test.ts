import { iosFonts, webFonts } from './fonts';
import { WEB_FONT_SOURCES } from './loadFonts.web';
import { fonts as androidFonts, fontFiles } from './tokens';

// iOS and Android resolve fonts by two different naming schemes (see fonts.ts),
// kept as two separately maintained maps. Nothing at the type level stops them
// from drifting as faces are added or renamed, so that is what this suite guards.
describe('fonts', () => {
  it('has the same set of keys on iOS as on Android', () => {
    expect(Object.keys(iosFonts).sort()).toEqual(Object.keys(androidFonts).sort());
  });

  it('gives every iOS value a PostScript name, not an @expo-google-fonts file name', () => {
    for (const value of Object.values(iosFonts)) {
      expect(value).not.toContain('_');
    }
  });

  it('gives every Android value an @expo-google-fonts file name, not a PostScript name', () => {
    for (const value of Object.values(androidFonts)) {
      expect(value).not.toContain('-');
    }
  });

  // Issue #46: an explanation names another field in running text (*Visibility distance*), and
  // the board drew it in italics. iOS draws a bundled face only by its PostScript name, read from
  // the .ttf's own name table (id 6: `Archivo-Italic`), and RN never synthesises an italic.
  it('carries Archivo 400 italic for a field named inside running text (#46)', () => {
    expect(androidFonts['sans-italic']).toBe('Archivo_400Regular_Italic');
    expect(iosFonts['sans-italic']).toBe('Archivo-Italic');
  });
});

// #140: a name in Cyrillic or Chinese was drawn in the browser's default serif, since the bundled
// faces have no such glyphs and nothing followed them in the list.
describe('the browser’s faces', () => {
  it('lists every face the app has, bundled face first', () => {
    expect(Object.keys(webFonts).sort()).toEqual(Object.keys(androidFonts).sort());
    for (const [key, family] of Object.entries(webFonts)) {
      expect(family.split(', ')[0]).toBe(androidFonts[key as keyof typeof androidFonts]);
    }
  });

  it('ends each with a generic family of its kind', () => {
    for (const [key, family] of Object.entries(webFonts)) {
      expect([key, family.split(', ').at(-1)]).toEqual([key, key.startsWith('mono') ? 'monospace' : 'sans-serif']);
    }
  });

  // react-native-web swaps a family named `System` for a stack of its own.
  it('never names the family System, which react-native-web swaps', () => {
    expect(Object.values(webFonts).filter((family) => family.split(', ').includes('System'))).toEqual([]);
  });
});

describe('font files', () => {
  // A face whose name has a second underscore (`Archivo_400Regular_Italic`) lives in a folder
  // named for everything after the first one; splitting at every `_` pointed at a folder that
  // does not exist, which only the native build would have reported.
  it('points every face at a .ttf that exists', () => {
    const { existsSync } = jest.requireActual<typeof import('fs')>('fs');
    for (const [name, path] of Object.entries(fontFiles)) {
      expect(`${name}: ${existsSync(path)}`).toBe(`${name}: true`);
    }
  });

  it('finds the italic face in its own folder', () => {
    expect(fontFiles.Archivo_400Regular_Italic).toBe(
      './node_modules/@expo-google-fonts/archivo/400Regular_Italic/Archivo_400Regular_Italic.ttf',
    );
  });
});

// The third list of faces, and the one nothing else can tie.
//
// `app.config.ts`'s .ttf paths are DERIVED from tokens.js's `fonts` map (`fontFiles`), so
// those two cannot drift. `loadFonts.web.ts` cannot be derived the same way: Metro resolves
// `import` specifiers statically, so the browser's six assets have to be written out as real
// imports, and a path built from `fontFiles` at runtime would bundle nothing. §4.1's rule for
// exactly that case is "derive, or tie" — this is the tie.
//
// It is a data assertion, not a behavioural one, and that is the point: `loadFonts.web.ts` is
// web-only code and Jest's one platform is iOS (jest-expo's stock preset), so nothing here can
// observe an @font-face being injected, and a test pretending to would be the fake coverage
// this repo's own history warns about. What CAN be observed from iOS is which faces that file
// bundles, which is the half that actually goes wrong — a weight added to tokens.js and
// forgotten here renders serif in a browser and nothing anywhere reports it.
//
// Imported by its literal `.web` path because Metro's platform resolution never runs under
// Jest; the import costs six asset-module ids and pulls in no browser machinery.
describe('web font sources', () => {
  it('bundles a .ttf for every family the app renders with, and none it does not', () => {
    // tokens.js keys `fontFiles` by family name, which is `fonts`' distinct values — exactly
    // the set of names that must resolve in a browser.
    expect(Object.keys(WEB_FONT_SOURCES).sort()).toEqual(Object.keys(fontFiles).sort());
  });

  it('resolves each of those to a real bundled asset rather than an undefined import', () => {
    // A subpath import that stopped existing (a renamed @expo-google-fonts folder) yields
    // `undefined`, which `loadAsync` rejects at runtime in a browser and nowhere else. Every
    // value is Metro's own asset-module id, hence a number.
    for (const [name, source] of Object.entries(WEB_FONT_SOURCES)) {
      expect(`${name}: ${typeof source}`).toBe(`${name}: number`);
    }
  });
});
