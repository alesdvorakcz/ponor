import { Platform } from 'react-native';

import { loadAppFonts } from './loadFonts';
import { fonts as androidFonts } from './tokens';

/**
 * Make this platform's faces available before anything asks for one.
 *
 * At module scope rather than in a hook or a screen: this file is what every consumer of a
 * font name already imports (through `styles.ts`), so the request starts as the bundle
 * evaluates and no component has to remember to trigger it. On iOS and Android this is a
 * no-op — expo-font's config plugin already embedded the faces (`loadFonts.ts`). In a
 * browser it is the only thing that loads them at all (`loadFonts.web.ts`), because that
 * config plugin has no web half.
 */
loadAppFonts();

/**
 * Platform layer over tokens.js's `fonts` map.
 *
 * expo-font's config plugin never registers the @expo-google-fonts file names
 * (`Archivo_400Regular`, ...) as usable font names on iOS. Its Android half
 * (withFontsAndroid.js) copies each .ttf under its original file name, which is
 * exactly what RN Android resolves against — so tokens.js's `fonts` map (the
 * file names) is correct as-is for Android, and stays the config-plugin source
 * of truth. Its iOS half (withFontsIos.js) only adds the .ttf to the Xcode
 * Resources phase and lists the file name in `UIAppFonts`; the alias that maps
 * that file name to a usable font name (`FontFamilyAliasManager.setAlias`) is
 * only ever set from the `useFonts` runtime-loading hook, which this app does
 * not call. Without it, RN's RCTFont looks up the file name, finds nothing, and
 * silently falls back to San Francisco. iOS instead needs the PostScript name
 * (the font's `name` table, id 6) that each face actually registers itself
 * under, decoded straight from the embedded .ttf files.
 *
 * PostScript names, not family names: RN does not synthesise a weight within a
 * family, and Archivo Medium/SemiBold each register under their own family
 * (`Archivo Medium`, `Archivo SemiBold`) rather than `Archivo` plus a weight —
 * so a family+fontWeight lookup would never reach them. A PostScript name
 * addresses one face unambiguously and sidesteps that entirely.
 */
// M1c closing fixes: 'mono-semibold' removed — see tokens.js's own `fonts` map comment for
// why (its last consumer, depthValue, moved to mono-medium in 295d9f6). Removed here too,
// not just there, because fonts.test.ts asserts these two maps carry the identical key set.
export const iosFonts: Record<string, string> = {
  sans: 'Archivo-Regular',
  'sans-medium': 'Archivo-Medium',
  'sans-semibold': 'Archivo-SemiBold',
  'sans-bold': 'Archivo-Bold',
  'sans-italic': 'Archivo-Italic',
  mono: 'IBMPlexMono-Regular',
  'mono-medium': 'IBMPlexMono-Medium',
};

/**
 * **The browser's faces, each followed by the system's** (#140). Archivo and IBM Plex Mono
 * carry Latin and nothing else, and a browser reaching a glyph no listed family has draws it in
 * its own default face, which is a serif: a Cyrillic or Chinese place name came out in Times on
 * the map and in the lists. The system's sans (or mono) after the bundled face gives those
 * glyphs a face of the same kind, and `sans-serif` the script's own where `system-ui` has none.
 *
 * Only the browser: a phone falls back to its system face on its own, and iOS and Android take
 * one family name, not a list. No entry may name the family `System`, which react-native-web
 * swaps for a stack of its own.
 */
const WEB_FALLBACK = { sans: 'system-ui, sans-serif', mono: 'ui-monospace, monospace' } as const;

export const webFonts: Record<string, string> = Object.fromEntries(
  Object.entries(androidFonts).map(([key, face]) => [
    key,
    `${face}, ${key.startsWith('mono') ? WEB_FALLBACK.mono : WEB_FALLBACK.sans}`,
  ]),
);

export const fonts = Platform.OS === 'ios' ? iosFonts : Platform.OS === 'web' ? webFonts : androidFonts;
