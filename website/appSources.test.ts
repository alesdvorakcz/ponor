import { build } from 'vite';
import { describe, expect, it } from 'vitest';

import { appSources } from './appSources.ts';

/** Bundles one line that uses a file of the app, and answers what came out or why it could not. */
async function bundling(line: string): Promise<string> {
  const entry = '\0entry';
  try {
    const result = await build({
      configFile: false,
      logLevel: 'silent',
      root: import.meta.dirname,
      build: { write: false, minify: false, rollupOptions: { input: entry } },
      plugins: [
        appSources(),
        { name: 'entry', resolveId: (id) => (id === entry ? id : null), load: (id) => (id === entry ? line : null) },
      ],
    });
    const output = Array.isArray(result) ? result[0] : result;
    return output && 'output' in output ? output.output[0].code : '';
  } catch (error) {
    return `refused: ${String(error)}`;
  }
}

describe('what the website takes from the app (#181)', () => {
  it('bundles the app’s rules and words without the phone', async () => {
    const code = await bundling(
      `import { formatSiteRange } from '@app/format/display'; import { parseSiteDetails } from '@app/domain/siteDetails'; import { markCards } from '@app/domain/sitePage'; console.log(formatSiteRange, parseSiteDetails, markCards);`,
    );
    expect(code).toContain('formatSiteRange');
    expect(code).not.toMatch(/react-native|expo-localization/);
  });

  it('refuses a file that needs a package, and names both', async () => {
    expect(await bundling(`import { newId } from '@app/domain/ids'; console.log(newId);`)).toMatch(
      /domain\/ids\.ts needs the package "uuidv7"/,
    );
  });
});
