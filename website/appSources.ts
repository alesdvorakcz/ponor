import { fileURLToPath } from 'node:url';

import type { Plugin } from 'vite';

const appSource = fileURLToPath(new URL('../src/', import.meta.url));
const words = fileURLToPath(new URL('./app/i18n.ts', import.meta.url));

/**
 * **How the website reads the app's own source** (#181): `@app/domain/…`, `@app/format/…` and the
 * rest of `src/` that is rules and words, so that neither is written a second time here.
 *
 * - `../i18n`, asked for by a file of the app, is this folder's `app/i18n.ts`. The app's module asks
 *   the phone what language it is in, and brings React Native with it.
 * - **A file of the app that needs a package is refused, by name.** Without this the build would find
 *   the package in the repository's own `node_modules` on a developer's machine, and carry a part of
 *   the phone app to every visitor; in CI, where only `website/` is installed, it would not find it.
 *   A module that is only types is not asked for at all, so `import type` costs nothing.
 */
export function appSources(): Plugin {
  return {
    name: 'ponor-app-sources',
    enforce: 'pre',
    config: () => ({ resolve: { alias: { '@app': appSource.replace(/\/$/, '') } } }),
    resolveId(source, importer) {
      if (!importer?.startsWith(appSource)) return null;
      if (/^(?:\.\.?\/)+i18n$/.test(source)) return words;
      if (/^[./]/.test(source)) return null;
      return this.error(
        `${importer.slice(appSource.length)} needs the package "${source}", so it cannot be used on the website`,
      );
    },
  };
}
